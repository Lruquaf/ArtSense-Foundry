/**
 * Safe SDK Client Setup
 *
 * Creates Safe SDK instance for interacting with Safe wallets.
 * Protocol Kit v6 uses provider + signer (no EthersAdapter).
 */

import Safe from "@safe-global/protocol-kit";
import { getSafeAddress, SAFE_CONFIG } from "./config";

/**
 * RPC URL for Sepolia (read-only operations)
 */
export function getRpcUrl(): string {
	const alchemyKey = process.env.NEXT_PUBLIC_ALCHEMY_API_KEY;
	if (!alchemyKey) {
		throw new Error("NEXT_PUBLIC_ALCHEMY_API_KEY is required");
	}
	return `https://eth-sepolia.g.alchemy.com/v2/${alchemyKey}`;
}

/** Minimal Safe ABI for reading nonce (execution order). */
const SAFE_NONCE_ABI = ["function nonce() view returns (uint256)"] as const;

/**
 * Get the Safe's current on-chain nonce.
 * Safe only allows executing the transaction whose nonce matches this value (strict order).
 */
export async function getSafeCurrentNonce(): Promise<number> {
	const safeAddress = getSafeAddress();
	if (!safeAddress) {
		throw new Error("Safe address not configured");
	}
	const { ethers } = await import("ethers");
	const provider = new ethers.JsonRpcProvider(getRpcUrl());
	const safe = new ethers.Contract(safeAddress, SAFE_NONCE_ABI, provider);
	const nonce = await safe.nonce();
	return Number(nonce);
}

/**
 * Get Safe SDK instance
 *
 * Protocol Kit v6: Safe.init({ provider, signer, safeAddress })
 * - provider: EIP-1193 (window.ethereum) or RPC URL
 * - signer: owner address string (for signing via provider)
 *
 * @param provider - EIP-1193 provider (e.g. window.ethereum or Thirdweb wallet provider) for signing
 * @param signerAddress - Safe owner address
 * @param chainId - Optional chain ID to verify network. If not provided, will be detected from provider.
 */
export async function getSafeSDK(
	provider: import("ethers").Eip1193Provider,
	signerAddress: string,
	chainId?: number
): Promise<Safe> {
	const safeAddress = getSafeAddress();
	if (!safeAddress) {
		throw new Error("Safe address not configured. Please set NEXT_PUBLIC_SAFE_ADDRESS");
	}

	// Check provider network before initializing Safe SDK
	const { ethers } = await import("ethers");
	const ethersProvider = new ethers.BrowserProvider(provider);
	const network = await ethersProvider.getNetwork();
	const expectedChainId = BigInt(SAFE_CONFIG.CHAIN_ID);
	const detectedChainId = Number(network.chainId);

	// Use provided chainId if available, otherwise use detected chainId
	const actualChainId = chainId ?? detectedChainId;

	if (BigInt(actualChainId) !== expectedChainId) {
		throw new Error(
			`Network mismatch: Your wallet is connected to chain ${actualChainId}, but Safe is configured for Sepolia (chain ${SAFE_CONFIG.CHAIN_ID}). Please switch your wallet to Sepolia network and try again.`
		);
	}

	// Configure contract networks for Sepolia
	// Safe SDK v6 needs explicit contract addresses for some networks
	// Use BigInt for chain ID as Safe SDK expects it
	const chainIdBigInt = BigInt(SAFE_CONFIG.CHAIN_ID);
	const contractNetworks: Record<string, any> = {
		[String(chainIdBigInt)]: {
			safeSingletonAddress: SAFE_CONFIG.CONTRACT_ADDRESSES.safeSingletonAddress,
			safeProxyFactoryAddress: SAFE_CONFIG.CONTRACT_ADDRESSES.safeProxyFactoryAddress,
			multiSendAddress: SAFE_CONFIG.CONTRACT_ADDRESSES.multiSendAddress,
			multiSendCallOnlyAddress: SAFE_CONFIG.CONTRACT_ADDRESSES.multiSendCallOnlyAddress,
			fallbackHandlerAddress: SAFE_CONFIG.CONTRACT_ADDRESSES.fallbackHandlerAddress,
			signMessageLibAddress: SAFE_CONFIG.CONTRACT_ADDRESSES.signMessageLibAddress,
			createCallAddress: SAFE_CONFIG.CONTRACT_ADDRESSES.createCallAddress,
			simulateTxAccessorAddress: SAFE_CONFIG.CONTRACT_ADDRESSES.simulateTxAccessorAddress,
		},
	};

	try {
		// Create a hybrid provider that uses Sepolia RPC for reads but wallet provider for signing
		// Safe SDK v6 uses provider for network detection and signing
		const sepoliaRpcUrl = getRpcUrl();
		
		// Create a provider wrapper that:
		// 1. Uses Sepolia RPC for network detection (eth_chainId, etc.)
		// 2. Uses wallet provider for signing operations (eth_sendTransaction, personal_sign, etc.)
		const hybridProvider = await createHybridProvider(sepoliaRpcUrl, provider);
		
		const safeSdk = await Safe.init({
			provider: hybridProvider,
			signer: signerAddress,
			safeAddress,
			contractNetworks: contractNetworks as any, // Safe SDK expects Record<bigint, ...> but TypeScript doesn't allow BigInt as key
			// Sepolia uses SafeL2.sol (not Safe.sol), so isL1SafeSingleton should be false
			isL1SafeSingleton: false,
		});

		return safeSdk;
	} catch (error) {
		console.error("[getSafeSDK] Failed to initialize Safe SDK:", error);
		
		// Re-throw with more context
		if (error instanceof Error) {
			throw new Error(
				`Failed to initialize Safe SDK for address ${safeAddress} on chain ${SAFE_CONFIG.CHAIN_ID}: ${error.message}`
			);
		}
		throw error;
	}
}

