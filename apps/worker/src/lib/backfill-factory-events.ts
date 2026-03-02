/**
 * Mevcut factory adresinden ArtSenseCreated event'lerini zincirden çekip DB'ye yazar.
 * Factory sekmesinde event'lerin görünmesi için webhook tetiklenmese bile kullanılır.
 * Alchemy rate limit (429) için retry + exponential backoff ve chunk arası bekleme kullanır.
 */
import { createPublicClient, http } from "viem";
import { getLogs, getBlockNumber, getBlock } from "viem/actions";
import { decodeEventLog, type Abi } from "viem";
import { sepolia } from "viem/chains";
import { getArtSenseFactoryAddress, getArtSenseFactoryABI, type HexAddress } from "@fragmented-art/contracts";
import { addEvent } from "@fragmented-art/db";
import type { ParsedEvent } from "@fragmented-art/db";
import { getDeploymentBlock } from "./historical-events.js";
import { getRpcUrl } from "./config.js";
import { emitNewEvents } from "./sse-emitter.js";

function getFactoryAddress(): HexAddress | null {
	const envAddr = process.env.ART_SENSE_FACTORY_ADDRESS as HexAddress | undefined;
	if (envAddr) return envAddr;
	return getArtSenseFactoryAddress("sepolia");
}

/** Factory backfill için blok aralığı.
 *  Alchemy Free: en fazla 10 blok. PAYG (Ethereum/Sepolia): sınırsız; hız için BACKFILL_FACTORY_BLOCK_RANGE=2000 kullanın.
 */
function getLogsChunkSize(): number {
	const raw = process.env.BACKFILL_FACTORY_BLOCK_RANGE ?? process.env.ALCHEMY_GETLOGS_BLOCK_RANGE;
	if (raw != null && raw !== "") {
		const n = parseInt(raw, 10);
		if (!Number.isNaN(n) && n >= 1) return Math.min(n, 10_000);
	}
	return 10;
}

