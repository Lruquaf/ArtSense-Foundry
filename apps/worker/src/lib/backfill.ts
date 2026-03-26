/**
 * Birleşik Backfill Motoru – tek runBackfill() ile tüm senaryolar (gap, incremental, Factory).
 * Her kontrat: lastBackfillBlock + 1 → currentBlock aralığını Etherscan getLogs API üzerinden çeker, DB'ye yazar.
 * eth_getBlock çağrısı yapılmaz; timestamp Etherscan log yanıtından doğrudan alınır.
 */
import { decodeEventLog, type Abi } from "viem";
import { ArtSenseV3ABI, getArtSenseFactoryABI } from "@fragmented-art/contracts";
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
	getChunkDelayMs,
	getEntityDelayMs,
	getRetryCount,
	getEtherscanConfirmationBuffer,
	getRetryInitialMs,
	getBackfillAlertStaleThresholdHours,
	getDeploymentBlock,
	getFactoryAddress,
	getWorkerChain,
	getWorkerNetwork,
	getEtherscanLogsDelayMs,
	getArtSenseV1Address,
	getArtSenseV1DeploymentBlock,
	getArtSenseV1ABI,
} from "./config.js";
import {
	fetchLogsFromEtherscan,
	fetchBlockNumberFromEtherscan,
	ARTSENSE_CREATED_TOPIC,
	type EtherscanLog,
} from "./etherscan-logs-client.js";
import { updateCustomWebhookVariable, getCustomWebhookVariableName } from "./alchemy-notify-api.js";
import { emitNewEvents } from "./sse-emitter.js";
import { checkEventAlert } from "./event-alerts.js";
import { createAlert } from "./alert.js";

const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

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
 * Tek kontrat veya Factory için Etherscan getLogs + decode.
 * Factory: sadece ArtSenseCreated (topic0 filtresi). ArtSense: tüm event'ler (Approval hariç).
 * timestamp Etherscan log'undan doğrudan gelir — eth_getBlock çağrısı yapılmaz.
 *
 * @param customAbi - Opsiyonel: Varsayılan ArtSenseV3ABI yerine kullanılacak ABI (ör. ArtSenseV1).
 *                   Sadece non-factory entity'ler için geçerlidir.
 */
