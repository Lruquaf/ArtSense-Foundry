// ENV VAR KULLANMAZ - LatestDeployment.json tek kaynak
import { mainnet, sepolia } from "viem/chains";
import { getAlchemyRpcUrl } from "@fragmented-art/contracts";
import { getContractAddress as getContractAddressFromFile } from "./get-contract-address.js";
import { getArtSenseFactoryAddress } from "@fragmented-art/contracts";
import { getKnownContracts } from "@fragmented-art/db";

export type WorkerNetwork = "sepolia" | "mainnet";

/**
 * WORKER_NETWORK veya CHAIN_ID env'den network döner.
 * WORKER_NETWORK: "sepolia" | "mainnet" (öncelikli)
 * CHAIN_ID: 11155111 -> sepolia, 1 -> mainnet
 * Varsayılan: sepolia
 */
export function getWorkerNetwork(): WorkerNetwork {
	const env = process.env.WORKER_NETWORK?.toLowerCase();
	if (env === "mainnet" || env === "sepolia") return env;

	const chainId = process.env.CHAIN_ID;
	if (chainId) {
		const n = parseInt(chainId, 10);
		if (n === 1) return "mainnet";
		if (n === 11155111) return "sepolia";
	}
	return "sepolia";
}

/**
 * getWorkerNetwork()'e göre viem chain döner.
 */
export function getWorkerChain() {
	return getWorkerNetwork() === "mainnet" ? mainnet : sepolia;
}

/**
 * @deprecated Artık kullanılmamalı. Multi-address desteği için getKnownContractAddresses() kullanın.
 * Fallback olarak bırakılmıştır.
 */
export function getContractAddress(): `0x${string}` {
	return getContractAddressFromFile();
}

/**
 * @deprecated Artık kullanılmamalı. Multi-address desteği için getKnownContractAddresses() kullanın.
 */
export function getContractAddressString(): string {
	return getContractAddressFromFile();
}

/**
 * Tüm bilinen ArtSense kontrat adreslerini döner.
 * DB'den getKnownContracts() ile alınır.
 */
export async function getKnownContractAddresses(): Promise<`0x${string}`[]> {
	const contracts = await getKnownContracts();
	return contracts.map((c) => c as `0x${string}`);
}

/**
 * Factory kontrat adresini döner.
 * LatestDeployment.json'dan getArtSenseFactoryAddress(getWorkerNetwork()) ile alınır.
 * @returns Factory adresi veya null (yapılandırılmamışsa)
 */
export function getFactoryAddress(): `0x${string}` | null {
	const envAddr = process.env.ART_SENSE_FACTORY_ADDRESS;
	if (envAddr) {
		return envAddr as `0x${string}`;
	}
	return getArtSenseFactoryAddress(getWorkerNetwork());
}

/**
 * Merkezi RPC URL getter.
 * - WORKER_RPC_URL set ise doğrudan kullanılır (tam override)
 * - WORKER_NETWORK: "sepolia" | "mainnet" (varsayılan: sepolia)
 * - Aksi halde ALCHEMY_API_KEY ile Alchemy URL oluşturulur
 */
export function getRpcUrl(): string {
	const override = process.env.WORKER_RPC_URL?.trim();
	if (override) return override;

	const key = process.env.ALCHEMY_API_KEY;
	if (!key) {
		throw new Error("ALCHEMY_API_KEY is required for historical events");
	}
	return getAlchemyRpcUrl(getWorkerNetwork(), key);
}

// --- Backfill rate limit parametreleri (Alchemy Free tier için) ---

/** getLogs başına blok sayısı. Alchemy Free: max 10. PAYG: 100–1000. */
export function getChunkSize(): number {
	const raw = process.env.ALCHEMY_GETLOGS_BLOCK_RANGE;
	if (raw != null && raw !== "") {
		const n = parseInt(raw, 10);
		if (!Number.isNaN(n) && n >= 1) return Math.min(n, 10_000);
	}
	return 10;
}

/** Chunk'lar arası bekleme (ms). 200–400 önerilir. */
export function getChunkDelayMs(): number {
	const raw = process.env.BACKFILL_CHUNK_DELAY_MS;
	if (raw != null && raw !== "") {
		const n = parseInt(raw, 10);
		if (!Number.isNaN(n) && n >= 0) return n;
	}
	return 250;
}

/** getBlock paralel batch boyutu. */
export function getBlockBatchSize(): number {
	const raw = process.env.BACKFILL_BLOCK_BATCH_SIZE;
	if (raw != null && raw !== "") {
		const n = parseInt(raw, 10);
		if (!Number.isNaN(n) && n >= 1) return Math.min(n, 50);
	}
	return 5;
}

/** getBlock batch'leri arası bekleme (ms). */
export function getBlockDelayMs(): number {
	const raw = process.env.BACKFILL_BLOCK_DELAY_MS;
	if (raw != null && raw !== "") {
		const n = parseInt(raw, 10);
		if (!Number.isNaN(n) && n >= 0) return n;
	}
	return 120;
}

/** Kontratlar arası bekleme (ms). */
export function getEntityDelayMs(): number {
	const raw = process.env.BACKFILL_ENTITY_DELAY_MS;
	if (raw != null && raw !== "") {
		const n = parseInt(raw, 10);
		if (!Number.isNaN(n) && n >= 0) return n;
	}
	return 300;
}

/** 429 durumunda tekrar deneme sayısı. */
export function getRetryCount(): number {
	const raw = process.env.BACKFILL_RETRY_COUNT;
	if (raw != null && raw !== "") {
		const n = parseInt(raw, 10);
		if (!Number.isNaN(n) && n >= 0) return n;
	}
	return 4;
}

/** Exponential backoff başlangıç (ms). */
export function getRetryInitialMs(): number {
	const raw = process.env.BACKFILL_RETRY_INITIAL_MS;
	if (raw != null && raw !== "") {
		const n = parseInt(raw, 10);
		if (!Number.isNaN(n) && n >= 0) return n;
	}
	return 1000;
}

/** Backfill ile recover edilen event'ler için per-event alert eşiği (saat). Bu süreden eski event'ler için alert oluşturulmaz. */
export function getBackfillAlertStaleThresholdHours(): number {
	const raw = process.env.BACKFILL_ALERT_STALE_THRESHOLD_HOURS;
	if (raw != null && raw !== "") {
		const n = parseInt(raw, 10);
		if (!Number.isNaN(n) && n >= 0) return n;
	}
	return 24;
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
