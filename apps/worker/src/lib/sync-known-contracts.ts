/**
 * Factory'dan getAllArtSense() çağırıp KnownContract tablosunu name/symbol ile senkron eder.
 * 4.2C: Mevcut kontratlar için name/symbol doldurulur.
 * Factory recovery: Factory'da olup DB'de olmayan kontratları bulur, addKnownContract + webhook variable + backfill yapar.
 * Recovery log taraması Etherscan getLogs API üzerinden yapılır — eth_getBlock çağrısı yoktur.
 * getAllArtSense() readContract (eth_call) için viem client korunur.
 */
import { createPublicClient, http } from "viem";
import { decodeEventLog, type Abi } from "viem";
import { getArtSenseFactoryABI, type HexAddress } from "@fragmented-art/contracts";
import { addKnownContract, addEvent, getKnownContracts } from "@fragmented-art/db";
import type { ParsedEvent } from "@fragmented-art/db";
import { getDeploymentBlock, getFactoryAddress, getRpcUrl, getWorkerChain, getWorkerNetwork, getEtherscanLogsDelayMs } from "./config.js";
import { updateCustomWebhookVariable, getCustomWebhookVariableName } from "./alchemy-notify-api.js";
import { runBackfill } from "./backfill.js";
import { acquireBackfillLock, releaseBackfillLock } from "./backfill-lock.js";
import { emitNewEvents } from "./sse-emitter.js";
import {
	fetchLogsFromEtherscan,
	fetchBlockNumberFromEtherscan,
	type EtherscanLog,
} from "./etherscan-logs-client.js";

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

	// getAllArtSense() eth_call — viem client (Alchemy RPC) üzerinden yapılır
	const client = createPublicClient({
		chain: getWorkerChain(),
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
		const factoryABI = getArtSenseFactoryABI(getWorkerNetwork());
		const fromBlock = getDeploymentBlock();
		// Etherscan proxy ile güncel blok numarasını al — getBlockNumber(client) kaldırıldı
		const toBlock = await fetchBlockNumberFromEtherscan(getWorkerChain().id);
		if (factoryABI && toBlock >= fromBlock) {
			// Tek Etherscan çağrısı (paginated) — chunk döngüsü kaldırıldı
			const allLogs: EtherscanLog[] = await fetchLogsFromEtherscan(
				getWorkerChain().id,
				factoryAddress,
				fromBlock,
				toBlock,
				{ delayMs: getEtherscanLogsDelayMs() },
			);
			const creationInfoByAddress = new Map<
				string,
				{
					blockNumber: number;
					blockTimestamp: number;
					transactionHash: string;
					logIndex: number;
					deployer: string;
					name: string;
					symbol: string;
				}
			>();
			for (const log of allLogs) {
				if (!log.topics?.length) continue;
				try {
					const decoded = decodeEventLog({
						abi: factoryABI as Abi,
						data: log.data as `0x${string}`,
						topics: log.topics as [`0x${string}`, ...`0x${string}`[]],
					});
					if (decoded.eventName === "ArtSenseCreated") {
						const args = decoded.args as { artsense?: string; deployer?: string; name?: string; symbol?: string };
						const addr = (args.artsense ?? "").toLowerCase();
						if (addr)
							creationInfoByAddress.set(addr, {
								blockNumber: parseInt(log.blockNumber, 16),
								blockTimestamp: parseInt(log.timeStamp, 16), // Etherscan log'dan — getBlock yok
								transactionHash: log.transactionHash.toLowerCase(),
								logIndex: parseInt(log.logIndex, 16),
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
				// blockTimestamp Etherscan log'dan geldi — getBlock çağrısı yapılmaz
				const blockTimestampSec = info.blockTimestamp;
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
