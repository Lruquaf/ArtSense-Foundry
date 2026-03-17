import { SEPOLIA_CHAIN_ID } from "@fragmented-art/contracts";

export type SupportedNetwork = "sepolia" | "mainnet";

export interface NetworkConfig {
	id: SupportedNetwork;
	chainId: number;
	rpcUrl: string;
	etherscanBaseUrl: string;
	label: string;
}

const ALCHEMY_BASE_URL = "https://eth-{network}.g.alchemy.com/v2";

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
		rpcUrl: `${ALCHEMY_BASE_URL.replace("{network}", "sepolia")}/${ALCHEMY_API_KEY}`,
		etherscanBaseUrl: "https://sepolia.etherscan.io",
		label: "Ethereum Sepolia",
	},
	mainnet: {
		id: "mainnet",
		chainId: 1,
		rpcUrl: `${ALCHEMY_BASE_URL.replace("{network}", "mainnet")}/${ALCHEMY_API_KEY}`,
		etherscanBaseUrl: "https://etherscan.io",
		label: "Ethereum Mainnet",
	},
};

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

