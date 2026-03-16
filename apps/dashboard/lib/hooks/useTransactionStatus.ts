import { useState, useEffect } from "react";
import { useActiveAccount, useActiveWalletChain } from "thirdweb/react";
import { waitForReceipt } from "thirdweb";
import { getClient } from "../web3";
import { formatContractError } from "../tx-builder/decode-revert";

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
				setError(formatContractError(err));
			}
		};

		checkStatus();
	}, [txHash, account, chain]);

	return { status, error };
}