export async function fetchEventsForEntity(
	address: `0x${string}`,
	fromBlock: number,
	toBlock: number,
	isFactory: boolean,
	customAbi?: Abi,
): Promise<FetchEventsForEntityResult> {
	const knownAddressSet = new Set((await getKnownContracts()).map((a) => a.toLowerCase()));
	const factoryABI = getArtSenseFactoryABI(getWorkerNetwork());
	const artsenseABI = customAbi ?? (ArtSenseV3ABI as Abi);
	const chainId = getWorkerChain().id;
	const delayMs = getEtherscanLogsDelayMs();
	const retryCount = getRetryCount();

	const logs: EtherscanLog[] = await fetchLogsFromEtherscan(
		chainId,
		address,
		fromBlock,
		toBlock,
		{
			topic0: isFactory ? ARTSENSE_CREATED_TOPIC : undefined,
			delayMs,
			retryCount,
		},
	);

	const parsed: ParsedEvent[] = [];
	const recoveredFromFactory: Array<{ address: string; blockNumber: number }> = [];

	for (const log of logs) {
		const blockNum = parseInt(log.blockNumber, 16);
		const blockTimestamp = parseInt(log.timeStamp, 16); // UNIX saniye — eth_getBlock YOK
		const txHash = log.transactionHash.toLowerCase();
		const logIndex = parseInt(log.logIndex, 16);
		const topics = log.topics as [`0x${string}`, ...`0x${string}`[]];

		if (isFactory && factoryABI) {
			try {
				const decoded = decodeEventLog({
					abi: factoryABI as Abi,
					data: log.data as `0x${string}`,
					topics,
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
						console.warn("[backfill] Webhook variable update failed:", newAddress, e);
					}
					knownAddressSet.add(newAddress);
					recoveredFromFactory.push({ address: newAddress, blockNumber: blockNum });

					enqueueVerifyJob({
						chainId,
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

				parsed.push({
					id: `${txHash}-${logIndex}`,
					type: "ArtSenseCreated",
					contractAddress: log.address,
					transactionHash: txHash as `0x${string}`,
					blockNumber: blockNum,
					blockTimestamp,
					logIndex,
					args: {
						newContractAddress: newAddress,
						deployer: (args.deployer ?? "").toLowerCase(),
						name: args.name ?? "",
						symbol: args.symbol ?? "",
					},
				});
			} catch {
				// Factory log decode fail — skip
			}
			continue;
		}

		// ArtSense kontrat event'leri
		try {
		const decoded = decodeEventLog({
			abi: artsenseABI,
				data: log.data as `0x${string}`,
				topics,
			});
			if (!decoded.eventName || decoded.eventName === "Approval") continue;

			let args: Record<string, unknown> = {};
			if (decoded.args && typeof decoded.args === "object" && !Array.isArray(decoded.args)) {
				const rawArgs = decoded.args as unknown as Record<string, unknown>;
				args = Object.fromEntries(
					Object.entries(rawArgs).map(([key, val]) => [
						key,
						typeof val === "bigint" ? val.toString() : val,
					]),
				);
			}

			parsed.push({
				id: `${txHash}-${logIndex}`,
				type: decoded.eventName as EventType,
				contractAddress: log.address,
				transactionHash: txHash as `0x${string}`,
				blockNumber: blockNum,
				blockTimestamp,   // Etherscan log'dan — eth_getBlock yok
				logIndex,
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
	/**
	 * Opsiyonel: Varsayılan ArtSenseV3ABI yerine kullanılacak ABI.
	 * ArtSenseV1 gibi farklı ABI'ye sahip standalone kontratlar için.
	 */
	customAbi?: Abi;
}

/**
 * Tek aralık işler: Etherscan'dan çek, DB'ye yaz, setLastBackfillBlock, SSE emit.
 * Başarılı çalışma sonunda lastBackfillBlock güncellenir.
 */
export async function processAndPersistChunk(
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
		addr,
		fromBlock,
		toBlock,
		isFactory,
		chunkOptions?.customAbi,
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
 *
 * @param fallbackBlock - Backfill_state yoksa ve known contract da yoksa kullanılacak blok numarası.
 *                        ArtSenseV1 gibi knownContracts tablosunda yer almayan standalone kontratlar için.
 *                        Belirtilmezse getDeploymentBlock() - 1 kullanılır.
 */
async function resolveLastBackfillBlock(
	entityAddress: string,
	isFactory: boolean,
	fallbackBlock?: number,
): Promise<number> {
	const normalized = entityAddress.toLowerCase();
	const stored = await getLastBackfillBlock(normalized);
	if (stored !== null) return stored;

	if (isFactory) {
		return getDeploymentBlock() - 1;
	}

	const known = await getKnownContract(normalized);
	if (known) return known.createdAtBlock - 1;

	return (fallbackBlock ?? getDeploymentBlock()) - 1;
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
		const factoryAddr = getFactoryAddress()?.toLowerCase();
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
 * Her entity için: lastBackfillBlock + 1 → currentBlock aralığının tamamını Etherscan getLogs ile çeker.
 * Chunk döngüsü yoktur; tüm blok aralığı tek Etherscan çağrısında (paginated) alınır.
 */
export async function runBackfill(options?: RunBackfillOptions): Promise<{
	processed: number;
	eventsAdded: number;
}> {
	const trigger = options?.trigger ?? "manual";

	// Yeni bir backfill run'ı başlarken, önceki backfill hata kaydını temizle.
	// Eğer bu run sırasında tekrar hata oluşursa, setBackfillError ile güncel hata yazılır.
	await clearBackfillError();

	const currentBlock = await fetchBlockNumberFromEtherscan(getWorkerChain().id);

	// Etherscan indexleme gecikmesine karşı confirmation buffer.
	// Son BUFFER blok her run'da yeniden sorgulanır → yeni deploy edilen kontratların
	// eventleri Etherscan'a gecikmeli düşse bile bir sonraki run'da yakalanır.
	const confirmationBuffer = getEtherscanConfirmationBuffer();
	const safeCurrentBlock = Math.max(currentBlock - confirmationBuffer, 0);

	// Factory + kontratlar için işleme sırası:
	// 1) Factory
	// 2) ArtSense kontratları: createdAtBlock DESC (en güncel önce)
	const knownList = await getKnownContractsList();
	const sortedKnown = [...knownList].sort((a, b) => b.createdAtBlock - a.createdAtBlock);
	const factoryAddr = getFactoryAddress();

	// V1: standalone kontrat — knownContracts tablosunda değil, kendi JSON'undan okunur
	const v1Address = getArtSenseV1Address();
	const v1ABI = v1Address ? getArtSenseV1ABI() : null;
	const v1DeploymentBlock = v1Address ? getArtSenseV1DeploymentBlock() : 0;

	const entities: Array<{
		address: string;
		isFactory: boolean;
		customAbi?: Abi;
		deploymentBlock?: number;
	}> = [
		...(factoryAddr ? [{ address: factoryAddr.toLowerCase(), isFactory: true }] : []),
		...sortedKnown.map((k) => ({ address: k.address.toLowerCase(), isFactory: false })),
		// ArtSenseV1: adres ve ABI konfigüre edilmişse listeye ekle
		...(v1Address && v1ABI
			? [{
				address: v1Address.toLowerCase(),
				isFactory: false as const,
				customAbi: v1ABI as Abi,
				deploymentBlock: v1DeploymentBlock,
			}]
			: []),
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
		const entityDelayMs = getEntityDelayMs();

		for (let i = 0; i < uniqueEntities.length; i++) {
			const entity = uniqueEntities[i]!;
			const entityType = entity.isFactory ? "Factory" : "ArtSense";
			if (i > 0 && entityDelayMs > 0) await delay(entityDelayMs);

			try {
			const lastBlock = await resolveLastBackfillBlock(
				entity.address,
				entity.isFactory,
				entity.deploymentBlock,
			);

			// safeCurrentBlock = currentBlock - confirmationBuffer
			// Son N blok her zaman yeniden sorgulanır (Etherscan indexleme gecikmesi).
			if (lastBlock >= safeCurrentBlock) {
				console.log(
					`[backfill] 📍 ${shortAddr(entity.address)} (${entityType}) | güncel (skip)`,
				);
				continue;
			}

			const fromBlock = lastBlock + 1;
			const toBlock = safeCurrentBlock;

				console.log(
					`[backfill] ▶ ${shortAddr(entity.address)} (${entityType}) | blocks ${fromBlock} → ${toBlock} | başlıyor`,
				);

				try {
				const result = await processAndPersistChunk(
					entity.address,
					fromBlock,
					toBlock,
					entity.isFactory,
					{
						onInserted: (e) => {
							emitNewEvents([e]);
							checkEventAlert(e, {
								fromBackfill: true,
								staleThresholdHours,
							}).catch((err) => console.error("[backfill] Event alert error:", err));
							summaryAccumulator.add(e, fromBlock, toBlock);
						},
						customAbi: entity.customAbi,
					},
				);
					if (result.added > 0) {
						console.log(
							`[backfill]   ${shortAddr(entity.address)} | +${result.added} events`,
						);
					}
					if (result.recovered > 0) {
						console.log(
							`[backfill]   +${result.recovered} recovered contract(s)`,
						);
					}
					processed++;
					eventsAdded += result.added;
				} catch (err) {
					const errMsg = err instanceof Error ? err.message : String(err);
					console.error(
						`[backfill] ❌ ${shortAddr(entity.address)} | blocks ${fromBlock}→${toBlock} failed:`,
						errMsg,
					);
					await setBackfillError(errMsg);
					createAlert({
						type: "operational",
						severity: "medium",
						code: "backfill_error",
						message: `Backfill failed: ${shortAddr(entity.address)}`,
						metadata: { error: errMsg, fromBlock, toBlock },
					}).catch((e) => console.error("[backfill] Alert error:", e));
					throw err;
				}

				console.log(
					`[backfill] ✓ ${shortAddr(entity.address)} (${entityType}) | blocks ${fromBlock} → ${toBlock} | tamamlandı`,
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
