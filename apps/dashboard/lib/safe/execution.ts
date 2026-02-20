/**
 * Safe Transaction Execution
 *
 * Executes Safe multisig transactions on-chain after threshold is reached.
 */

import { ethers } from "ethers";
import { getSafeAddress } from "./config";
import { getSafeSDK } from "./client";
import { getSafeService } from "./service";
import { getBrowserEthereumProvider, getChainIdFromWallet } from "./browser-signer";
import { SAFE_CONFIG } from "./config";
import type { Wallet } from "thirdweb/wallets";

/**
 * Execute a Safe transaction
 *
 * 1. Fetches transaction from Safe Transaction Service
 * 2. Validates threshold is met
 * 3. Creates Safe transaction object
 * 4. Executes transaction on-chain
 *
 * @param signerAddress - Address of the executor (must be a Safe owner)
 * @param safeTxHash - Safe transaction hash to execute
 * @param wallet - Optional Thirdweb wallet instance. If provided, uses its provider and chain.
 * @param chainId - Optional chain ID. If provided, uses this instead of detecting from wallet.
 * @returns On-chain transaction hash
 * @throws Error if transaction not found, threshold not met, or execution fails
 */
export async function executeSafeTransaction(
	signerAddress: string,
	safeTxHash: string,
	wallet?: Wallet,
	chainId?: number
): Promise<string> {
	const safeAddress = getSafeAddress();
	if (!safeAddress) {
		throw new Error("Safe address not configured. Set NEXT_PUBLIC_SAFE_ADDRESS");
	}

	// Validate signer
	const isValidSigner = SAFE_CONFIG.SIGNERS.some(
		(signer) => signer.toLowerCase() === signerAddress.toLowerCase()
	);
	if (!isValidSigner) {
		throw new Error(
			`Address ${signerAddress} is not a valid Safe signer. Must be one of: ${SAFE_CONFIG.SIGNERS.join(", ")}`
		);
	}

	// Get chain ID from wallet or use provided chainId
	const actualChainId = await getChainIdFromWallet(wallet, chainId);

	const provider = getBrowserEthereumProvider(wallet);
	const safeSdk = await getSafeSDK(provider, signerAddress, actualChainId);
	const safeService = getSafeService();

	// Fetch transaction from Safe Transaction Service
	const tx = await safeService.getTransaction(safeTxHash);

	if (!tx) {
		throw new Error(`Transaction not found: ${safeTxHash}`);
	}

	// Check if already executed
	if (tx.isExecuted) {
		throw new Error("Transaction already executed");
	}

	// Validate threshold
	const confirmations = tx.confirmations ?? [];
	if (confirmations.length < SAFE_CONFIG.THRESHOLD) {
		throw new Error(
			`Not enough signatures. Need ${SAFE_CONFIG.THRESHOLD}, have ${confirmations.length}`
		);
	}

	// According to Safe SDK v6 documentation, we can pass the transaction object
	// directly from Safe Transaction Service to executeTransaction
	// However, we need to ensure it's in the correct format
	
	// Try to execute directly first (as per documentation example)
	// If that doesn't work, we'll create a new transaction and add signatures
	try {
		// Safe SDK v6 should accept Safe Transaction Service transaction object directly
		const txResponse = await safeSdk.executeTransaction(tx as any);
		return txResponse.hash;
	} catch (error) {
		// Parse revert reason from error if available
		const revertReason = parseRevertReason(error);
		if (revertReason) {
			throw new Error(`Transaction execution failed: ${revertReason}`);
		}
		
		// If direct execution fails, create transaction manually and add signatures
		console.log("[executeSafeTransaction] Direct execution failed, creating transaction manually:", error);
		
		// Create Safe transaction object from transaction data
		// SafeMultisigTransactionResponse may not have transactions array, use single transaction
		const transactions = (tx as any).transactions ?? [
			{
				to: tx.to ?? "",
				value: tx.value ?? "0",
				data: tx.data ?? "0x",
				operation: tx.operation ?? 0,
			},
		];

		const safeTransaction = await safeSdk.createTransaction({
			transactions,
			options: {
				safeTxGas: typeof tx.safeTxGas === "string" ? tx.safeTxGas : String(tx.safeTxGas ?? 0),
				baseGas: typeof tx.baseGas === "string" ? tx.baseGas : String(tx.baseGas ?? 0),
				gasPrice: typeof tx.gasPrice === "string" ? tx.gasPrice : String(tx.gasPrice ?? 0),
				gasToken: tx.gasToken ?? "0x0000000000000000000000000000000000000000",
				refundReceiver: tx.refundReceiver ?? "0x0000000000000000000000000000000000000000",
				nonce: typeof tx.nonce === "string" ? parseInt(tx.nonce, 10) : (tx.nonce ?? 0),
			},
		});

		// Verify transaction hash matches the one from Safe Transaction Service
		const calculatedTxHash = await safeSdk.getTransactionHash(safeTransaction);
		console.log("[executeSafeTransaction] Hash verification:", {
			expected: safeTxHash,
			calculated: calculatedTxHash,
			match: calculatedTxHash === safeTxHash,
		});

		if (calculatedTxHash !== safeTxHash) {
			throw new Error(
				`Transaction hash mismatch. Expected ${safeTxHash}, got ${calculatedTxHash}. This usually means transaction parameters don't match.`
			);
		}

		// Add signatures from Safe Transaction Service confirmations
		if (confirmations.length > 0) {
			const { EthSafeSignature } = await import("@safe-global/protocol-kit");
			
			console.log("[executeSafeTransaction] Adding signatures:", {
				count: confirmations.length,
				confirmations: confirmations.map((c) => ({
					owner: c.owner,
					signatureLength: c.signature?.length || 0,
					signaturePreview: c.signature?.substring(0, 20) + "...",
				})),
			});
			
			// Sort confirmations by owner address (Safe contract requirement)
			const sortedConfirmations = [...confirmations].sort((a, b) => {
				const addrA = a.owner.toLowerCase();
				const addrB = b.owner.toLowerCase();
				return addrA < addrB ? -1 : addrA > addrB ? 1 : 0;
			});
			
			for (const confirmation of sortedConfirmations) {
				if (confirmation.signature) {
					const safeSignature = new EthSafeSignature(
						confirmation.owner,
						confirmation.signature
					);
					safeTransaction.addSignature(safeSignature);
					console.log("[executeSafeTransaction] Added signature for:", confirmation.owner);
				}
			}
			
			console.log("[executeSafeTransaction] Total signatures added:", safeTransaction.signatures.size);
		}

		// Execute transaction on-chain with all signatures
		try {
			const txResponse = await safeSdk.executeTransaction(safeTransaction);
			return txResponse.hash;
		} catch (execError: any) {
			// Check if user rejected the transaction in MetaMask
			// MetaMask errors can come in various formats
			const errorMessage = execError?.message || execError?.reason || String(execError);
			const errorCode = execError?.code || execError?.error?.code;
			const errorData = execError?.data || execError?.error?.data;
			
			// Check for user rejection indicators
			const isUserRejection = 
				errorCode === 4001 ||
				errorCode === "4001" ||
				errorMessage?.toLowerCase().includes("user rejected") ||
				errorMessage?.toLowerCase().includes("user denied") ||
				errorMessage?.toLowerCase().includes("rejected") ||
				errorMessage?.toLowerCase().includes("denied") ||
				errorMessage?.toLowerCase().includes("user cancelled") ||
				errorMessage?.toLowerCase().includes("user canceled") ||
				errorData?.message?.toLowerCase().includes("rejected") ||
				errorData?.message?.toLowerCase().includes("denied");
			
			if (isUserRejection) {
				throw new Error("Transaction rejected by user in MetaMask");
			}
			
			// Log full error for debugging
			console.error("[executeSafeTransaction] Execution error:", {
				error: execError,
				message: errorMessage,
				code: errorCode,
				data: errorData,
			});
			
			// Parse revert reason from execution error
			const revertReason = parseRevertReason(execError);
			if (revertReason) {
				throw new Error(`Transaction execution failed: ${revertReason}`);
			}
			// Re-throw original error if we can't parse revert reason
			throw execError;
		}
	}
}

