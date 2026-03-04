/**
 * Factory'dan getAllArtSense() çağırıp KnownContract tablosunu name/symbol ile senkron eder.
 * 4.2C: Mevcut kontratlar için name/symbol doldurulur.
 * Factory recovery: Factory'da olup DB'de olmayan kontratları bulur, addKnownContract + webhook variable + backfill yapar.
 */
import { createPublicClient, http } from "viem";
import { getLogs, getBlockNumber, getBlock } from "viem/actions";
import { decodeEventLog, type Abi } from "viem";
import { sepolia } from "viem/chains";
import { getArtSenseFactoryAddress, getArtSenseFactoryABI, type HexAddress } from "@fragmented-art/contracts";
import { addKnownContract, addEvent, getKnownContracts } from "@fragmented-art/db";
import type { ParsedEvent } from "@fragmented-art/db";
import { getDeploymentBlock } from "./config.js";
import { updateCustomWebhookVariable, getCustomWebhookVariableName } from "./alchemy-notify-api.js";
import { runBackfill } from "./backfill.js";
import { acquireBackfillLock, releaseBackfillLock } from "./backfill-lock.js";
import { emitNewEvents } from "./sse-emitter.js";

function getFactoryAddress(): HexAddress | null {
	const envAddr = process.env.ART_SENSE_FACTORY_ADDRESS as HexAddress | undefined;
	if (envAddr) return envAddr;
	return getArtSenseFactoryAddress("sepolia");
}

function getRpcUrl(): string {
	const key = process.env.ALCHEMY_API_KEY;
	if (!key) throw new Error("ALCHEMY_API_KEY required");
	return `https://eth-sepolia.g.alchemy.com/v2/${key}`;
}

/** Alchemy Free: eth_getLogs max 10 blok. PAYG için ALCHEMY_GETLOGS_BLOCK_RANGE artırılabilir. */
function getLogsChunkSize(): number {
	const raw = process.env.ALCHEMY_GETLOGS_BLOCK_RANGE;
	if (raw != null && raw !== "") {
		const n = parseInt(raw, 10);
		if (!Number.isNaN(n) && n >= 1) return Math.min(n, 10_000);
	}
	return 10;
}

