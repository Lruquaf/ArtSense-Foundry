"use client";

import { useState, useCallback } from "react";
import { useActiveAccount, useActiveWalletChain } from "thirdweb/react";
import { sendTransaction as thirdwebSendTransaction, prepareTransaction } from "thirdweb";
import { getArtSenseV1Address } from "@fragmented-art/contracts";
import { validateParams } from "@/lib/tx-builder/validation";
import type { V1FunctionDefinition } from "@/lib/tx-builder/v1-types";
import { encodeV1Transaction, prepareV1TransactionParams } from "@/lib/tx-builder/v1-encoding";
import { getClient } from "@/lib/web3";
import { formatContractError } from "@/lib/tx-builder/decode-revert";
import { getV1Network } from "@/lib/config/v1-network";

/**
 * EOA transaction builder for ArtSenseV1 functions.
 * Mirror of useTxBuilder but uses the V1 ABI and fixed V1 contract address.
 */
export function useV1TxBuilder() {
	const account = useActiveAccount();
	const chain = useActiveWalletChain();
	const client = getClient();
	const [isLoading, setIsLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const sendV1Transaction = useCallback(
		async (
			functionDef: V1FunctionDefinition,
			paramValues: Record<string, unknown>
		): Promise<string> => {
			if (!account) throw new Error("Wallet not connected");
			if (!chain) throw new Error("Chain not connected");
			if (!client) throw new Error("Thirdweb client not initialized");

			const v1Address = getArtSenseV1Address(getV1Network());
			if (!v1Address) throw new Error("ArtSenseV1 address is not configured");

			setIsLoading(true);
			setError(null);

			try {
				if (functionDef.params.length > 0) {
					const validation = validateParams(functionDef.params, paramValues);
					if (!validation.valid) {
						const firstError = Object.values(validation.errors)[0];
						throw new Error(firstError || "Invalid parameters");
					}
				}

				const params = prepareV1TransactionParams(functionDef.name, paramValues);
				const data = encodeV1Transaction(functionDef.name, params);

				const preparedTx = prepareTransaction({
					client,
					chain,
					to: v1Address,
					data: data as `0x${string}`,
					value: 0n,
				});

				const tx = await thirdwebSendTransaction({ account, transaction: preparedTx });
				return tx.transactionHash;
			} catch (err) {
				const errorMessage = formatContractError(err);
				setError(errorMessage);
				console.error("[useV1TxBuilder] Transaction failed:", functionDef.name, errorMessage);
				throw err;
			} finally {
				setIsLoading(false);
			}
		},
		[account, chain, client]
	);

	return { sendV1Transaction, isLoading, error };
}
