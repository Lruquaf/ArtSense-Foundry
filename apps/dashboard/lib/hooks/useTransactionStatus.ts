import { useState, useEffect } from "react";
import { useActiveAccount, useActiveWalletChain } from "thirdweb/react";
import { waitForReceipt } from "thirdweb";
import { getRpcClient, eth_getBlockByNumber } from "thirdweb/rpc";
import { getClient } from "../web3";
import { formatContractError } from "../tx-builder/decode-revert";

export interface TransactionReceiptInfo {
	blockNumber: bigint;
	blockTimestamp: bigint;
}

/**
 * Extract revert reason from transaction receipt
 */
function extractRevertReason(receipt: { revertReason?: string; error?: unknown }): string | null {
	if (!receipt) return null;

	if (receipt.revertReason) {
		return receipt.revertReason;
	}

	if (receipt.error) {
		const err = receipt.error;
		if (typeof err === "string") return err;
		if (err && typeof err === "object" && "message" in err) return String((err as { message: string }).message);
		if (err && typeof err === "object" && "reason" in err) return String((err as { reason: string }).reason);
	}

	return null;
}

export function useTransactionStatus(txHash: string | null) {
	const account = useActiveAccount();
	const chain = useActiveWalletChain();
	const [status, setStatus] = useState<"pending" | "success" | "error">("pending");
	const [error, setError] = useState<string | null>(null);
	const [receipt, setReceipt] = useState<TransactionReceiptInfo | null>(null);

	useEffect(() => {
		if (!txHash || !account || !chain) return;

		setReceipt(null);

		const checkStatus = async () => {
			try {
				const client = getClient();

				const receiptPromise = waitForReceipt({
					client,
					chain,
					transactionHash: txHash as `0x${string}`,
				});

				const timeoutPromise = new Promise<never>((_, reject) => {
					setTimeout(() => reject(new Error("Transaction receipt timeout")), 5 * 60 * 1000);
				});

				const txReceipt = (await Promise.race([receiptPromise, timeoutPromise])) as {
					status?: string;
					blockNumber?: bigint;
					revertReason?: string;
					error?: unknown;
				};

				if (txReceipt.status === "success") {
					setStatus("success");
				} else {
					setStatus("error");
					const revertReason = extractRevertReason(txReceipt);
					setError(revertReason || "Transaction failed");
				}

				// I-3: Fetch block for blockNumber and blockTimestamp
				const blockNum = txReceipt.blockNumber;
				if (blockNum != null) {
					try {
						const rpcRequest = getRpcClient({ client, chain });
						const block = await eth_getBlockByNumber(rpcRequest, {
							blockNumber: blockNum,
							includeTransactions: false,
						});
						const blockTimestamp = block?.timestamp ?? BigInt(0);
						setReceipt({ blockNumber: blockNum, blockTimestamp });
					} catch (blockErr) {
						console.warn("[useTransactionStatus] Failed to fetch block, using blockNumber only", blockErr);
						setReceipt({ blockNumber: blockNum, blockTimestamp: BigInt(0) });
					}
				}
			} catch (err) {
				setStatus("error");
				setError(formatContractError(err));
			}
		};

		checkStatus();
	}, [txHash, account, chain]);

	return { status, error, receipt };
}
