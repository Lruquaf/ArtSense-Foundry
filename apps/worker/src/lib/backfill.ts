/**
 * Birleşik Backfill Motoru – tek runBackfill() ile tüm senaryolar (gap, incremental, Factory).
 * Her kontrat: lastBackfillBlock + 1 → currentBlock aralığını zincirden çeker, DB'ye yazar.
 */
import { createPublicClient, http } from "viem";
import { getLogs, getBlock, getBlockNumber } from "viem/actions";
import { decodeEventLog, type Abi } from "viem";
import { sepolia } from "viem/chains";
import {
	ArtSenseV3ABI,
	getArtSenseFactoryABI,
	getArtSenseFactoryAddress,
} from "@fragmented-art/contracts";
import {
	addBatchEvents,
	setLastBackfillBlock,
	getLastBackfillBlock,
	getKnownContracts,
	getKnownContract,
	getKnownContractsList,
	addKnownContract,
	enqueueVerifyJob,
	getSystemStatus,
	setBackfillError,
	clearBackfillError,
	type ParsedEvent,
	type EventType,
} from "@fragmented-art/db";
import { computeGroups } from "@fragmented-art/event-grouping";
import {
	getRpcUrl,
	getChunkSize,
	getChunkDelayMs,
	getBlockBatchSize,
	getBlockDelayMs,
	getEntityDelayMs,
	getRetryCount,
	getRetryInitialMs,
	getBackfillAlertStaleThresholdHours,
} from "./config.js";
import { getDeploymentBlock } from "./config.js";
import { updateCustomWebhookVariable, getCustomWebhookVariableName } from "./alchemy-notify-api.js";
import { emitNewEvents } from "./sse-emitter.js";
import { checkEventAlert } from "./event-alerts.js";
import { createAlert } from "./alert.js";

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** In-memory backfill durumu – Health API için */
let backfillStatus: {
	lastRunAt: Date | null;
	lastRunSummary: { processed: number; eventsAdded: number; trigger: string } | null;
	isRunning: boolean;
} = {
	lastRunAt: null,
	lastRunSummary: null,
	isRunning: false,
};

export function getBackfillStatus(): {
	lastRunAt: string | null;
	lastRunSummary: { processed: number; eventsAdded: number; trigger: string } | null;
	isRunning: boolean;
} {
	return {
		lastRunAt: backfillStatus.lastRunAt?.toISOString() ?? null,
		lastRunSummary: backfillStatus.lastRunSummary,
		isRunning: backfillStatus.isRunning,
	};
}

function isRateLimitError(err: unknown): boolean {
	if (err instanceof Error) {
		const msg = err.message.toLowerCase();
		if (msg.includes("429") || msg.includes("too many requests") || msg.includes("rate limit"))
			return true;
		const status = (err as { status?: number }).status;
		if (status === 429) return true;
	}
	return false;
}

async function getLogsWithRetry(
	client: ReturnType<typeof createPublicClient>,
	args: Parameters<typeof getLogs>[1],
): Promise<Awaited<ReturnType<typeof getLogs>>> {
	const maxRetries = getRetryCount();
	const initialMs = getRetryInitialMs();
	let lastErr: unknown;
	for (let attempt = 0; attempt <= maxRetries; attempt++) {
		try {
			return await getLogs(client, args);
		} catch (err) {
			lastErr = err;
			if (attempt < maxRetries && isRateLimitError(err)) {
				const backoff = initialMs * Math.pow(2, attempt);
				console.warn(
					`[backfill] Rate limit (429), retry in ${backoff}ms (attempt ${attempt + 1}/${maxRetries})`,
				);
				await delay(backoff);
			} else {
				throw err;
			}
		}
	}
	throw lastErr;
}

export type BackfillTrigger = "startup" | "webhook_recovery" | "cron" | "manual";

export interface RunBackfillOptions {
	trigger?: BackfillTrigger;
}

