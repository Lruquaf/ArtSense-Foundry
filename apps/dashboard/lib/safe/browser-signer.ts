/**
 * Browser Ethers Signer
 *
 * Gets ethers.Signer from the connected browser wallet (e.g. MetaMask).
 * Used for Safe transaction signing when user connects via injected provider.
 * 
 * Now supports Thirdweb wallet integration - uses Thirdweb's wallet provider
 * when available, falls back to window.ethereum for direct MetaMask connections.
 */

import { ethers } from "ethers";
import type { Wallet } from "thirdweb/wallets";

declare global {
	interface Window {
		ethereum?: ethers.Eip1193Provider;
	}
}

/**
 * Get EIP-1193 provider from Thirdweb wallet or fallback to window.ethereum
 * Safe Protocol Kit v6 uses this for signing.
 * 
 * @param wallet - Optional Thirdweb wallet instance. If provided, uses its provider.
 * @returns EIP-1193 compatible provider
 */
export function getBrowserEthereumProvider(
	wallet?: Wallet
): ethers.Eip1193Provider {
	if (typeof window === "undefined") {
		throw new Error("getBrowserEthereumProvider can only be used in browser");
	}

	// If Thirdweb wallet is provided, try to get its provider
	if (wallet) {
		// Thirdweb wallets expose their provider through the wallet instance
		// Check if wallet has a getChainId method or provider access
		const walletAny = wallet as any;
		
		// Try to get provider from Thirdweb wallet
		// Thirdweb v5 wallets may expose provider differently
		if (walletAny.provider) {
			return walletAny.provider as ethers.Eip1193Provider;
		}
		
		// Some Thirdweb wallets expose provider through getAccount or similar
		if (walletAny.getAccount) {
			const account = walletAny.getAccount();
			if (account?.provider) {
				return account.provider as ethers.Eip1193Provider;
			}
		}
	}

	// Fallback to window.ethereum (for direct MetaMask connections)
	const ethereum = window.ethereum;
	if (!ethereum) {
		throw new Error(
			"No wallet provider found. Please connect a wallet through Thirdweb or install MetaMask."
		);
	}
	return ethereum;
}

/**
 * Get ethers signer from the currently connected browser wallet.
 * Requires MetaMask or compatible EIP-1193 provider.
 *
 * @throws Error if not in browser or no provider
 */
export async function getBrowserEthersSigner(): Promise<ethers.Signer> {
	const ethereum = getBrowserEthereumProvider();
	const provider = new ethers.BrowserProvider(ethereum);
	const signer = await provider.getSigner();
	return signer;
}

/**
 * Get chain ID from Thirdweb wallet or use provided chainId
 * 
 * @param wallet - Optional Thirdweb wallet instance
 * @param chainId - Optional chain ID to use directly
 * @returns Chain ID or undefined if not available
 */
export async function getChainIdFromWallet(
	wallet?: Wallet,
	chainId?: number
): Promise<number | undefined> {
	// If chainId is provided, use it directly
	if (chainId !== undefined) {
		return chainId;
	}

	// Try to get chain ID from wallet
	if (wallet) {
		try {
			const walletAny = wallet as any;
			// Try multiple ways to get chain ID from Thirdweb wallet
			if (walletAny.getChainId) {
				return await walletAny.getChainId();
			} else if (walletAny.chain) {
				return walletAny.chain.id;
			} else if (walletAny.getAccount) {
				const account = walletAny.getAccount();
				if (account?.chain) {
					return account.chain.id;
				}
			}
		} catch (error) {
			console.warn("[getChainIdFromWallet] Failed to get chain ID from wallet:", error);
		}
	}

	return undefined;
}
