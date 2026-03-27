"use client";

import { useCallback } from "react";
import { useActiveAccount, useActiveWallet, useActiveWalletChain } from "thirdweb/react";
import { useSendAndConfirmCalls } from "thirdweb/react";
import { getArtSenseV1Address } from "@fragmented-art/contracts";
import { validateParams } from "@/lib/tx-builder/validation";
import type { V1FunctionDefinition } from "@/lib/tx-builder/v1-types";
import { buildV1BatchCallsForEIP5792 } from "@/lib/tx-builder/v1-encoding";
import { getClient } from "@/lib/web3";
import { getV1Network } from "@/lib/config/v1-network";

/** EIP-5792 wallet_sendCalls batch limit (same as V3 batch builder) */
const EIP5792_BATCH_SIZE_LIMIT = 10;

const BATCH_NOT_SUPPORTED_MESSAGE =
	"Your wallet does not support batch transactions (EIP-5792). Please use a wallet that supports wallet_sendCalls, or execute transactions one by one.";

function chunk<T>(arr: T[], size: number): T[][] {
	const chunks: T[][] = [];
	for (let i = 0; i < arr.length; i += size) {
		chunks.push(arr.slice(i, i + size));
	}
	return chunks;
}

/**
 * Batch transaction execution via EIP-5792 (wallet_sendCalls) for ArtSenseV1.
 * V1 is a single fixed-address contract — no contract selection or Safe support.
 */
export function useV1BatchTxBuilder() {
	const account = useActiveAccount();
	const chain = useActiveWalletChain();
	const wallet = useActiveWallet();
	const client = getClient();
	const { mutateAsync: sendAndConfirmCallsMutation, isPending, error } = useSendAndConfirmCalls();

	const sendV1BatchTransaction = useCallback(
		async (
			functionDef: V1FunctionDefinition,
			paramRows: Record<string, unknown>[],
		): Promise<string> => {
			if (!account) throw new Error("Wallet not connected");
			if (!chain) throw new Error("Chain not connected");
			if (!client) throw new Error("Thirdweb client not initialized");

			const v1Address = getArtSenseV1Address(getV1Network());
			if (!v1Address) throw new Error("ArtSenseV1 address is not configured");

			if (!paramRows.length) throw new Error("Add at least one row");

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

			const contractAddressHex = v1Address as `0x${string}`;
			const rowChunks = chunk(paramRows, EIP5792_BATCH_SIZE_LIMIT);
			let lastHash = "";

			for (const chunkRows of rowChunks) {
				const calls = buildV1BatchCallsForEIP5792(
					client,
					chain,
					contractAddressHex,
					functionDef.name,
					chunkRows,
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
		[account, chain, client, wallet, sendAndConfirmCallsMutation],
	);

	return {
		sendV1BatchTransaction,
		isLoading: isPending,
		error: error?.message ?? null,
	};
}