export interface FetchEventsForEntityResult {
	events: ParsedEvent[];
	/** Factory: ArtSenseCreated'dan recover edilen yeni kontratlar */
	recoveredFromFactory: Array<{ address: string; blockNumber: number }>;
}

/**
 * Tek kontrat veya Factory için getLogs + decode.
 * Factory: sadece ArtSenseCreated. ArtSense: tüm event'ler (Approval hariç).
 */
export async function fetchEventsForEntity(
	client: ReturnType<typeof createPublicClient>,
	address: `0x${string}`,
	fromBlock: number,
	toBlock: number,
	isFactory: boolean,
): Promise<FetchEventsForEntityResult> {
	const knownAddressSet = new Set((await getKnownContracts()).map((a) => a.toLowerCase()));
	const factoryAddr = getArtSenseFactoryAddress("sepolia");
	const factoryAddressLower = factoryAddr?.toLowerCase() ?? null;
	const factoryABI = getArtSenseFactoryABI("sepolia");
	const artsenseABI = ArtSenseV3ABI;

	const chunkSize = getChunkSize();
	const chunkDelayMs = getChunkDelayMs();

	const allLogs: Array<{
		address: `0x${string}`;
		topics: [`0x${string}`, ...`0x${string}`[]];
		data: `0x${string}`;
		blockNumber: bigint;
		transactionHash: `0x${string}`;
		logIndex: number;
	}> = [];

	for (let start = fromBlock; start <= toBlock; start += chunkSize) {
		const end = Math.min(start + chunkSize - 1, toBlock);
		const logs = await getLogsWithRetry(client, {
			address,
			fromBlock: BigInt(start),
			toBlock: BigInt(end),
		});
		for (const l of logs) {
			if (!l.topics?.length || !l.transactionHash) continue;
			allLogs.push({
				address: l.address,
				topics: l.topics as [`0x${string}`, ...`0x${string}`[]],
				data: l.data,
				blockNumber: l.blockNumber!,
				transactionHash: l.transactionHash,
				logIndex: l.logIndex ?? 0,
			});
		}
		if (chunkDelayMs > 0 && end < toBlock) await delay(chunkDelayMs);
	}

	const blockNumbers = [...new Set(allLogs.map((l) => Number(l.blockNumber)))];
	const blockTimestampMap = new Map<number, number>();
	const blockBatchSize = getBlockBatchSize();
	const blockDelayMs = getBlockDelayMs();
	for (let i = 0; i < blockNumbers.length; i += blockBatchSize) {
		const batch = blockNumbers.slice(i, i + blockBatchSize);
		await Promise.all(
			batch.map(async (num) => {
				const block = await getBlock(client, { blockNumber: BigInt(num) });
				blockTimestampMap.set(num, Number(block.timestamp));
			}),
		);
		if (blockDelayMs > 0 && i + blockBatchSize < blockNumbers.length) await delay(blockDelayMs);
	}

	const parsed: ParsedEvent[] = [];
	const recoveredFromFactory: Array<{ address: string; blockNumber: number }> = [];
	const logAddressLower = address.toLowerCase();

	for (const log of allLogs) {
		const isFactoryLog = factoryAddressLower !== null && logAddressLower === factoryAddressLower;

		if (isFactoryLog && factoryABI) {
			try {
				const decoded = decodeEventLog({
					abi: factoryABI as Abi,
					data: log.data,
					topics: log.topics,
				});
				if (decoded.eventName !== "ArtSenseCreated") continue;
				const args = decoded.args as {
					artsense?: string;
					deployer?: string;
					name?: string;
					symbol?: string;
				};
				const newAddress = (args.artsense ?? "").toLowerCase();
				if (!newAddress) continue;

				const blockNum = Number(log.blockNumber);
				const txHash = String(log.transactionHash).toLowerCase();

				// Yeni kontrat: addKnownContract + webhook variable
				if (!knownAddressSet.has(newAddress)) {
					await addKnownContract(newAddress, {
						createdAt: blockNum * 1000,
						createdAtBlock: blockNum,
						creator: args.deployer,
						name: args.name,
						symbol: args.symbol,
					});
					try {
						await updateCustomWebhookVariable(getCustomWebhookVariableName(), {
							add: [newAddress],
						});
					} catch (e) {
						console.warn("[backfill] Recovered contract but variable update failed:", newAddress, e);
					}
					knownAddressSet.add(newAddress);
					recoveredFromFactory.push({ address: newAddress, blockNumber: blockNum });

					// Verify job enqueue (constructor args tx decode ile verify-worker'da yapılır)
					enqueueVerifyJob({
						chainId: 11155111, // Sepolia
						artSenseAddress: newAddress,
						artSenseTemplate: "ArtSenseV3",
						txHash,
					}).then(({ created }: { created: boolean }) => {
						if (created) {
							console.log(`[backfill] ✅ VerifyJob enqueued for recovered contract: ${newAddress}`);
						}
					}).catch((e: unknown) => {
						console.warn("[backfill] enqueueVerifyJob failed (non-fatal):", newAddress, e);
					});
				}

				// ArtSenseCreated event'ini DB'ye ekle (Factory events listesi için)
				parsed.push({
					id: `${txHash}-${log.logIndex}`,
					type: "ArtSenseCreated",
					contractAddress: log.address,
					transactionHash: txHash as `0x${string}`,
					blockNumber: blockNum,
					blockTimestamp: blockTimestampMap.get(blockNum) ?? Math.floor(Date.now() / 1000),
					logIndex: log.logIndex,
					args: {
						newContractAddress: newAddress,
						deployer: (args.deployer ?? "").toLowerCase(),
						name: args.name ?? "",
						symbol: args.symbol ?? "",
					},
				});
			} catch {
				// Factory log decode fail
			}
			continue;
		}

		try {
			const decoded = decodeEventLog({
				abi: artsenseABI as Abi,
				data: log.data,
				topics: log.topics,
			});
			if (!decoded.eventName || decoded.eventName === "Approval") continue;

			let args: Record<string, unknown> = {};
			if (decoded.args) {
				if (Array.isArray(decoded.args)) {
					args = decoded.args.reduce(
						(acc, val, idx) => {
							acc[`arg${idx}`] = typeof val === "bigint" ? val.toString() : val;
							return acc;
						},
						{} as Record<string, unknown>,
					);
				} else if (
					typeof decoded.args === "object" &&
					decoded.args !== null
				) {
					const rawArgs = decoded.args as unknown as Record<string, unknown>;
					args = Object.fromEntries(
						Object.entries(rawArgs).map(([key, val]) => [
							key,
							typeof val === "bigint" ? val.toString() : val,
						]),
					);
				}
			}

			const blockNum = Number(log.blockNumber);
			const txHash = String(log.transactionHash).toLowerCase();
			parsed.push({
				id: `${txHash}-${log.logIndex}`,
				type: decoded.eventName as EventType,
				contractAddress: log.address,
				transactionHash: txHash as `0x${string}`,
				blockNumber: blockNum,
				blockTimestamp: blockTimestampMap.get(blockNum) ?? Math.floor(Date.now() / 1000),
				logIndex: log.logIndex,
				args,
			});
		} catch {
			// skip decode errors
		}
	}

	parsed.sort((a, b) => a.blockNumber - b.blockNumber || a.logIndex - b.logIndex);
	return { events: parsed, recoveredFromFactory };
}

