/**
 * Geçmiş kontrat eventlerini RPC getLogs ile çeker (Adım 6 – multi-address).
 * Factory adresi dahil: kaçırılmış ArtSenseCreated event'leri recover edilir (Factory webhook recovery).
 */
import { createPublicClient, http } from "viem";
import { getLogs, getBlock, getBlockNumber } from "viem/actions";
import { decodeEventLog, type Abi } from "viem";
import { sepolia } from "viem/chains";
import { ArtSenseV3ABI, getArtSenseFactoryABI, getArtSenseFactoryAddress } from "@fragmented-art/contracts";
import { addKnownContract, getKnownContracts } from "@fragmented-art/db";
import { updateCustomWebhookVariable, getCustomWebhookVariableName } from "./alchemy-notify-api.js";
import { getRpcUrl } from "./config.js";
import type { ParsedEvent, EventType } from "@fragmented-art/db";

export interface FetchHistoricalEventsResult {
	events: ParsedEvent[];
	/** Kaçırılmış ArtSenseCreated'lardan recover edilen kontratlar; gap-backfill bunlar için performBackfillForNewContract çağırır */
	recoveredFromFactory: Array<{ address: string; blockNumber: number }>;
}

/** Alchemy Free: max 10 blok. PAYG için ALCHEMY_GETLOGS_BLOCK_RANGE artırılabilir. */
function getChunkSize(): number {
	const raw = process.env.ALCHEMY_GETLOGS_BLOCK_RANGE;
	if (raw != null && raw !== "") {
		const n = parseInt(raw, 10);
		if (!Number.isNaN(n) && n >= 1) return Math.min(n, 10_000);
	}
	return 10;
}

/** Chunk'lar arası bekleme (ms). Rate limit için. Çok kontratlı ortamda 200–400 ms önerilir. */
function getChunkDelayMs(): number {
	const raw = process.env.BACKFILL_CHUNK_DELAY_MS;
	if (raw != null && raw !== "") {
		const n = parseInt(raw, 10);
		if (!Number.isNaN(n) && n >= 0) return n;
	}
	return 250;
}

/** getBlock batch boyutu (paralel istek). Rate limit için düşük tutulur. */
function getBlockBatchSize(): number {
	const raw = process.env.BACKFILL_BLOCK_BATCH_SIZE;
	if (raw != null && raw !== "") {
		const n = parseInt(raw, 10);
		if (!Number.isNaN(n) && n >= 1) return Math.min(n, 50);
	}
	return 5;
}

/** getBlock batch'leri arası bekleme (ms). */
function getBlockDelayMs(): number {
	const raw = process.env.BACKFILL_BLOCK_DELAY_MS;
	if (raw != null && raw !== "") {
		const n = parseInt(raw, 10);
		if (!Number.isNaN(n) && n >= 0) return n;
	}
	return 120;
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

function isRateLimitError(err: unknown): boolean {
	if (err instanceof Error) {
		const msg = err.message.toLowerCase();
		if (msg.includes("429") || msg.includes("too many requests") || msg.includes("rate limit")) return true;
		const status = (err as { status?: number }).status;
		if (status === 429) return true;
	}
	return false;
}

const MAX_GETLOGS_RETRIES = 4;
const GETLOGS_INITIAL_BACKOFF_MS = 1000;

/** getLogs çağrısını 429 durumunda exponential backoff ile tekrarlar. */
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
				console.warn(`[historical-events] Rate limit (429), retry in ${backoff}ms (attempt ${attempt + 1}/${MAX_GETLOGS_RETRIES})`);
				await delay(backoff);
			} else {
				throw err;
			}
		}
	}
	throw lastErr;
}

/**
 * Kontratın deploy edildiği blok numarası.
 * CONTRACT_DEPLOYMENT_BLOCK env yoksa foundry/broadcast run-latest'ten bilinen değer kullanılır.
 */
export function getDeploymentBlock(): number {
	const raw = process.env.CONTRACT_DEPLOYMENT_BLOCK;
	if (raw) {
		const n = parseInt(raw, 10);
		if (!Number.isNaN(n) && n >= 0) return n;
	}
	return 10_131_453; // Sepolia deploy from foundry/broadcast
}

