/**
 * Safe Multisig Configuration
 * 
 * Safe wallet configuration for ArtSenseV3 Admin Dashboard
 */

export const SAFE_CONFIG = {
	// Sepolia Safe Factory Address
	SAFE_FACTORY_ADDRESS: "0xa6B71E26C5e0845f74c812102Ca7114b6a896AB2" as const,

	// Safe Transaction Service: use unified API to avoid 308 redirect.
	// Redirect from safe-transaction-*.safe.global drops Authorization header in browsers → unauthenticated 5k limit.
	// Direct api.safe.global + Bearer token → Builder plan 50k limit applies.
	TX_SERVICE_URL: "https://api.safe.global/tx-service/sep/api" as const,

	// Safe Wallet Address (deploy edildikten sonra set edilecek)
	// Environment variable'dan okunur: NEXT_PUBLIC_SAFE_ADDRESS
	SAFE_ADDRESS: (process.env.NEXT_PUBLIC_SAFE_ADDRESS as `0x${string}` | undefined) as
		| `0x${string}`
		| undefined,

	// Signer Configuration
	// Environment variables'dan okunur: NEXT_PUBLIC_SAFE_SIGNER_1, NEXT_PUBLIC_SAFE_SIGNER_2, NEXT_PUBLIC_SAFE_SIGNER_3
	SIGNERS: [
		process.env.NEXT_PUBLIC_SAFE_SIGNER_1 as `0x${string}` | undefined,
		process.env.NEXT_PUBLIC_SAFE_SIGNER_2 as `0x${string}` | undefined,
		process.env.NEXT_PUBLIC_SAFE_SIGNER_3 as `0x${string}` | undefined,
	].filter((s): s is `0x${string}` => s !== undefined),

	// Threshold (2/3)
	THRESHOLD: 2 as const,

	// Chain ID (Sepolia)
	CHAIN_ID: 11155111 as const,

	// Safe API Key - required for safe.global endpoints (get from https://developer.safe.global/)
	API_KEY: process.env.NEXT_PUBLIC_SAFE_API_KEY as string | undefined,

	// Safe Contract Addresses for Sepolia (v1.4.1)
	// These are the official Safe contract addresses deployed on Sepolia
	// Source: https://github.com/safe-global/safe-deployments
	// Sepolia chain ID: 11155111 uses "canonical" deployment
	CONTRACT_ADDRESSES: {
		// Safe Singleton (SafeL2.sol for Sepolia) - canonical deployment
		safeSingletonAddress: "0x29fcB43b46531BcA003ddC8FCB67FFE91900C762" as const,
		// Safe Proxy Factory - same address across all networks
		safeProxyFactoryAddress: "0xa6B71E26C5e0845f74c812102Ca7114b6a896AB2" as const,
		// MultiSend - canonical deployment
		multiSendAddress: "0x38869bf66a61cF6bDB996A6aE40D5853Fd43B526" as const,
		// MultiSendCallOnly - will fetch from deployments if needed
		multiSendCallOnlyAddress: "0x9641d764fc13c8B624c04430C7356C1C7C8102e2" as const,
		// Fallback Handler - will fetch from deployments if needed
		fallbackHandlerAddress: "0x017062a1dE2FE6b99BE3d9d37841FeD19F573804" as const,
		// SignMessageLib - will fetch from deployments if needed
		signMessageLibAddress: "0x98FFBBF51bb33A056B08d511711bbc17244A4598" as const,
		// CreateCall - will fetch from deployments if needed
		createCallAddress: "0xB19D6FFc2182150F8Eb585b79D4ABcd7C5640A9d" as const,
		// SimulateTxAccessor - will fetch from deployments if needed
		simulateTxAccessorAddress: "0x3d4BA2EBD4F6b4E9e5b9c4C70349c4e892f5e79D" as const,
	} as const,
} as const;

/**
 * Get Safe address from config
 */
export function getSafeAddress(): `0x${string}` | undefined {
	return SAFE_CONFIG.SAFE_ADDRESS;
}

/**
 * Check if Safe is configured
 */
export function isSafeConfigured(): boolean {
	return SAFE_CONFIG.SAFE_ADDRESS !== undefined;
}

/**
 * Get Safe signers
 */
export function getSafeSigners(): `0x${string}`[] {
	return SAFE_CONFIG.SIGNERS;
}

/**
 * Check if address is a Safe signer
 */
export function isSafeSigner(address: string): boolean {
	return SAFE_CONFIG.SIGNERS.some(
		(signer) => signer.toLowerCase() === address.toLowerCase()
	);
}