export interface ProcessAndPersistChunkOptions {
	/** Özel onInserted callback (staleness + summary için). Yoksa varsayılan kullanılır. */
	onInserted?: (event: ParsedEvent) => void;
}

/**
 * Tek chunk işler: zincirden çek, DB'ye yaz, setLastBackfillBlock, SSE emit.
 * Başarılı chunk sonunda lastBackfillBlock güncellenir; 429/timeout durumunda güncellenmez.
 */
export async function processAndPersistChunk(
	client: ReturnType<typeof createPublicClient>,
	entityAddress: string,
	fromBlock: number,
	toBlock: number,
	isFactory: boolean,
	chunkOptions?: ProcessAndPersistChunkOptions,
): Promise<{ added: number; recovered: number }> {
	const addr = entityAddress.toLowerCase().startsWith("0x")
		? (entityAddress as `0x${string}`)
		: (`0x${entityAddress}` as `0x${string}`);

	const defaultOnInserted = (e: ParsedEvent) => {
		emitNewEvents([e]);
		checkEventAlert(e).catch((err) => console.error("[backfill] Event alert error:", err));
	};
	const onInserted = chunkOptions?.onInserted ?? defaultOnInserted;

		const { events, recoveredFromFactory } = await fetchEventsForEntity(
		client,
		addr,
		fromBlock,
		toBlock,
		isFactory,
	);

		let added = 0;
		if (events.length > 0) {
			const { metadataByEventId } = computeGroups(events);
			const enriched = events.map((e) => {
				const meta = metadataByEventId.get(e.id);
				return {
					...e,
					groupPrimaryId: meta?.groupPrimaryId ?? undefined,
					parentEventId: meta?.parentEventId ?? undefined,
					groupOrder: meta?.groupOrder ?? undefined,
				};
			});
			added = await addBatchEvents(enriched, {
				onInserted,
				metadataByEventId,
			});
		}

	// Başarılı chunk sonunda lastBackfillBlock güncellenir
	await setLastBackfillBlock(entityAddress, toBlock);

	return { added, recovered: recoveredFromFactory.length };
}

