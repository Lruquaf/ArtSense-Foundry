/**
 * Factory'dan getAllArtSense() çağırıp KnownContract tablosunu name/symbol ile senkron eder.
 * 4.2C: Mevcut kontratlar için name/symbol doldurulur.
 * Factory recovery: Factory'da olup DB'de olmayan kontratları bulur, addKnownContract + webhook variable + backfill yapar.
 */
import { createPublicClient, http } from "viem";
import { getLogs, getBlockNumber } from "viem/actions";
import { decodeEventLog, type Abi } from "viem";
import { sepolia } from "viem/chains";
import { getArtSenseFactoryAddress, getArtSenseFactoryABI, type HexAddress } from "@fragmented-art/contracts";
import { addKnownContract, getKnownContracts } from "@fragmented-art/db";
import { getDeploymentBlock } from "./historical-events.js";
import { updateCustomWebhookVariable, getCustomWebhookVariableName } from "./alchemy-notify-api.js";
import { performBackfillForNewContract } from "./gap-backfill.js";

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
			const creationBlockByAddress = new Map<string, number>();
			for (const log of allLogs) {
				if (!log.topics?.length) continue;
				try {
					const decoded = decodeEventLog({
						abi: factoryABI as Abi,
						data: log.data,
						topics: log.topics,
					});
					if (decoded.eventName === "ArtSenseCreated") {
						const args = decoded.args as { artsense?: string };
						const addr = (args.artsense ?? "").toLowerCase();
						if (addr) creationBlockByAddress.set(addr, Number(log.blockNumber));
					}
				} catch {
					// skip
				}
			}
			const rowByAddress = new Map(rows.map((r) => [r.artsense.toLowerCase(), r]));
			for (const addr of missing) {
				const block = creationBlockByAddress.get(addr);
				if (block === undefined) continue;
				const row = rowByAddress.get(addr);
				await addKnownContract(addr, {
					createdAt: block * 1000,
					createdAtBlock: block,
					name: row?.name,
					symbol: row?.symbol,
				});
				try {
					await updateCustomWebhookVariable(getCustomWebhookVariableName(), { add: [addr] });
				} catch (e) {
					console.warn("[sync-known-contracts] Recovered contract but variable update failed:", addr, e);
				}
				await performBackfillForNewContract(addr, block);
				knownSet.add(addr);
				console.log("[sync-known-contracts] Recovered missed ArtSense:", addr, "block", block);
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
