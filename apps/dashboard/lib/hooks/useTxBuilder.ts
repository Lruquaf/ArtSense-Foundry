import { useState, useCallback } from "react";
import { useActiveAccount, useActiveWalletChain } from "thirdweb/react";
import { sendTransaction as thirdwebSendTransaction, getContract, prepareContractCall } from "thirdweb";
import { prepareTransactionParams } from "../tx-builder/encoding";
import { ArtSenseV3ABI } from "@fragmented-art/contracts";
import { validateParams } from "../tx-builder/validation";
import type { FunctionDefinition } from "../tx-builder/types";
import { getClient } from "../web3";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";
import { formatContractError } from "../tx-builder/decode-revert";

export function useTxBuilder() {
	const account = useActiveAccount();
	const chain = useActiveWalletChain(); // Use wallet chain directly
	const client = getClient();
	const { selectedContract } = useSelectedContract();
	const [isLoading, setIsLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const sendTransaction = useCallback(
		async (
			functionDef: FunctionDefinition,
			paramValues: Record<string, any>
		): Promise<string> => {
			// Step 1: Validate inputs
			if (!account) {
				throw new Error("Wallet not connected");
			}

			if (!chain) {
				throw new Error("Chain not connected");
			}

			if (!client) {
				throw new Error("Thirdweb client not initialized");
			}

			if (!functionDef || !functionDef.name) {
				throw new Error("Invalid function definition");
			}

			setIsLoading(true);
			setError(null);

			try {
				// Step 2: Validate parameters
				if (functionDef.params && functionDef.params.length > 0) {
					const validation = validateParams(functionDef.params, paramValues);
					if (!validation.valid) {
						const firstError = Object.values(validation.errors)[0];
						throw new Error(firstError || "Invalid parameters");
					}
				}

				// Step 3: Prepare parameters (convert to correct types)
				const params = prepareTransactionParams(functionDef.name, paramValues);

				// Step 4: Get contract address from context
				const contractAddress = selectedContract?.address;
				if (!contractAddress) {
					throw new Error("Please select a contract from the navbar");
				}

				// Step 5: Use prepareContractCall so thirdweb/viem get the full ABI (including custom errors).
				// That way estimateGas revert is decoded with our ABI instead of "not found on ABI".
				const contract = getContract({
					client,
					chain,
					address: contractAddress as `0x${string}`,
					abi: ArtSenseV3ABI,
				});
				const preparedTx = prepareContractCall({
					contract,
					method: functionDef.name,
					params,
				});

				// Step 6: Send transaction using thirdweb
				const tx = await thirdwebSendTransaction({
					account,
					transaction: preparedTx,
				});

				return tx.transactionHash;
			} catch (err) {
				const errorMessage = formatContractError(err);
				setError(errorMessage);
				console.error("[useTxBuilder] Transaction failed:", functionDef?.name, errorMessage);
				throw err;
			} finally {
				setIsLoading(false);
			}
		},
		[account, chain, client, selectedContract]
	);

	return {
		sendTransaction,
		isLoading,
		error,
	};
}
