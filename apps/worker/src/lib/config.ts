// ENV VAR KULLANMAZ - LatestDeployment.json ve ArtSenseV1Deployment.json tek kaynak
import { mainnet, sepolia } from "viem/chains";
import {
	getAlchemyRpcUrl,
	getArtSenseFactoryAddress,
	getArtSenseV1Address as getV1AddressFromDeployment,
	getArtSenseV1DeploymentBlock as getV1BlockFromDeployment,
	getArtSenseV1ABI as getV1ABIFromDeployment,
} from "@fragmented-art/contracts";
import { getContractAddress as getContractAddressFromFile } from "./get-contract-address.js";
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
 * ArtSenseV1 kontrat adresini döner.
 * ArtSenseV1Deployment.json'dan okunur — env variable yoktur.
 * Adres konfigüre edilmemişse (sıfır adres / boş ABI) null döner.
 */
export function getArtSenseV1Address(): `0x${string}` | null {
	return getV1AddressFromDeployment(getWorkerNetwork());
}

/**
 * ArtSenseV1'in deploy edildiği blok numarasını döner.
 * Backfill başlangıç bloğu olarak kullanılır.
 * ArtSenseV1Deployment.json'dan okunur.
 */
export function getArtSenseV1DeploymentBlock(): number {
	return getV1BlockFromDeployment(getWorkerNetwork());
}

/**
 * ArtSenseV1 ABI'sini döner.
 * ArtSenseV1Deployment.json'dan okunur.
 * ABI konfigüre edilmemişse null döner.
 */
export function getArtSenseV1ABI(): readonly unknown[] | null {
	return getV1ABIFromDeployment(getWorkerNetwork());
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

// --- Backfill parametreleri ---

/** Chunk'lar arası bekleme (ms). 200–400 önerilir. */
export function getChunkDelayMs(): number {
	const raw = process.env.BACKFILL_CHUNK_DELAY_MS;
	if (raw != null && raw !== "") {
		const n = parseInt(raw, 10);
		if (!Number.isNaN(n) && n >= 0) return n;
	}
	return 250;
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

/**
 * Backfill için Etherscan indexleme gecikmesine karşı blok tamponu.
 * Her run'da toBlock = currentBlock - BUFFER olarak hesaplanır.
 * Bu sayede son N blok bir sonraki run'da yeniden kontrol edilir.
 *
 * Neden gerekli: Yeni deploy edilen kontratların eventleri Etherscan'a gecikmeli
 * (genellikle 30–120 saniye) düşer. Hemen çalışan backfill 0 event döndürse de
 * setLastBackfillBlock(currentBlock) çağrılır → sonraki run o blokları atlar.
 * Buffer ile son N blok her zaman yeniden sorgulanır.
 *
 * Ethereum: ~12s/blok → 10 blok ≈ 2 dakika gecikme marjı.
 * Varsayılan: 10
 */
export function getEtherscanConfirmationBuffer(): number {
	const raw = process.env.ETHERSCAN_CONFIRMATION_BUFFER;
	if (raw != null && raw !== "") {
		const n = parseInt(raw, 10);
		if (!Number.isNaN(n) && n >= 0) return n;
	}
	return 10;
}

/**
 * Etherscan getLogs sayfa istekleri arası bekleme (ms).
 * Free tier 3 çağrı/sn → 400ms güvenli marj. PAYG veya Lite+ planlarda 150-200ms kullanılabilir.
 * Varsayılan: 400ms
 */
export function getEtherscanLogsDelayMs(): number {
	const raw = process.env.ETHERSCAN_LOGS_DELAY_MS;
	if (raw != null && raw !== "") {
		const n = parseInt(raw, 10);
		if (!Number.isNaN(n) && n >= 0) return n;
	}
	return 400;
}
