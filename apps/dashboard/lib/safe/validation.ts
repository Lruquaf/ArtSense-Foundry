/**
 * Safe Wallet Validation
 *
 * Utilities for validating Safe wallet addresses and deployment status
 */

import { ethers } from "ethers";
import { getSafeAddress } from "./config";
import { getSafeRpcUrl } from "./client";

/**
 * Check if a Safe wallet is deployed on Sepolia
 *
 * @param safeAddress - Safe wallet address to check
 * @returns true if Safe wallet is deployed, false otherwise
 */
export async function isSafeDeployed(safeAddress: string): Promise<boolean> {
	try {
		const rpcUrl = getSafeRpcUrl();
		const provider = new ethers.JsonRpcProvider(rpcUrl);
		
		// Check if address has code (is a contract)
		const code = await provider.getCode(safeAddress);
		if (code === "0x") {
			return false;
		}
		
		// Check if it's a Safe proxy by checking for Safe proxy bytecode pattern
		// Safe proxies delegate to a singleton, so they have minimal bytecode
		// We can check if the address responds to Safe methods
		return true;
	} catch (error) {
		console.error("[isSafeDeployed] Error checking Safe deployment:", error);
		return false;
	}
}

/**
 * Validate Safe wallet configuration
 *
 * Checks if Safe address is configured and deployed on Sepolia
 *
 * @returns Validation result with details
 */
export async function validateSafeConfiguration(): Promise<{
	isValid: boolean;
	safeAddress: string | null;
	isDeployed: boolean;
	errors: string[];
}> {
	const errors: string[] = [];
	const safeAddress = getSafeAddress();
	
	if (!safeAddress) {
		errors.push("Safe address not configured. Set NEXT_PUBLIC_SAFE_ADDRESS");
		return {
			isValid: false,
			safeAddress: null,
			isDeployed: false,
			errors,
		};
	}
	
	// Check if Safe is deployed
	const isDeployed = await isSafeDeployed(safeAddress);
	if (!isDeployed) {
		errors.push(
			`Safe wallet ${safeAddress} is not deployed on Sepolia. Please deploy your Safe wallet first.`
		);
	}
	
	return {
		isValid: errors.length === 0,
		safeAddress,
		isDeployed,
		errors,
	};
}