function getChunkDelayMs(): number {
	const raw = process.env.BACKFILL_CHUNK_DELAY_MS;
	if (raw != null && raw !== "") {
		const n = parseInt(raw, 10);
		if (!Number.isNaN(n) && n >= 0) return n;
	}
	return 80;
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

const FACTORY_ABI = [
	{
		type: "function",
		name: "getAllArtSense",
		stateMutability: "view",
		inputs: [],
		outputs: [
			{
				type: "tuple[]",
				components: [
					{ name: "artsense", type: "address" },
					{ name: "name", type: "string" },
					{ name: "symbol", type: "string" },
					{ name: "deployedAt", type: "uint64" },
				],
			},
		],
	},
] as const;

export async function syncKnownContractsFromFactory(): Promise<number> {
	const alchemyKey = process.env.ALCHEMY_API_KEY;
	if (!alchemyKey) {
		console.log("[sync-known-contracts] ALCHEMY_API_KEY missing, skip");
		return 0;
	}

	const factoryAddress = getFactoryAddress();
	if (!factoryAddress) {
		console.log("[sync-known-contracts] Factory address not configured, skip");
		return 0;
	}

	const client = createPublicClient({
		chain: sepolia,
		transport: http(getRpcUrl()),
	});

	const raw = await client.readContract({
		address: factoryAddress,
		abi: FACTORY_ABI,
		functionName: "getAllArtSense",
	});

	if (!Array.isArray(raw)) return 0;

	const rows = raw as Array<{ artsense: string; name: string; symbol: string; deployedAt: bigint }>;
	const knownAddresses = await getKnownContracts();
	const knownSet = new Set(knownAddresses.map((a) => a.toLowerCase()));
	const missing = rows.map((r) => r.artsense.toLowerCase()).filter((a) => !knownSet.has(a));

	// Factory'da olup DB'de olmayan kontratları recover et (kaçırılmış ArtSenseCreated)
	if (missing.length > 0) {
		const factoryABI = getArtSenseFactoryABI("sepolia");
		const fromBlock = getDeploymentBlock();
		const toBlock = Number(await getBlockNumber(client));
		if (factoryABI && toBlock >= fromBlock) {
			// Alchemy Free: eth_getLogs max 10 blok; range'i chunk'layıp istek atıyoruz
			const chunkSize = getLogsChunkSize();
			const chunkDelayMs = getChunkDelayMs();
			const allLogs: Awaited<ReturnType<typeof getLogs>> = [];
			for (let start = fromBlock; start <= toBlock; start += chunkSize) {
				const end = Math.min(start + chunkSize - 1, toBlock);
				const chunkLogs = await getLogs(client, {
					address: factoryAddress,
					fromBlock: BigInt(start),
					toBlock: BigInt(end),
				});
				allLogs.push(...chunkLogs);
				if (chunkDelayMs > 0 && end < toBlock) await delay(chunkDelayMs);
			}
			const creationInfoByAddress = new Map<
				string,
				{ blockNumber: number; transactionHash: string; logIndex: number; deployer: string; name: string; symbol: string }
			>();
			for (const log of allLogs) {
				if (!log.topics?.length) continue;
				try {
					const decoded = decodeEventLog({
						abi: factoryABI as Abi,
						data: log.data,
						topics: log.topics,
					});
					if (decoded.eventName === "ArtSenseCreated") {
						const args = decoded.args as { artsense?: string; deployer?: string; name?: string; symbol?: string };
						const addr = (args.artsense ?? "").toLowerCase();
						if (addr)
							creationInfoByAddress.set(addr, {
								blockNumber: Number(log.blockNumber),
								transactionHash: (log.transactionHash ?? "").toLowerCase(),
								logIndex: log.logIndex ?? 0,
								deployer: (args.deployer ?? "").toLowerCase(),
								name: args.name ?? "",
								symbol: args.symbol ?? "",
							});
					}
				} catch {
					// skip
				}
			}
			const rowByAddress = new Map(rows.map((r) => [r.artsense.toLowerCase(), r]));
			const factoryAddrLower = factoryAddress.toLowerCase();
			let recoveredCount = 0;
			for (const addr of missing) {
				const info = creationInfoByAddress.get(addr);
				if (info === undefined) continue;
				const row = rowByAddress.get(addr);
				await addKnownContract(addr, {
					createdAt: info.blockNumber * 1000,
					createdAtBlock: info.blockNumber,
					name: row?.name ?? info.name,
					symbol: row?.symbol ?? info.symbol,
				});
				// ArtSenseCreated event'ini DB'ye yaz (Factory sayfasında görünsün; webhook tetiklenmese bile)
				let blockTimestampSec = info.blockNumber;
				try {
					const block = await getBlock(client, { blockNumber: BigInt(info.blockNumber) });
					blockTimestampSec = Number(block.timestamp ?? info.blockNumber);
				} catch {
					// fallback: block number as rough proxy
				}
				const artsenseCreatedEvent: ParsedEvent = {
					id: `${info.transactionHash}-${info.logIndex}`,
					type: "ArtSenseCreated",
					contractAddress: factoryAddrLower,
					transactionHash: info.transactionHash,
					blockNumber: info.blockNumber,
					blockTimestamp: blockTimestampSec,
					logIndex: info.logIndex,
					args: {
						newContractAddress: addr,
						deployer: info.deployer,
						name: row?.name ?? info.name,
						symbol: row?.symbol ?? info.symbol,
					},
				};
				try {
					const inserted = await addEvent(artsenseCreatedEvent);
					if (inserted) emitNewEvents([artsenseCreatedEvent]);
				} catch (e) {
					console.warn("[sync-known-contracts] addEvent(ArtSenseCreated) failed:", addr, e);
				}
				try {
					await updateCustomWebhookVariable(getCustomWebhookVariableName(), { add: [addr] });
				} catch (e) {
					console.warn("[sync-known-contracts] Recovered contract but variable update failed:", addr, e);
				}
				knownSet.add(addr);
				recoveredCount++;
				console.log("[sync-known-contracts] Recovered missed ArtSense:", addr, "block", info.blockNumber);
			}
			if (recoveredCount > 0 && acquireBackfillLock()) {
				runBackfill({ trigger: "manual" })
					.then(({ processed, eventsAdded }) => {
						console.log(`[sync-known-contracts] ✅ Backfill: ${processed} entities, ${eventsAdded} events`);
					})
					.catch((e) => console.error("[sync-known-contracts] Backfill error:", e))
					.finally(() => releaseBackfillLock());
			}
		}
	}

	let synced = 0;
	for (const row of rows) {
		const address = row.artsense.toLowerCase();
		const deployedAt = Number(row.deployedAt);
		await addKnownContract(address, {
			createdAt: deployedAt < 1e12 ? deployedAt * 1000 : deployedAt, // saniye veya ms
			createdAtBlock: 0,
			name: row.name || undefined,
			symbol: row.symbol || undefined,
			onlyUpdateMetadata: true, // Mevcut kayıtlar için sadece name/symbol güncelle
		});
		synced++;
	}

	if (synced > 0) {
		console.log(`[sync-known-contracts] Synced ${synced} contracts from Factory`);
	}
	return synced;
}