/**
 * Create a hybrid provider that uses Sepolia RPC for reads and wallet provider for signing
 * This ensures Safe SDK detects Sepolia network while still allowing wallet signing
 */
async function createHybridProvider(
	rpcUrl: string,
	walletProvider: import("ethers").Eip1193Provider
): Promise<import("ethers").Eip1193Provider> {
	const sepoliaChainId = `0x${SAFE_CONFIG.CHAIN_ID.toString(16)}`;
	const sepoliaChainIdDecimal = SAFE_CONFIG.CHAIN_ID.toString();
	
	// Create RPC provider for Sepolia
	const { ethers } = await import("ethers");
	const rpcProvider = new ethers.JsonRpcProvider(rpcUrl);
	
	// Wrap to create hybrid provider
	const hybridProvider = {
		request: async (args: { method: string; params?: unknown[] }) => {
			const method = args.method;
			
			// Network detection methods - ALWAYS return Sepolia
			if (method === "eth_chainId") {
				return sepoliaChainId;
			}
			if (method === "net_version") {
				return sepoliaChainIdDecimal;
			}
			
			// Read operations - use Sepolia RPC
			// These are critical for Safe SDK to find the Safe wallet on Sepolia
			if (
				method === "eth_getCode" ||
				method === "eth_call" ||
				method === "eth_getBalance" ||
				method === "eth_getTransactionReceipt" ||
				method === "eth_getBlockByNumber" ||
				method === "eth_getBlockByHash" ||
				method === "eth_getTransaction" ||
				method === "eth_getTransactionCount" ||
				method === "eth_estimateGas"
			) {
				// JsonRpcProvider uses send method for RPC calls
				return rpcProvider.send(method, args.params || []);
			}
			
			// Signing operations - use wallet provider
			if (
				method === "eth_sendTransaction" ||
				method === "personal_sign" ||
				method === "eth_sign" ||
				method === "eth_signTypedData" ||
				method === "eth_signTypedData_v4" ||
				method === "wallet_switchEthereumChain" ||
				method === "wallet_addEthereumChain"
			) {
				return walletProvider.request(args);
			}
			
			// Default: try wallet provider first, fallback to RPC
			try {
				return await walletProvider.request(args);
			} catch (error) {
				// If wallet provider fails, try RPC provider
				// Only use RPC for read operations, not for wallet-specific operations
				if (
					method.startsWith("eth_") &&
					!method.includes("send") &&
					!method.includes("sign")
				) {
					return rpcProvider.send(method, args.params || []);
				}
				throw error;
			}
		},
		// Expose other provider properties if they exist (optional chaining for type safety)
		...(("on" in walletProvider && walletProvider.on) ? { on: (walletProvider as any).on.bind(walletProvider) } : {}),
		...(("removeListener" in walletProvider && walletProvider.removeListener) ? { removeListener: (walletProvider as any).removeListener.bind(walletProvider) } : {}),
	} as import("ethers").Eip1193Provider;
	
	return hybridProvider;
}

/**
 * Check if Safe SDK can be initialized (read-only, no signer)
 */
export async function canInitializeSafeSDK(): Promise<boolean> {
	try {
		const safeAddress = getSafeAddress();
		if (!safeAddress) return false;

		await Safe.init({
			provider: getRpcUrl(),
			signer: safeAddress, // placeholder for read-only
			safeAddress,
		});
		return true;
	} catch (error) {
		console.error("[Safe Client] Failed to initialize:", error);
		return false;
	}
}

/** @deprecated Use getSafeSDK(provider, signerAddress) - kept for compatibility */
export async function getEthersSigner(
	_accountAddress: string,
	privateKey?: string
): Promise<never> {
	if (privateKey) {
		const { ethers } = await import("ethers");
		const provider = new ethers.JsonRpcProvider(getRpcUrl());
		return new ethers.Wallet(privateKey, provider) as unknown as Promise<never>;
	}
	throw new Error(
		"Use getBrowserEthersSigner() and getSafeSDK(getBrowserEthereumProvider(), address) for Safe transactions."
	);
}
