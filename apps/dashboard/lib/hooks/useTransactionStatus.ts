import { useState, useEffect } from "react";
import { useActiveAccount, useActiveWalletChain } from "thirdweb/react";
import { waitForReceipt } from "thirdweb";
import { getClient } from "../web3";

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

				// Wait for transaction receipt
				const receipt = await waitForReceipt({
					client,
					chain,
					transactionHash: txHash as `0x${string}`,
				});

				if (receipt.status === "success") {
					setStatus("success");
				} else {
					setStatus("error");
					setError("Transaction failed");
				}
			} catch (err) {
				setStatus("error");
				setError(err instanceof Error ? err.message : "Unknown error");
			}
		};

		checkStatus();
	}, [txHash, account, chain]);

	return { status, error };
}