/**
 * Parse revert reason from various error formats
 */
function parseRevertReason(error: unknown): string | null {
	if (!error) return null;

	// Check for ContractFunctionExecutionError (viem)
	if (
		error &&
		typeof error === "object" &&
		"reason" in error &&
		typeof (error as any).reason === "string"
	) {
		const reason = (error as any).reason;
		// Check for Safe error codes
		if (reason.includes("GS013")) {
			return "Invalid owner provided. Signature verification failed.";
		}
		if (reason.includes("GS026")) {
			return "Invalid signature provided.";
		}
		if (reason.includes("GS020")) {
			return "Not enough valid signatures to execute transaction.";
		}
		if (reason.includes("GS021")) {
			return "Signatures data too short.";
		}
		if (reason.includes("GS025")) {
			return "Invalid owner provided in signatures.";
		}
		return reason;
	}

	// Check for revert data in error
	if (
		error &&
		typeof error === "object" &&
		"data" in error &&
		typeof (error as any).data === "string"
	) {
		const data = (error as any).data;
		// Try to decode revert reason from data
		if (data.startsWith("0x08c379a0")) {
			// Error(string) selector
			try {
				const { ethers } = require("ethers");
				const decoded = ethers.AbiCoder.defaultAbiCoder().decode(
					["string"],
					"0x" + data.slice(10)
				);
				return decoded[0];
			} catch {
				// Ignore decode errors
			}
		}
	}

	// Check for message in error
	if (error instanceof Error) {
		const message = error.message;
		// Check for Safe error codes in message
		if (message.includes("GS013")) {
			return "Invalid owner provided. Signature verification failed.";
		}
		if (message.includes("GS026")) {
			return "Invalid signature provided.";
		}
		if (message.includes("GS020")) {
			return "Not enough valid signatures to execute transaction.";
		}
		if (message.includes("GS021")) {
			return "Signatures data too short.";
		}
		if (message.includes("GS025")) {
			return "Invalid owner provided in signatures.";
		}
		if (message.includes("execution reverted")) {
			// Extract revert reason if available
			const match = message.match(/execution reverted[:\s]+"?([^"]+)"?/i);
			if (match && match[1]) {
				return match[1];
			}
		}
	}

	return null;
}
