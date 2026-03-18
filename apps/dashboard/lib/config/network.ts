import {
	SEPOLIA_CHAIN_ID,
	getAlchemyRpcUrl,
	getExplorerBaseUrlForNetwork,
} from "@fragmented-art/contracts";

export type SupportedNetwork = "sepolia" | "mainnet";

export interface NetworkConfig {
	id: SupportedNetwork;
	chainId: number;
	rpcUrl: string;
	etherscanBaseUrl: string;
	label: string;
}

function getAlchemyApiKey(): string {
	const key = process.env.NEXT_PUBLIC_ALCHEMY_API_KEY;
	if (!key) {
		console.error(
			"[network-config] NEXT_PUBLIC_ALCHEMY_API_KEY is missing or invalid",
		);
		throw new Error(
			"NEXT_PUBLIC_ALCHEMY_API_KEY environment variable is required. Please check your .env.local file.",
		);
	}
	return key;
}

const ALCHEMY_API_KEY = getAlchemyApiKey();

export const NETWORKS: Record<SupportedNetwork, NetworkConfig> = {
	sepolia: {
		id: "sepolia",
		chainId: SEPOLIA_CHAIN_ID,
		rpcUrl: getAlchemyRpcUrl("sepolia", ALCHEMY_API_KEY),
		etherscanBaseUrl: getExplorerBaseUrlForNetwork("sepolia"),
		label: "Ethereum Sepolia",
	},
	mainnet: {
		id: "mainnet",
		chainId: 1,
		rpcUrl: getAlchemyRpcUrl("mainnet", ALCHEMY_API_KEY),
		etherscanBaseUrl: getExplorerBaseUrlForNetwork("mainnet"),
		label: "Ethereum Mainnet",
	},
};

/** Desteklenen chain ID listesi (hardcoded değil, config'den) */
export const SUPPORTED_CHAIN_IDS: readonly number[] = Object.values(
	NETWORKS
).map((n) => n.chainId);

/** Desteklenen ağ etiketlerini "X or Y" formatında döner */
export function getSupportedNetworkLabels(): string {
	return Object.values(NETWORKS)
		.map((n) => n.label)
		.join(" or ");
}

export function getNetworkByChainId(chainId?: number | null): NetworkConfig {
	if (chainId === NETWORKS.mainnet.chainId) {
		return NETWORKS.mainnet;
	}
	// Varsayılan: Sepolia
	return NETWORKS.sepolia;
}

export function getDefaultNetwork(): NetworkConfig {
	return NETWORKS.sepolia;
}

/**
 * Merkezi RPC URL getter.
 * - NEXT_PUBLIC_RPC_URL set ise tüm zincirler için override olarak kullanılır
 * - chainId verilmezse varsayılan ağ (Sepolia) kullanılır
 */
export function getRpcUrl(chainId?: number | null): string {
	const override = process.env.NEXT_PUBLIC_RPC_URL?.trim();
	if (override) return override;
	const network =
		chainId != null
			? getNetworkByChainId(chainId)
			: getDefaultNetwork();
	return network.rpcUrl;
}