/**
 * Entity için lastBackfillBlock değerini döner.
 * Kayıt var: backfill_state. Yeni kontrat: createdAtBlock - 1. Factory kayıt yok: CONTRACT_DEPLOYMENT_BLOCK - 1.
 */
async function resolveLastBackfillBlock(
	entityAddress: string,
	isFactory: boolean,
): Promise<number> {
	const normalized = entityAddress.toLowerCase();
	const stored = await getLastBackfillBlock(normalized);
	if (stored !== null) return stored;

	if (isFactory) {
		return getDeploymentBlock() - 1;
	}

	const known = await getKnownContract(normalized);
	if (known) return known.createdAtBlock - 1;

	return getDeploymentBlock() - 1;
}

/** Kısa adres formatı (log için) */
function shortAddr(addr: string): string {
	const a = addr.toLowerCase();
	if (a.length <= 14) return a;
	return `${a.slice(0, 6)}...${a.slice(-4)}`;
}

/** Backfill özet alert için kontrat bazlı event sayacı */
interface BackfillSummaryEntry {
	contractAddress: string;
	name: string;
	symbol: string | null;
	blockMin: number;
	blockMax: number;
	eventsByType: Record<string, number>;
}

function createBackfillSummaryAccumulator() {
	const pending: Array<{ event: ParsedEvent; fromBlock: number; toBlock: number }> = [];

	function add(event: ParsedEvent, fromBlock: number, toBlock: number): void {
		pending.push({ event, fromBlock, toBlock });
	}

	async function getEntries(): Promise<BackfillSummaryEntry[]> {
		const byContract = new Map<string, BackfillSummaryEntry>();
		const factoryAddr = getArtSenseFactoryAddress("sepolia")?.toLowerCase();
		for (const { event, fromBlock, toBlock } of pending) {
			const addr = event.contractAddress.toLowerCase();
			const known = await getKnownContract(addr);
			const name = known?.name ?? (addr === factoryAddr ? "Factory" : "ArtSense");
			const symbol = known?.symbol ?? null;
			let entry = byContract.get(addr);
			if (!entry) {
				entry = {
					contractAddress: addr,
					name,
					symbol,
					blockMin: fromBlock,
					blockMax: toBlock,
					eventsByType: {},
				};
				byContract.set(addr, entry);
			} else {
				entry.blockMin = Math.min(entry.blockMin, fromBlock);
				entry.blockMax = Math.max(entry.blockMax, toBlock);
			}
			const t = event.type;
			entry.eventsByType[t] = (entry.eventsByType[t] ?? 0) + 1;
		}
		return [...byContract.values()];
	}

	function isEmpty(): boolean {
		return pending.length === 0;
	}

	return { add, getEntries, isEmpty };
}

