/**
 * Merkezi block explorer (Etherscan/Basescan) konfigürasyonu.
 * chainId → apiUrl, baseUrl, apiKeyEnvVar eşlemesi.
 * Worker (etherscan-client, verify-worker, alert) ve Dashboard tarafından kullanılır.
 */

export interface ExplorerConfig {
	/** Etherscan/Basescan API base URL (verifysourcecode, getabi vb.) */
	apiUrl: string;
	/** Explorer web base URL (tx/, address/ linkleri için) */
	baseUrl: string;
	/** API key env değişken adı */
	apiKeyEnvVar: string;
}

/** Desteklenen chainId'ler için explorer konfigürasyonu */
export const EXPLORER_CONFIG: Record<number, ExplorerConfig> = {
	1: {
		apiUrl: "https://api.etherscan.io/api",
		baseUrl: "https://etherscan.io",
		apiKeyEnvVar: "ETHERSCAN_MAINNET_API_KEY",
	},
	11155111: {
		apiUrl: "https://api-sepolia.etherscan.io/api",
		baseUrl: "https://sepolia.etherscan.io",
		apiKeyEnvVar: "ETHERSCAN_SEPOLIA_API_KEY",
	},
	8453: {
		apiUrl: "https://api.basescan.org/api",
		baseUrl: "https://basescan.org",
		apiKeyEnvVar: "BASESCAN_MAINNET_API_KEY",
	},
	84532: {
		apiUrl: "https://api-sepolia.basescan.org/api",
		baseUrl: "https://sepolia.basescan.org",
		apiKeyEnvVar: "BASESCAN_SEPOLIA_API_KEY",
	},
} as const;

/**
 * chainId için explorer base URL döner.
 * @param chainId - Zincir ID (1, 11155111, 8453, 84532)
 * @param fallback - Bilinmeyen chainId için fallback (varsayılan: etherscan.io)
 */
export function getExplorerBaseUrl(
	chainId: number,
	fallback: string = "https://etherscan.io",
): string {
	const cfg = EXPLORER_CONFIG[chainId];
	return cfg?.baseUrl ?? fallback;
}

/**
 * chainId için Etherscan/Basescan API URL döner.
 */
export function getEtherscanApiUrl(chainId: number): string {
	const cfg = EXPLORER_CONFIG[chainId];
	if (!cfg) {
		throw new Error(`[explorer] Unsupported chainId: ${chainId}`);
	}
	return cfg.apiUrl;
}

/**
 * chainId için tam explorer config döner.
 */
export function getExplorerConfig(chainId: number): ExplorerConfig {
	const cfg = EXPLORER_CONFIG[chainId];
	if (!cfg) {
		throw new Error(`[explorer] Unsupported chainId: ${chainId}`);
	}
	return cfg;
}

/** Sepolia ve Mainnet chain ID'leri (network name → chainId) */
export const CHAIN_IDS = {
	sepolia: 11155111,
	mainnet: 1,
} as const;

/**
 * network name için explorer base URL.
 * Worker ETHERSCAN_BASE fallback için kullanılır.
 */
export function getExplorerBaseUrlForNetwork(
	network: "sepolia" | "mainnet",
): string {
	return getExplorerBaseUrl(CHAIN_IDS[network]);
}
