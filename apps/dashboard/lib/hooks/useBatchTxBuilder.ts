import { useCallback } from "react";
import { useActiveAccount, useActiveWalletChain, useActiveWallet } from "thirdweb/react";
import { useSendAndConfirmCalls } from "thirdweb/react";
import {
	buildBatchCallsForEIP5792,
	buildMultiContractBatchCallsForEIP5792,
} from "../tx-builder/encoding";

/** EIP-5792 wallet_sendCalls batch limit (thirdweb/wallet kısıtı, hata 5740) */
const EIP5792_BATCH_SIZE_LIMIT = 10;

/** C-5/C-6: Sequential fallback kaldırıldı — EIP-5792 desteklemeyen cüzdanlara gösterilecek hata mesajı */
const BATCH_NOT_SUPPORTED_MESSAGE =
	"Your wallet does not support batch transactions (EIP-5792). Please use a wallet that supports wallet_sendCalls, or execute transactions one by one.";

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
 * Batch transaction execution via EIP-5792 (wallet_sendCalls) only.
 * Sequential fallback kaldırıldı (C-5, C-6) — desteklemeyen cüzdanlara hata mesajı gösterilir.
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
					throw new Error("No known contracts found");
				}
				if (!paramRows.length) {
					throw new Error("Parameters are missing");
				}
				const paramValues = paramRows[0];

				const validation = validateParams(functionDef.params, paramValues);
				if (!validation.valid) {
					const firstError = Object.values(validation.errors)[0];
					throw new Error(firstError || "Invalid parameters");
				}

				// EIP-5792 only — sequential fallback kaldırıldı (C-5, C-6)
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
					try {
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
					} catch (err) {
						throw new Error(BATCH_NOT_SUPPORTED_MESSAGE, { cause: err });
					}
				}
				return lastHash;
			}

			// Multi-row: single contract, multiple param rows
			const contractAddress = selectedContract?.address;
			if (!contractAddress) {
				throw new Error("Please select a contract from the navbar");
			}

			if (!paramRows.length) {
				throw new Error("Add at least one row");
			}

			for (let i = 0; i < paramRows.length; i++) {
				const row = paramRows[i];
				if (functionDef.params?.length) {
					const validation = validateParams(functionDef.params, row);
					if (!validation.valid) {
						const firstError = Object.values(validation.errors)[0];
						throw new Error(`Row ${i + 1}: ${firstError || "Invalid parameters"}`);
					}
				}
			}

			const contractAddressHex = contractAddress as `0x${string}`;

			// EIP-5792 only — sequential fallback kaldırıldı (C-5, C-6)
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
				try {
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
				} catch (err) {
					throw new Error(BATCH_NOT_SUPPORTED_MESSAGE, { cause: err });
				}
			}
			return lastHash;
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
