/**
 * Safe Wallet Detection
 * 
 * Utilities for detecting and validating Safe wallets
 */

import { SAFE_CONFIG } from "./config";
import { isSafeOwner } from "./owners-cache";

/**
 * Check if an address is a Safe wallet
 * 
 * Note: This is a simple check. For production, you should verify
 * by checking if the address is a Safe proxy contract.
 */
export async function isSafeWallet(address: string): Promise<boolean> {
	if (!address) {
		return false;
	}

	// Check if address matches configured Safe address
	if (SAFE_CONFIG.SAFE_ADDRESS) {
		return (
			address.toLowerCase() === SAFE_CONFIG.SAFE_ADDRESS.toLowerCase()
		);
	}

	// TODO: Implement actual Safe proxy detection
	// This would involve checking if the address is a Safe proxy contract
	// by calling the Safe Factory or checking contract code
	
	return false;
}

/**
 * Get Safe address for a connected address
 * 
 * Returns the Safe address if the connected address is a Safe wallet
 * or if the connected address is a signer of the configured Safe
 */
export async function getSafeAddressForAddress(
	connectedAddress: string,
	chainId?: number
): Promise<string | null> {
	if (!connectedAddress) {
		return null;
	}

	// If connected address is the Safe itself
	if (SAFE_CONFIG.SAFE_ADDRESS) {
		if (
			connectedAddress.toLowerCase() ===
			SAFE_CONFIG.SAFE_ADDRESS.toLowerCase()
		) {
			return SAFE_CONFIG.SAFE_ADDRESS;
		}
	}

	// If connected address is a Safe owner, return the Safe address
	if (SAFE_CONFIG.SAFE_ADDRESS) {
		const isOwner = await isSafeOwner(
			connectedAddress,
			SAFE_CONFIG.SAFE_ADDRESS,
			chainId
		);
		if (isOwner) return SAFE_CONFIG.SAFE_ADDRESS;
	}

	return null;
}
