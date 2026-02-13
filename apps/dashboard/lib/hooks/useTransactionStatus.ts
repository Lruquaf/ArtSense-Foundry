import { useState, useEffect } from "react";
import { useActiveAccount, useActiveWalletChain } from "thirdweb/react";
import { waitForReceipt } from "thirdweb";
import { getClient } from "../web3";

/**
 * Extract revert reason from transaction receipt
 */
function extractRevertReason(receipt: any): string | null {
	if (!receipt) return null;
	
	// Check for revert reason in various formats
	if (receipt.revertReason) {
		return receipt.revertReason;
	}
	
	// Check for error in receipt
	if (receipt.error) {
		if (typeof receipt.error === "string") {
			return receipt.error;
		}
		if (receipt.error.message) {
			return receipt.error.message;
		}
		if (receipt.error.reason) {
			return receipt.error.reason;
		}
	}
	
	return null;
}

export function useTransactionStatus(txHash: string | null) {
	const account = useActiveAccount();
	const chain = useActiveWalletChain();
	const [status, setStatus] = useState<"pending" | "success" | "error">("pending");
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (!txHash || !account || !chain) return;

		const checkStatus = async () => {
			try {
				const client = getClient();

				// Wait for transaction receipt with timeout
				// Use Promise.race to add a timeout mechanism
				const receiptPromise = waitForReceipt({
					client,
					chain,
					transactionHash: txHash as `0x${string}`,
				});

				// Add timeout (5 minutes)
				const timeoutPromise = new Promise((_, reject) => {
					setTimeout(() => reject(new Error("Transaction receipt timeout")), 5 * 60 * 1000);
				});

				const receipt = await Promise.race([receiptPromise, timeoutPromise]) as any;

				if (receipt.status === "success") {
					setStatus("success");
				} else {
					setStatus("error");
					// Try to extract revert reason from receipt if available
					const revertReason = extractRevertReason(receipt);
					setError(revertReason || "Transaction failed");
				}
			} catch (err) {
				setStatus("error");
				// Handle viem ABI decode errors gracefully
				const errorMessage = err instanceof Error ? err.message : "Unknown error";
				
				// If it's an ABI decode error, provide a more user-friendly message
				// This happens when the contract reverts with an error that's not in the ABI
				if (
					errorMessage.includes("Encoded error signature") ||
					errorMessage.includes("not found on ABI") ||
					errorMessage.includes("decodeErrorResult")
				) {
					setError(
						"Transaction reverted. The contract returned an error that couldn't be decoded. " +
						"This usually means the transaction failed due to a contract requirement (e.g., access control, validation). " +
						"Check the transaction on Etherscan for more details."
					);
				} else if (errorMessage.includes("timeout")) {
					setError("Transaction receipt timeout. The transaction may still be pending. Check Etherscan for status.");
				} else {
					setError(errorMessage);
				}
			}
		};

		checkStatus();
	}, [txHash, account, chain]);

	return { status, error };
}
