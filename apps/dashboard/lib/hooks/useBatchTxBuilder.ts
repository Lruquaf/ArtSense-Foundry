import { useCallback } from "react";
import { useActiveAccount, useActiveWalletChain, useActiveWallet } from "thirdweb/react";
import { useSendAndConfirmCalls } from "thirdweb/react";
import { sendTransaction as thirdwebSendTransaction } from "thirdweb";
import {
	buildBatchPreparedTransactions,
	buildBatchCallsForEIP5792,
} from "../tx-builder/encoding";
import { validateParams } from "../tx-builder/validation";
import type { FunctionDefinition } from "../tx-builder/types";
import { getClient } from "../web3";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";

/**
 * Batch transaction execution with EIP-5792 first, then fallback.
 * 1. Tries useSendAndConfirmCalls (EIP-5792 wallet_sendCalls) – works with MetaMask/smart accounts that support it.
 * 2. On failure (e.g. "sendBatchTransaction" / not supported), falls back to sequential sendTransaction (same address).
 */
export function useBatchTxBuilder() {
	const account = useActiveAccount();
	const chain = useActiveWalletChain();
	const wallet = useActiveWallet();
	const client = getClient();
	const { selectedContract } = useSelectedContract();
	const { mutateAsync: sendAndConfirmCallsMutation, isPending, error } = useSendAndConfirmCalls();

	const sendBatchTransaction = useCallback(
		async (
			functionDef: FunctionDefinition,
			paramRows: Record<string, any>[]
		): Promise<string> => {
			if (!account) {
				throw new Error("Wallet not connected");
			}
			if (!chain) {
				throw new Error("Chain not connected");
			}
			if (!client) {
				throw new Error("Thirdweb client not initialized");
			}
			if (!functionDef?.name) {
				throw new Error("Invalid function definition");
			}

			const contractAddress = selectedContract?.address;
			if (!contractAddress) {
				throw new Error("Lütfen navbar'dan kontrat seçin");
			}

			if (!paramRows.length) {
				throw new Error("En az bir satır ekleyin");
			}

			for (let i = 0; i < paramRows.length; i++) {
				const row = paramRows[i];
				if (functionDef.params?.length) {
					const validation = validateParams(functionDef.params, row);
					if (!validation.valid) {
						const firstError = Object.values(validation.errors)[0];
						throw new Error(`Satır ${i + 1}: ${firstError || "Geçersiz parametreler"}`);
					}
				}
			}

			const contractAddressHex = contractAddress as `0x${string}`;

			// 1) EIP-5792: useSendAndConfirmCalls (wallet_sendCalls) – batch veya destek yoksa sıralı
			try {
				const calls = buildBatchCallsForEIP5792(
					client,
					chain,
					contractAddressHex,
					functionDef.name,
					paramRows
				);

				// PreparedTransaction from prepareContractCall is compatible at runtime with EIP-5792 calls
				const result = await sendAndConfirmCallsMutation({
					calls: calls as Parameters<typeof sendAndConfirmCallsMutation>[0]["calls"],
					...(wallet ? { wallet } : {}),
				});

				const firstReceipt = result?.receipts?.[0];
				if (firstReceipt?.transactionHash) {
					return firstReceipt.transactionHash;
				}
				return (result as { id?: string })?.id ?? "batch-submitted";
			} catch (eip5792Err) {
				const msg = eip5792Err instanceof Error ? eip5792Err.message : String(eip5792Err);
				// 2) Fallback: sıralı tx (aynı adres)
				const transactions = buildBatchPreparedTransactions(
					client,
					chain,
					contractAddressHex,
					functionDef.name,
					paramRows
				);
				let lastHash = "";
				for (const tx of transactions) {
					const result = await thirdwebSendTransaction({
						account,
						transaction: tx,
					});
					lastHash = result.transactionHash;
				}
				return lastHash;
			}
		},
		[
			account,
			chain,
			client,
			wallet,
			selectedContract?.address,
			sendAndConfirmCallsMutation,
		]
	);

	return {
		sendBatchTransaction,
		isLoading: isPending,
		error: error?.message ?? null,
	};
}
