/**
 * Mode Detection Logic
 * 
 * Automatically detects transaction mode (EOA or Safe) based on:
 * - Function requirements (requiresSafe flag)
 * - Connected wallet type (EOA or Safe)
 * - Safe configuration
 */

import type { OwnerFunction, TransactionMode } from "./types";
import { FUNCTION_DEFINITIONS } from "./functions";
import { getSafeAddress, isSafeConfigured } from "../safe/config";
import { isSafeOwner } from "../safe/owners-cache";
import { isSafeWallet } from "../safe/detection";

export interface ModeDetectionResult {
	mode: TransactionMode;
	requiresSafe: boolean;
	canExecute: boolean;
	error?: string;
}

/** Async mod tespiti için bağlam: useSafeWallet ile çözülen Safe + aktif zincir */
export interface DetectTransactionModeContext {
	/** Env yoksa veya ek olarak cüzdandan çözülen Safe adresi */
	resolvedSafeAddress?: string | null;
	/** Bağlı cüzdanın chainId'si — TX Service path (sep/eth) için zorunlu düzeyde önemli */
	chainId?: number;
}

/**
 * Detect transaction mode for a function based on connected wallet
 * 
 * @param functionName - The owner function name
 * @param connectedAddress - Currently connected wallet address
 * @param context - Opsiyonel: çözülmüş Safe adresi ve zincir (env ile aynı kaynakta birleştirilir)
 * @returns Mode detection result with mode, requirements, and execution capability
 */
export async function detectTransactionMode(
	functionName: OwnerFunction,
	connectedAddress: string | null | undefined,
	context?: DetectTransactionModeContext
): Promise<ModeDetectionResult> {
	const functionDef = FUNCTION_DEFINITIONS[functionName];
	const requiresSafe = functionDef.requiresSafe ?? false;

	// If no wallet connected
	if (!connectedAddress) {
		return {
			mode: "eoa",
			requiresSafe,
			canExecute: false,
			error: "Wallet not connected",
		};
	}

	const configuredSafeAddress =
		getSafeAddress() ?? context?.resolvedSafeAddress ?? undefined;

	// Dynamic: Safe TX Service owner listesinden kontrol (zincir = bağlı cüzdan)
	const isSigner = configuredSafeAddress
		? await isSafeOwner(
				connectedAddress,
				configuredSafeAddress,
				context?.chainId
			)
		: false;

	// Check if connected address is a Safe wallet itself
	let isConnectedSafe = false;
	let safeAddress: string | null = null;

	try {
		isConnectedSafe = await isSafeWallet(connectedAddress);
		if (isConnectedSafe) {
			safeAddress = connectedAddress;
		} else if (configuredSafeAddress) {
			// Check if connected address matches configured Safe address
			if (connectedAddress.toLowerCase() === configuredSafeAddress.toLowerCase()) {
				isConnectedSafe = true;
				safeAddress = configuredSafeAddress;
			}
		}
	} catch (error) {
		console.warn("[detectTransactionMode] Error checking Safe wallet:", error);
	}

	// If function requires Safe
	if (requiresSafe) {
		// Safe signer can execute Safe-required functions via Safe wallet
		if (isSigner && configuredSafeAddress) {
			return {
				mode: "safe",
				requiresSafe: true,
				canExecute: true,
			};
		}
		// Safe wallet itself can execute
		if (isConnectedSafe) {
			return {
				mode: "safe",
				requiresSafe: true,
				canExecute: true,
			};
		}
		// Not a Safe signer and not Safe wallet - cannot execute
		return {
			mode: "safe",
			requiresSafe: true,
			canExecute: false,
			error: `${functionName} requires Safe multisig. You must be a Safe signer to execute this function.`,
		};
	}

	// Function allows both EOA and Safe
	// If Safe signer: use EOA mode (execute directly from signer wallet)
	// If Safe wallet: use Safe mode
	// Otherwise: use EOA mode
	if (isConnectedSafe) {
		return {
			mode: "safe",
			requiresSafe: false,
			canExecute: true,
		};
	}

	// Default: EOA mode (works for both Safe signers and regular wallets)
	return {
		mode: "eoa",
		requiresSafe: false,
		canExecute: true,
	};
}

/**
 * Get transaction mode synchronously (without async Safe detection)
 * Useful for UI rendering before async checks complete
 */
export function getTransactionModeSync(
	functionName: OwnerFunction,
	connectedAddress: string | null | undefined,
	isSafeConnected: boolean,
	isSafeSignerConnected?: boolean
): TransactionMode {
	const functionDef = FUNCTION_DEFINITIONS[functionName];
	const requiresSafe = functionDef.requiresSafe ?? false;

	if (!connectedAddress) {
		return "eoa";
	}

	// If function requires Safe, use Safe mode (if Safe signer or Safe wallet)
	if (requiresSafe) {
		if (isSafeSignerConnected || isSafeConnected) {
			return "safe";
		}
		// Will be disabled, but return safe mode for UI consistency
		return "safe";
	}

	// Function allows both EOA and Safe
	// If Safe wallet is connected, use Safe mode
	// If Safe signer is connected, use EOA mode (execute directly from signer)
	// Otherwise, use EOA mode
	if (isSafeConnected) {
		return "safe";
	}

	// Default to EOA mode (works for Safe signers and regular wallets)
	return "eoa";
}
