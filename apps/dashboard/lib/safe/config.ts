/**
 * Safe Multisig Configuration
 *
 * Merkezi Safe wallet konfigürasyonu.
 * NEXT_PUBLIC_SAFE_CHAIN_ID, NEXT_PUBLIC_SAFE_THRESHOLD ile parametrik.
 */

/** EIP-3770 chain short name: Safe API ve app URL'leri için */
const CHAIN_SHORT_NAMES: Record<number, string> = {
	1: "eth",
	11155111: "sep",
};

/** Varsayılan chain ID (Sepolia) */
const DEFAULT_CHAIN_ID = 11155111;

/** Varsayılan threshold */
const DEFAULT_THRESHOLD = 2;

/** Safe App base URL (chain-agnostic) */
export const SAFE_APP_BASE = "https://app.safe.global" as const;

/** Safe API base URL (proxy upstream) */
export const SAFE_API_BASE_URL = "https://api.safe.global" as const;

/** Sepolia Safe contract adresleri (v1.4.1 canonical) - https://github.com/safe-global/safe-deployments */
const SEPOLIA_CONTRACT_ADDRESSES = {
	safeSingletonAddress: "0x29fcB43b46531BcA003ddC8FCB67FFE91900C762" as const,
	safeProxyFactoryAddress: "0xa6B71E26C5e0845f74c812102Ca7114b6a896AB2" as const,
	multiSendAddress: "0x38869bf66a61cF6bDB996A6aE40D5853Fd43B526" as const,
	multiSendCallOnlyAddress: "0x9641d764fc13c8B624c04430C7356C1C7C8102e2" as const,
	fallbackHandlerAddress: "0x017062a1dE2FE6b99BE3d9d37841FeD19F573804" as const,
	signMessageLibAddress: "0x98FFBBF51bb33A056B08d511711bbc17244A4598" as const,
	createCallAddress: "0xB19D6FFc2182150F8Eb585b79D4ABcd7C5640A9d" as const,
	simulateTxAccessorAddress: "0x3d4BA2EBD4F6b4E9e5b9c4C70349c4e892f5e79D" as const,
} as const;

/** Mainnet Safe contract adresleri (v1.4.1 canonical - safe.json, safe_proxy_factory, multi_send, vb.) */
const MAINNET_CONTRACT_ADDRESSES = {
	safeSingletonAddress: "0x41675C099F32341bf84BFc5382aF534df5C7461a" as const,
	safeProxyFactoryAddress: "0xa6B71E26C5e0845f74c812102Ca7114b6a896AB2" as const,
	multiSendAddress: "0xA238CBeb22cD6e59759666A5c5786a500ABCc32f" as const,
	multiSendCallOnlyAddress: "0x40A2aCCbd92BCA938b02010E17A5b8929b49130D" as const,
	fallbackHandlerAddress: "0xf48f2B2d2a534e402487b3ee7C18c33Aec0Fe5e4" as const,
	signMessageLibAddress: "0xA65387F16B013cf7Af4fBCF4e4eB5D3c0B0c0c0" as const,
	createCallAddress: "0x7cbB62EaA69F79e6873cD1ecB2392971036cFAa4" as const,
	simulateTxAccessorAddress: "0x59AD6735bCd8152B84860Cb256dD9e96b85Fae5B" as const,
} as const;

function getChainId(): number {
	const raw = process.env.NEXT_PUBLIC_SAFE_CHAIN_ID ?? process.env.NEXT_PUBLIC_CHAIN_ID;
	if (raw != null && raw !== "") {
		const n = parseInt(raw, 10);
		if (!Number.isNaN(n)) return n;
	}
	return DEFAULT_CHAIN_ID;
}

function getThreshold(): number {
	const raw = process.env.NEXT_PUBLIC_SAFE_THRESHOLD;
	if (raw != null && raw !== "") {
		const n = parseInt(raw, 10);
		if (!Number.isNaN(n) && n >= 1) return n;
	}
	return DEFAULT_THRESHOLD;
}

export function getChainShortName(chainId?: number): string {
	const id = chainId ?? getChainId();
	return CHAIN_SHORT_NAMES[id] ?? "sep";
}

/** chainIdOverride: bağlı cüzdan zinciri; verilmezse env `NEXT_PUBLIC_SAFE_CHAIN_ID` kullanılır */
export function getTxServiceUrl(chainIdOverride?: number): string {
	const short = getChainShortName(chainIdOverride);
	return `/api/safe-tx-service/tx-service/${short}/api` as const;
}

export const SAFE_CONFIG = {
	SAFE_FACTORY_ADDRESS: "0xa6B71E26C5e0845f74c812102Ca7114b6a896AB2" as const,

	get TX_SERVICE_URL(): string {
		return getTxServiceUrl();
	},

	SAFE_ADDRESS: (process.env.NEXT_PUBLIC_SAFE_ADDRESS as `0x${string}` | undefined) as
		| `0x${string}`
		| undefined,

	/**
	 * Safe signer adresleri.
	 *
	 * Faz 8: NEXT_PUBLIC_SAFE_SIGNER_* env var'ları deprecated olarak işaretlendi.
	 * Yeni kurulumlar için signer adresleri Settings > Admin Wallets sayfasından
	 * DB'ye kaydedilir. Bu getter geriye uyumluluk amacıyla korunmaktadır.
	 * Env var set edilmemişse (boş veya undefined) o signer atlanır.
	 */
	get SIGNERS(): `0x${string}`[] {
		return [
			process.env.NEXT_PUBLIC_SAFE_SIGNER_1,
			process.env.NEXT_PUBLIC_SAFE_SIGNER_2,
			process.env.NEXT_PUBLIC_SAFE_SIGNER_3,
		].filter((s): s is `0x${string}` => !!s && s.startsWith("0x"));
	},

	get THRESHOLD(): number {
		return getThreshold();
	},

	get CHAIN_ID(): number {
		return getChainId();
	},

	get CONTRACT_ADDRESSES():
		| typeof SEPOLIA_CONTRACT_ADDRESSES
		| typeof MAINNET_CONTRACT_ADDRESSES {
		const id = getChainId();
		return id === 1 ? MAINNET_CONTRACT_ADDRESSES : SEPOLIA_CONTRACT_ADDRESSES;
	},
} as const;

export function getSafeAddress(): `0x${string}` | undefined {
	return SAFE_CONFIG.SAFE_ADDRESS;
}

export function isSafeConfigured(): boolean {
	return SAFE_CONFIG.SAFE_ADDRESS !== undefined;
}

export function getSafeSigners(): `0x${string}`[] {
	return SAFE_CONFIG.SIGNERS;
}

export function isSafeSigner(address: string): boolean {
	return SAFE_CONFIG.SIGNERS.some(
		(signer) => signer.toLowerCase() === address.toLowerCase()
	);
}

/**
 * Safe App URL'leri: home, transaction detay vb.
 * @param safeAddress - Safe wallet adresi
 * @param path - "home" | "transaction" (transaction detay için id gerekir)
 * @param txId - Transaction ID (path=transaction için)
 */
export function getSafeAppUrl(
	safeAddress: string,
	path: "home" | "transaction" = "home",
	txId?: string
): string {
	const short = getChainShortName();
	const prefix = `${short}:${safeAddress || ""}`;
	if (path === "transaction" && txId) {
		return `${SAFE_APP_BASE}/transactions/tx?safe=${prefix}&id=${txId}`;
	}
	return `${SAFE_APP_BASE}/home?safe=${prefix}`;
}
