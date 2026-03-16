import { useCallback } from "react";
import { useActiveAccount, useActiveWalletChain, useActiveWallet } from "thirdweb/react";
import { useSendAndConfirmCalls } from "thirdweb/react";
import { sendTransaction as thirdwebSendTransaction } from "thirdweb";
import {
	buildBatchPreparedTransactions,
	buildBatchCallsForEIP5792,
	buildMultiContractBatchCallsForEIP5792,
	buildMultiContractBatchTransactions,
} from "../tx-builder/encoding";

/** EIP-5792 wallet_sendCalls batch limit (thirdweb/wallet kısıtı, hata 5740) */
const EIP5792_BATCH_SIZE_LIMIT = 10;

function chunk<T>(arr: T[], size: number): T[][] {
	const chunks: T[][] = [];
	for (let i = 0; i < arr.length; i += size) {
		chunks.push(arr.slice(i, i + size));
	}
	return chunks;
}
import { validateParams } from "../tx-builder/validation";
import type { FunctionDefinition } from "../tx-builder/types";
import { getClient } from "../web3";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";
import { useArtSenseContractList } from "./useArtSenseContractList";

/**
 * Batch transaction execution with EIP-5792 first, then fallback.
 * Supports two batch modes:
 * - multi-row: multiple param rows to same contract (purchaseForWeb2User, etc.)
 * - multi-contract: same params to all known contracts (grantRole, revokeRole, renounceRole)
 */
export function useBatchTxBuilder() {
	const account = useActiveAccount();
	const chain = useActiveWalletChain();
	const wallet = useActiveWallet();
	const client = getClient();
	const { selectedContract } = useSelectedContract();
	const { list: contractList } = useArtSenseContractList();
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

			const isMultiContract = functionDef.batchModeType === "multi-contract";

			if (isMultiContract) {
				// Multi-contract: all known contracts, single param row
				const contractAddresses = contractList.map((c) => c.artsense as `0x${string}`);
				if (!contractAddresses.length) {
					throw new Error("Bilinen kontrat bulunamadı");
				}
				if (!paramRows.length) {
					throw new Error("Parametreler eksik");
				}
				const paramValues = paramRows[0];

				const validation = validateParams(functionDef.params, paramValues);
				if (!validation.valid) {
					const firstError = Object.values(validation.errors)[0];
					throw new Error(firstError || "Geçersiz parametreler");
				}

				try {
					// EIP-5792: batch limit 10 (hata 5740) - chunk'lara böl
					const chunks = chunk(contractAddresses, EIP5792_BATCH_SIZE_LIMIT);
					let lastHash = "";
					for (const chunkAddrs of chunks) {
						const calls = buildMultiContractBatchCallsForEIP5792(
							client,
							chain,
							chunkAddrs,
							functionDef.name,
							paramValues
						);
						const result = await sendAndConfirmCallsMutation({
							calls: calls as Parameters<typeof sendAndConfirmCallsMutation>[0]["calls"],
							...(wallet ? { wallet } : {}),
						});
						const firstReceipt = result?.receipts?.[0];
						if (firstReceipt?.transactionHash) {
							lastHash = firstReceipt.transactionHash;
						} else {
							lastHash = (result as { id?: string })?.id ?? "batch-submitted";
						}
					}
					return lastHash;
				} catch {
					// Sequential fallback: EIP-5792 başarısız (limit, desteklenmeyen cüzdan vb.)
					const transactions = buildMultiContractBatchTransactions(
						client,
						chain,
						contractAddresses,
						functionDef.name,
						paramValues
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
			}

			// Multi-row: single contract, multiple param rows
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

			try {
				// EIP-5792: batch limit 10 (hata 5740) — multi-row'u da 10'lu chunk'lara böl
				const rowChunks = chunk(paramRows, EIP5792_BATCH_SIZE_LIMIT);
				let lastHash = "";
				for (const chunkRows of rowChunks) {
					const calls = buildBatchCallsForEIP5792(
						client,
						chain,
						contractAddressHex,
						functionDef.name,
						chunkRows
					);
					const result = await sendAndConfirmCallsMutation({
						calls: calls as Parameters<typeof sendAndConfirmCallsMutation>[0]["calls"],
						...(wallet ? { wallet } : {}),
					});
					const firstReceipt = result?.receipts?.[0];
					if (firstReceipt?.transactionHash) {
						lastHash = firstReceipt.transactionHash;
					} else {
						lastHash = (result as { id?: string })?.id ?? "batch-submitted";
					}
				}
				return lastHash;
			} catch {
				// Sequential fallback: chunk'lara bölmeden tek tek gönder (mevcut davranış)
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
			contractList,
			sendAndConfirmCallsMutation,
		]
	);

	return {
		sendBatchTransaction,
		isLoading: isPending,
		error: error?.message ?? null,
	};
}