/**
 * Tüm bilinen ArtSense kontratları + Factory'dan event'leri getLogs ile çeker (Adım 6.1 + Factory recovery).
 * Factory log'larında ArtSenseCreated görülürse ve adres bilinmiyorsa: addKnownContract + variable güncelle; recoveredFromFactory döner.
 */
export async function fetchHistoricalEvents(opts?: {
	fromBlock?: number;
	toBlock?: number;
}): Promise<FetchHistoricalEventsResult> {
	const knownAddresses = await getKnownContracts();
	const factoryAddr = getArtSenseFactoryAddress("sepolia");
	const addressList = [
		...knownAddresses.map((a) => a as `0x${string}`),
		...(factoryAddr ? [factoryAddr] : []),
	].filter((a): a is `0x${string}` => !!a);
	if (addressList.length === 0) {
		console.log("[historical-events] No known contracts and no Factory, skipping");
		return { events: [], recoveredFromFactory: [] };
	}

	const knownAddressSet = new Set(knownAddresses.map((a) => a.toLowerCase()));
	const factoryAddressLower = factoryAddr?.toLowerCase() ?? null;
	const factoryABI = getArtSenseFactoryABI("sepolia");

	const fromBlock = opts?.fromBlock ?? getDeploymentBlock();
	const client = createPublicClient({
		chain: sepolia,
		transport: http(getRpcUrl()),
	});

	const toBlockNum =
		opts?.toBlock ?? Number(await getBlockNumber(client));
	if (fromBlock > toBlockNum) {
		return { events: [], recoveredFromFactory: [] };
	}

	const allLogs: Array<{
		address: `0x${string}`;
		topics: [`0x${string}`, ...`0x${string}`[]];
		data: `0x${string}`;
		blockNumber: bigint;
		transactionHash: `0x${string}`;
		logIndex: number;
	}> = [];

	const chunkSize = getChunkSize();
	const chunkDelayMs = getChunkDelayMs();

	for (let start = fromBlock; start <= toBlockNum; start += chunkSize) {
		const end = Math.min(start + chunkSize - 1, toBlockNum);
		const logs = await getLogsWithRetry(client, {
			address: addressList,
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
		if (chunkDelayMs > 0 && end < toBlockNum) {
			await delay(chunkDelayMs);
		}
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
		if (blockDelayMs > 0 && i + blockBatchSize < blockNumbers.length) {
			await delay(blockDelayMs);
		}
	}

	const parsed: ParsedEvent[] = [];
	const recoveredFromFactory: Array<{ address: string; blockNumber: number }> = [];

	for (const log of allLogs) {
		const logAddressLower = log.address.toLowerCase();
		const isFactoryLog = factoryAddressLower !== null && logAddressLower === factoryAddressLower;

		if (isFactoryLog && factoryABI) {
			try {
				const decoded = decodeEventLog({
					abi: factoryABI as Abi,
					data: log.data,
					topics: log.topics,
				});
				if (decoded.eventName !== "ArtSenseCreated") continue;
				const args = decoded.args as { artsense?: string; deployer?: string; name?: string; symbol?: string };
				const newAddress = (args.artsense ?? "").toLowerCase();
				if (!newAddress || knownAddressSet.has(newAddress)) continue;

				const blockNum = Number(log.blockNumber);
				await addKnownContract(newAddress, {
					createdAt: blockNum * 1000,
					createdAtBlock: blockNum,
					creator: args.deployer,
					name: args.name,
					symbol: args.symbol,
				});
				try {
					await updateCustomWebhookVariable(getCustomWebhookVariableName(), { add: [newAddress] });
				} catch (e) {
					console.warn("[historical-events] Recovered contract but variable update failed:", newAddress, e);
				}
				knownAddressSet.add(newAddress);
				recoveredFromFactory.push({ address: newAddress, blockNumber: blockNum });
				console.log("[historical-events] Recovered missed ArtSenseCreated:", newAddress, "block", blockNum);
			} catch {
				// Factory log decode fail
			}
			continue;
		}

		try {
			const decoded = decodeEventLog({
				abi: ArtSenseV3ABI as Abi,
				data: log.data,
				topics: log.topics,
			});
			if (!decoded.eventName) continue;

			let args: Record<string, unknown> = {};
			if (decoded.args) {
				if (Array.isArray(decoded.args)) {
					args = decoded.args.reduce(
						(acc, val, idx) => {
							// Convert BigInt to string for serialization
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
					// Convert BigInt values to strings
					args = Object.fromEntries(
						Object.entries(rawArgs).map(([key, val]) => [
							key,
							typeof val === "bigint" ? val.toString() : val,
						]),
					);
				}
			}

			// Approval eventlerini filtrele (göstermiyoruz)
			if (decoded.eventName === "Approval") {
				continue;
			}

			const blockNum = Number(log.blockNumber);
			const txHash = String(log.transactionHash).toLowerCase();
			const event: ParsedEvent = {
				id: `${txHash}-${log.logIndex}`,
				type: decoded.eventName as EventType,
				contractAddress: log.address,
				transactionHash: txHash as `0x${string}`,
				blockNumber: blockNum,
				blockTimestamp: blockTimestampMap.get(blockNum) ?? Math.floor(Date.now() / 1000),
				logIndex: log.logIndex,
				args,
			};
			parsed.push(event);
		} catch {
			// Decode fail → bu kontrata ait olmayan log; atla
		}
	}

	// Sıra addBatchFromBackfill’de (en yeni önce) yapılıyor; burada sadece chunk order
	parsed.sort(
		(a, b) =>
			a.blockNumber - b.blockNumber || a.logIndex - b.logIndex,
	);
	return { events: parsed, recoveredFromFactory };
}

/**
 * Tek bir ArtSense kontratı için event'leri çeker.
 * fromBlock dahil (inclusive) kullanılır: creation block'da constructor da event yayımlayabileceği için
 * yeni kontrat backfill'inde creation block mutlaka aralığa dahil edilir.
 * Yeni kontrat Factory webhook ile eklendiğinde gap backfill için kullanılır.
 */
export async function fetchHistoricalEventsForAddress(
	address: `0x${string}`,
	opts: { fromBlock: number; toBlock?: number },
): Promise<ParsedEvent[]> {
	const client = createPublicClient({
		chain: sepolia,
		transport: http(getRpcUrl()),
	});
	const toBlockNum =
		opts.toBlock ?? Number(await getBlockNumber(client));
	if (opts.fromBlock > toBlockNum) return [];

	// fromBlock inclusive (creation block dahil – constructor event'leri için)
	const allLogs: Array<{
		address: `0x${string}`;
		topics: [`0x${string}`, ...`0x${string}`[]];
		data: `0x${string}`;
		blockNumber: bigint;
		transactionHash: `0x${string}`;
		logIndex: number;
	}> = [];
	const chunkSize = getChunkSize();
	const chunkDelayMs = getChunkDelayMs();

	// İlk chunk start === opts.fromBlock ile creation block'ı da kapsar
	for (let start = opts.fromBlock; start <= toBlockNum; start += chunkSize) {
		const end = Math.min(start + chunkSize - 1, toBlockNum);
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
		if (chunkDelayMs > 0 && end < toBlockNum) await delay(chunkDelayMs);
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
	for (const log of allLogs) {
		try {
			const decoded = decodeEventLog({
				abi: ArtSenseV3ABI as Abi,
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
				} else if (typeof decoded.args === "object" && decoded.args !== null) {
					const rawArgs = decoded.args as unknown as Record<string, unknown>;
					args = Object.fromEntries(
						Object.entries(rawArgs).map(([k, v]) => [k, typeof v === "bigint" ? v.toString() : v]),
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
	return parsed;
}

/**
 * Incremental backfill – bilinen tüm ArtSense kontratları için event'leri çeker (Adım 6.2).
 * Rate limit için küçük chunk'lar halinde işler.
 */
export async function fetchHistoricalEventsIncremental(opts: {
	fromBlock: number;
	toBlock: number;
	maxBlocksPerChunk?: number;
}): Promise<{
	events: ParsedEvent[];
	processedBlocks: number;
	fromBlock: number;
	toBlock: number;
	hasMore: boolean;
}> {
	const { fromBlock, toBlock, maxBlocksPerChunk = 1000 } = opts;
	const knownAddresses = await getKnownContracts();
	const addressList = knownAddresses.map((a) => a as `0x${string}`);
	if (addressList.length === 0) {
		return {
			events: [],
			processedBlocks: 0,
			fromBlock,
			toBlock: fromBlock - 1,
			hasMore: false,
		};
	}

	const client = createPublicClient({
		chain: sepolia,
		transport: http(getRpcUrl()),
	});

	// Chunk size'ı rate limit'e göre ayarla
	const chunkSize = Math.min(getChunkSize(), 10); // Alchemy limit
	const chunkDelayMs = getChunkDelayMs();

	// İşlenecek block range'i sınırla
	const endBlock = Math.min(toBlock, fromBlock + maxBlocksPerChunk - 1);
	const hasMore = endBlock < toBlock;

	const allLogs: Array<{
		address: `0x${string}`;
		topics: [`0x${string}`, ...`0x${string}`[]];
		data: `0x${string}`;
		blockNumber: bigint;
		transactionHash: `0x${string}`;
		logIndex: number;
	}> = [];

	// Chunk'lar halinde log'ları çek (multi-address); 429'da getLogsWithRetry exponential backoff yapar
	for (let start = fromBlock; start <= endBlock; start += chunkSize) {
		const end = Math.min(start + chunkSize - 1, endBlock);
		const logs = await getLogsWithRetry(client, {
			address: addressList,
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
		if (chunkDelayMs > 0 && end < endBlock) {
			await delay(chunkDelayMs);
		}
	}

	// Block timestamp'leri çek (batch halinde; rate limit için küçük batch)
	const blockNumbers = [...new Set(allLogs.map((l) => Number(l.blockNumber)))];
	const blockTimestampMap = new Map<number, number>();
	const blockBatchSize = getBlockBatchSize();
	const blockDelayMs = getBlockDelayMs();
	for (let i = 0; i < blockNumbers.length; i += blockBatchSize) {
		const batch = blockNumbers.slice(i, i + blockBatchSize);
		await Promise.all(
			batch.map(async (num) => {
				try {
					const block = await getBlock(client, { blockNumber: BigInt(num) });
					blockTimestampMap.set(num, Number(block.timestamp));
				} catch (error) {
					console.warn(`[historical-events] Failed to get block ${num}, using fallback timestamp`);
					blockTimestampMap.set(num, Math.floor(Date.now() / 1000));
				}
			}),
		);
		if (blockDelayMs > 0 && i + blockBatchSize < blockNumbers.length) {
			await delay(blockDelayMs);
		}
	}

	// Event'leri parse et
	const parsed: ParsedEvent[] = [];
	for (const log of allLogs) {
		try {
			const decoded = decodeEventLog({
				abi: ArtSenseV3ABI as Abi,
				data: log.data,
				topics: log.topics,
			});
			if (!decoded.eventName) continue;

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

			// Approval eventlerini filtrele (göstermiyoruz)
			if (decoded.eventName === "Approval") {
				continue;
			}

			const blockNum = Number(log.blockNumber);
			const txHash = String(log.transactionHash).toLowerCase();
			const event: ParsedEvent = {
				id: `${txHash}-${log.logIndex}`,
				type: decoded.eventName as EventType,
				contractAddress: log.address,
				transactionHash: txHash as `0x${string}`,
				blockNumber: blockNum,
				blockTimestamp: blockTimestampMap.get(blockNum) ?? Math.floor(Date.now() / 1000),
				logIndex: log.logIndex,
				args,
			};
			parsed.push(event);
		} catch {
			// Decode fail → bu kontrata ait olmayan log; atla
		}
	}

	parsed.sort(
		(a, b) =>
			a.blockNumber - b.blockNumber || a.logIndex - b.logIndex,
	);

	return {
		events: parsed,
		processedBlocks: endBlock - fromBlock + 1,
		fromBlock,
		toBlock: endBlock,
		hasMore,
	};
}