/** Chunk'lar arası bekleme (ms). Tek adres sorgulandığı için 50ms yeterli; 429 alırsanız artırın. */
function getChunkDelayMs(): number {
	const raw = process.env.BACKFILL_FACTORY_CHUNK_DELAY_MS ?? process.env.BACKFILL_CHUNK_DELAY_MS;
	if (raw != null && raw !== "") {
		const n = parseInt(raw, 10);
		if (!Number.isNaN(n) && n >= 0) return n;
	}
	return 50;
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

function isRateLimitError(err: unknown): boolean {
	if (err instanceof Error) {
		const msg = err.message.toLowerCase();
		if (msg.includes("429") || msg.includes("too many requests") || msg.includes("rate limit")) return true;
	}
	return false;
}

const MAX_GETLOGS_RETRIES = 5;
const GETLOGS_INITIAL_BACKOFF_MS = 2000;

async function getLogsWithRetry(
	client: ReturnType<typeof createPublicClient>,
	args: Parameters<typeof getLogs>[1],
): Promise<Awaited<ReturnType<typeof getLogs>>> {
	let lastErr: unknown;
	for (let attempt = 0; attempt <= MAX_GETLOGS_RETRIES; attempt++) {
		try {
			return await getLogs(client, args);
		} catch (err) {
			lastErr = err;
			if (attempt < MAX_GETLOGS_RETRIES && isRateLimitError(err)) {
				const backoff = GETLOGS_INITIAL_BACKOFF_MS * Math.pow(2, attempt);
				console.warn(
					`[backfill-factory-events] Rate limit (429), retry in ${backoff}ms (attempt ${attempt + 1}/${MAX_GETLOGS_RETRIES})`,
				);
				await delay(backoff);
			} else {
				throw err;
			}
		}
	}
	throw lastErr;
}

export interface BackfillFactoryEventsResult {
	added: number;
	totalInChain: number;
}

/**
 * Mevcut factory için ArtSenseCreated log'larını zincirden çekip DB'ye ekler (idempotent).
 * Startup'ta veya POST /api/events/backfill-factory ile çağrılabilir.
 */
export async function backfillFactoryArtSenseCreatedEvents(): Promise<BackfillFactoryEventsResult | null> {
	const factoryAddress = getFactoryAddress();
	if (!factoryAddress) {
		console.log("[backfill-factory-events] ⏭️ Factory address not configured, skip");
		return null;
	}

	const factoryABI = getArtSenseFactoryABI("sepolia");
	if (!factoryABI) {
		console.log("[backfill-factory-events] ⏭️ Factory ABI not configured, skip");
		return null;
	}

	const rpcUrl = getRpcUrl();
	const client = createPublicClient({
		chain: sepolia,
		transport: http(rpcUrl),
	});

	const fromBlock = getDeploymentBlock();
	const toBlock = Number(await getBlockNumber(client));

	const chunkSize = getLogsChunkSize();
	const chunkDelayMs = getChunkDelayMs();

	console.log(
		`[backfill-factory-events] 📍 Start: factory=${factoryAddress.toLowerCase()}, block range [${fromBlock} .. ${toBlock}], chunkSize=${chunkSize}, delayMs=${chunkDelayMs}`,
	);

	if (fromBlock > toBlock) {
		console.log("[backfill-factory-events] ⏭️ fromBlock > toBlock, nothing to fetch");
		return { added: 0, totalInChain: 0 };
	}

	const allLogs: Awaited<ReturnType<typeof getLogs>> = [];

	for (let start = fromBlock; start <= toBlock; start += chunkSize) {
		const end = Math.min(start + chunkSize - 1, toBlock);
		const chunkLogs = await getLogsWithRetry(client, {
			address: factoryAddress,
			fromBlock: BigInt(start),
			toBlock: BigInt(end),
		});
		allLogs.push(...chunkLogs);
		console.log(`[backfill-factory-events] 📦 Chunk blocks ${start}-${end}: ${chunkLogs.length} log(s)`);
		if (chunkDelayMs > 0 && end < toBlock) await delay(chunkDelayMs);
	}

	console.log(`[backfill-factory-events] 📊 Total logs from chain: ${allLogs.length}`);

	const factoryAddrLower = factoryAddress.toLowerCase();
	const inserted: ParsedEvent[] = [];
	let added = 0;
	let decodeSkipped = 0;
	let duplicateSkipped = 0;
	const blockTimestampCache = new Map<number, number>();

	for (const log of allLogs) {
		if (!log.topics?.length) continue;
		try {
			const decoded = decodeEventLog({
				abi: factoryABI as Abi,
				data: log.data,
				topics: log.topics,
			});
			if (decoded.eventName !== "ArtSenseCreated") {
				decodeSkipped++;
				continue;
			}

			const args = decoded.args as {
				artsense?: string;
				deployer?: string;
				name?: string;
				symbol?: string;
			};
			const newAddress = (args.artsense ?? "").toLowerCase();
			if (!newAddress) continue;

			const txHash = (log.transactionHash ?? "").toLowerCase();
			const logIndex = log.logIndex ?? 0;
			const blockNumber = Number(log.blockNumber);
			const eventId = `${txHash}-${logIndex}`;

			let blockTimestamp = blockTimestampCache.get(blockNumber);
			if (blockTimestamp === undefined) {
				try {
					const block = await getBlock(client, { blockNumber: BigInt(blockNumber) });
					blockTimestamp = Number(block.timestamp ?? blockNumber);
					blockTimestampCache.set(blockNumber, blockTimestamp);
					await delay(50);
				} catch {
					blockTimestamp = blockNumber;
					blockTimestampCache.set(blockNumber, blockNumber);
				}
			}

			const artsenseCreatedEvent: ParsedEvent = {
				id: eventId,
				type: "ArtSenseCreated",
				contractAddress: factoryAddrLower,
				transactionHash: txHash,
				blockNumber,
				blockTimestamp,
				logIndex,
				args: {
					newContractAddress: newAddress,
					deployer: (args.deployer ?? "").toLowerCase(),
					name: args.name ?? "",
					symbol: args.symbol ?? "",
				},
			};

			const insertedEvent = await addEvent(artsenseCreatedEvent);
			if (insertedEvent) {
				added++;
				inserted.push(artsenseCreatedEvent);
				console.log(
					`[backfill-factory-events] ✅ Inserted: ${newAddress.slice(0, 10)}... block=${blockNumber} tx=${txHash.slice(0, 10)}...`,
				);
			} else {
				duplicateSkipped++;
			}
		} catch (e) {
			decodeSkipped++;
			console.warn("[backfill-factory-events] ⚠️ Decode skip for log:", (e as Error)?.message ?? e);
		}
	}

	if (inserted.length > 0) {
		emitNewEvents(inserted);
		console.log(`[backfill-factory-events] 📢 Emitted ${inserted.length} event(s) via SSE`);
	}

	console.log(
		`[backfill-factory-events] 🏁 Done: ${added} new, ${duplicateSkipped} already in DB, ${decodeSkipped} non-ArtSenseCreated logs skipped | totalInChain=${allLogs.length}`,
	);

	return { added, totalInChain: allLogs.length };
}
