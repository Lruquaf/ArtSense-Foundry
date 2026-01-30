/**
 * Geçmiş kontrat eventlerini RPC getLogs ile çeker.
 * Creation (deploy) block'tan itibaren tüm eventleri feed'e eklemek için kullanılır.
 * Webhook + backfill aynı eventStore'u kullanır; id ile dedup.
 */
import { createPublicClient, http } from "viem";
import { getLogs, getBlock, getBlockNumber } from "viem/actions";
import { decodeEventLog, type Abi } from "viem";
import { sepolia } from "viem/chains";
import { ArtSenseV2ABI } from "@fragmented-art/contracts";
import { getContractAddress } from "./web3";
import { ARTSENSE_V2_SEPOLIA_ADDRESS } from "@fragmented-art/contracts";
import type { ParsedEvent, EventType } from "./events";

/** Alchemy Free: max 10 blok. PAYG için ALCHEMY_GETLOGS_BLOCK_RANGE artırılabilir. */
function getChunkSize(): number {
	const raw = process.env.ALCHEMY_GETLOGS_BLOCK_RANGE;
	if (raw != null && raw !== "") {
		const n = parseInt(raw, 10);
		if (!Number.isNaN(n) && n >= 1) return Math.min(n, 10_000);
	}
	return 10;
}

/** Chunk'lar arası bekleme (ms). Rate limit için. */
function getChunkDelayMs(): number {
	const raw = process.env.BACKFILL_CHUNK_DELAY_MS;
	if (raw != null && raw !== "") {
		const n = parseInt(raw, 10);
		if (!Number.isNaN(n) && n >= 0) return n;
	}
	return 80;
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

function getRpcUrl(): string {
	const key =
		process.env.ALCHEMY_API_KEY ?? process.env.NEXT_PUBLIC_ALCHEMY_API_KEY;
	if (!key) {
		throw new Error(
			"ALCHEMY_API_KEY or NEXT_PUBLIC_ALCHEMY_API_KEY is required for historical events",
		);
	}
	return `https://eth-sepolia.g.alchemy.com/v2/${key}`;
}

function getContractAddressOrDefault(): `0x${string}` {
	const addr = getContractAddress();
	if (addr) return addr as `0x${string}`;
	return ARTSENSE_V2_SEPOLIA_ADDRESS as `0x${string}`;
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
 * Creation'dan itibaren kontrattan gelen tüm eventleri getLogs ile çeker, decode eder.
 * Block timestamp'ler için getBlock kullanır.
 */
export async function fetchHistoricalEvents(opts?: {
	fromBlock?: number;
	toBlock?: number;
}): Promise<ParsedEvent[]> {
	const address = getContractAddressOrDefault();
	const fromBlock = opts?.fromBlock ?? getDeploymentBlock();
	const client = createPublicClient({
		chain: sepolia,
		transport: http(getRpcUrl()),
	});

	const toBlockNum =
		opts?.toBlock ?? Number(await getBlockNumber(client));
	if (fromBlock > toBlockNum) {
		return [];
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
		const logs = await getLogs(client, {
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
		if (chunkDelayMs > 0 && end < toBlockNum) {
			await delay(chunkDelayMs);
		}
	}

	const blockNumbers = [...new Set(allLogs.map((l) => Number(l.blockNumber)))];
	const blockTimestampMap = new Map<number, number>();
	const blockBatchSize = 20;
	const blockDelayMs = 60;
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
	for (const log of allLogs) {
		try {
			const decoded = decodeEventLog({
				abi: ArtSenseV2ABI as Abi,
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
	return parsed;
}
