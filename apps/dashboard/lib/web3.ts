import { createThirdwebClient } from "thirdweb";
import { ARTSENSE_V3_SEPOLIA_ADDRESS } from "@fragmented-art/contracts";

/**
 * Get Thirdweb client ID from environment variables
 * Next.js NEXT_PUBLIC_* vars are embedded at build time
 */
function getClientId(): string {
	const id = process.env.NEXT_PUBLIC_THIRDWEB_CLIENT_ID;

	if (!id) {
		console.error(
			"[web3] NEXT_PUBLIC_THIRDWEB_CLIENT_ID is missing or invalid"
		);
		throw new Error(
			"NEXT_PUBLIC_THIRDWEB_CLIENT_ID environment variable is required. Please check your .env.local file."
		);
	}
	return id;
}

/**
 * Get Alchemy API key from environment variables
 */
function getAlchemyKey(): string {
	const key = process.env.NEXT_PUBLIC_ALCHEMY_API_KEY;

	if (!key) {
		console.error(
			"[web3] NEXT_PUBLIC_ALCHEMY_API_KEY is missing or invalid"
		);
		throw new Error(
			"NEXT_PUBLIC_ALCHEMY_API_KEY environment variable is required. Please check your .env.local file."
		);
	}
	return key;
}

/**
 * Get contract address from environment variables or LatestDeployment.json
 * LatestDeployment.json is the single source of truth
 */
function getContractAddressValue(): `0x${string}` | undefined {
	// Env variable varsa onu kullan (override için)
	const envAddr = process.env.NEXT_PUBLIC_CONTRACT_ADDRESS as
		| `0x${string}`
		| undefined;
	if (envAddr) return envAddr;
	
	// Yoksa LatestDeployment.json'dan al
	return ARTSENSE_V3_SEPOLIA_ADDRESS;
}

// Lazy initialization - create client only when needed
let _client: ReturnType<typeof createThirdwebClient> | null = null;
export function getClient() {
	if (!_client) {
		_client = createThirdwebClient({
			clientId: getClientId(),
		});
	}
	return _client;
}

export function getAlchemyApiKey() {
	return getAlchemyKey();
}

export function getContractAddress() {
	return getContractAddressValue();
}

// Export for convenience - these use the getter functions
export const client = getClient();
export const alchemyKey = getAlchemyApiKey();
export const contractAddress = getContractAddress();