function formatBackfillSummaryMessage(entries: BackfillSummaryEntry[]): string {
	const parts = entries.map((e) => {
		const label = e.symbol ? `${e.name} (${e.symbol})` : e.name;
		const typeStrs = Object.entries(e.eventsByType)
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([t, c]) => `${c} ${t}`)
			.join(", ");
		return `${label}: ${typeStrs} [blocks ${e.blockMin}–${e.blockMax}]`;
	});
	return `${parts.join(" | ")} — backfill ile recover edildi`;
}

/**
 * Ana backfill döngüsü.
 * Her entity için: lastBackfillBlock + 1 → currentBlock aralığını chunk'lar halinde işler.
 */
export async function runBackfill(options?: RunBackfillOptions): Promise<{
	processed: number;
	eventsAdded: number;
}> {
	const trigger = options?.trigger ?? "manual";
	const client = createPublicClient({
		chain: sepolia,
		transport: http(getRpcUrl()),
	});

	// Yeni bir backfill run'ı başlarken, önceki backfill hata kaydını temizle.
	// Eğer bu run sırasında tekrar hata oluşursa, setBackfillError ile güncel hata yazılır.
	await clearBackfillError();

	const currentBlock = Number(await getBlockNumber(client));
	// Factory + kontratlar için işleme sırası:
	// 1) Factory
	// 2) ArtSense kontratları: createdAtBlock DESC (en güncel önce)
	const knownList = await getKnownContractsList();
	const sortedKnown = [...knownList].sort((a, b) => b.createdAtBlock - a.createdAtBlock);
	const factoryAddr = getArtSenseFactoryAddress("sepolia");

	const entities: Array<{ address: string; isFactory: boolean }> = [
		...(factoryAddr ? [{ address: factoryAddr.toLowerCase(), isFactory: true }] : []),
		...sortedKnown.map((k) => ({ address: k.address.toLowerCase(), isFactory: false })),
	];

	// Factory + known contracts'te unique olabilir (Factory aynı zamanda known olabilir)
	const seen = new Set<string>();
	const uniqueEntities = entities.filter((e) => {
		const key = e.address.toLowerCase();
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});

	console.log(
		`[backfill] 🔄 Run started | trigger: ${trigger} | entities: ${uniqueEntities.length}`,
	);

	backfillStatus.isRunning = true;
	let processed = 0;
	let eventsAdded = 0;
	const summaryAccumulator = createBackfillSummaryAccumulator();
	const staleThresholdHours = getBackfillAlertStaleThresholdHours();

	try {
		const chunkSize = getChunkSize();
		const chunkDelayMs = getChunkDelayMs();
		const entityDelayMs = getEntityDelayMs();

		for (let i = 0; i < uniqueEntities.length; i++) {
			const entity = uniqueEntities[i]!;
			const entityType = entity.isFactory ? "Factory" : "ArtSense";
			if (i > 0 && entityDelayMs > 0) await delay(entityDelayMs);

			try {
				const lastBlock = await resolveLastBackfillBlock(entity.address, entity.isFactory);
				if (lastBlock >= currentBlock) {
					console.log(
						`[backfill] 📍 ${shortAddr(entity.address)} (${entityType}) | güncel (skip)`,
					);
					continue;
				}

				const fromBlock = lastBlock + 1;
				const toBlock = currentBlock;
				let entityAdded = 0;
				const totalChunks = Math.ceil((toBlock - fromBlock + 1) / chunkSize);

				console.log(
					`[backfill] ▶ ${shortAddr(entity.address)} (${entityType}) | blocks ${fromBlock} → ${toBlock} | ${totalChunks} chunk | başlıyor`,
				);

				for (let start = fromBlock; start <= toBlock; start += chunkSize) {
					const end = Math.min(start + chunkSize - 1, toBlock);
					try {
						const result = await processAndPersistChunk(
							client,
							entity.address,
							start,
							end,
							entity.isFactory,
							{
								onInserted: (e) => {
									emitNewEvents([e]);
									checkEventAlert(e, {
										fromBackfill: true,
										staleThresholdHours,
									}).catch((err) => console.error("[backfill] Event alert error:", err));
									summaryAccumulator.add(e, start, end);
								},
							},
						);
						entityAdded += result.added;
						if (result.added > 0) {
							console.log(
								`[backfill]   chunk ${start}→${end} | +${result.added} events`,
							);
						}
						if (result.recovered > 0) {
							console.log(
								`[backfill]   +${result.recovered} recovered contract(s)`,
							);
						}
					} catch (err) {
						const errMsg = err instanceof Error ? err.message : String(err);
						console.error(
							`[backfill] ❌ ${shortAddr(entity.address)} | blocks ${start}→${end} failed:`,
							errMsg,
						);
						await setBackfillError(errMsg);
						createAlert({
							type: "operational",
							severity: "medium",
							code: "backfill_error",
							message: `Backfill failed: ${shortAddr(entity.address)}`,
							metadata: { error: errMsg, fromBlock: start, toBlock: end },
						}).catch((e) => console.error("[backfill] Alert error:", e));
						throw err;
					}
					if (chunkDelayMs > 0 && end < toBlock) await delay(chunkDelayMs);
				}

				processed++;
				eventsAdded += entityAdded;
				console.log(
					`[backfill] ✓ ${shortAddr(entity.address)} (${entityType}) | blocks ${fromBlock} → ${toBlock} | +${entityAdded} events | tamamlandı`,
				);
			} catch (err) {
				const errMsg = err instanceof Error ? err.message : String(err);
				console.error(`[backfill] ❌ ${shortAddr(entity.address)} | blocks failed:`, errMsg);
				await setBackfillError(errMsg);
				throw err;
			}
		}

		await clearBackfillError();
		const status = await getSystemStatus();
		if (status.backfillLastErrorAt) {
			createAlert({
				type: "operational",
				severity: "low",
				code: "backfill_recovered",
				message: `Backfill iyileşti: ${eventsAdded} event eklendi`,
				metadata: { processed, eventsAdded },
			}).catch((e) => console.error("[backfill] Alert error:", e));
		}

		// Özet alert: recover edilen event'ler (name+symbol, block aralığı, tip sayıları)
		if (!summaryAccumulator.isEmpty()) {
			const entries = await summaryAccumulator.getEntries();
			const message = formatBackfillSummaryMessage(entries);
			await createAlert({
				type: "operational",
				severity: "low",
				code: "backfill_summary",
				message,
				metadata: {
					processed,
					eventsAdded,
					contracts: entries.map((e) => ({
						address: e.contractAddress,
						name: e.name,
						symbol: e.symbol,
						blockRange: `${e.blockMin}–${e.blockMax}`,
						eventsByType: e.eventsByType,
					})),
				},
			}).catch((e) => console.error("[backfill] Summary alert error:", e));
		}

		console.log(`[backfill] ✅ Run complete | ${processed} processed, ${eventsAdded} events added`);
	} finally {
		backfillStatus.isRunning = false;
		backfillStatus.lastRunAt = new Date();
		backfillStatus.lastRunSummary = { processed, eventsAdded, trigger };
	}

	return { processed, eventsAdded };
}
