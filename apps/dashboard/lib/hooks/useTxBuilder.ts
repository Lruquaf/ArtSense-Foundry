import { useState, useCallback } from "react";
import { useActiveAccount, useActiveWalletChain } from "thirdweb/react";
import { sendTransaction as thirdwebSendTransaction, prepareTransaction } from "thirdweb";
import { encodeTransaction, prepareTransactionParams } from "../tx-builder/encoding";
import { validateParams } from "../tx-builder/validation";
import type { FunctionDefinition } from "../tx-builder/types";
import { getClient } from "../web3";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";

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

				// Step 4: Encode transaction data
				const data = encodeTransaction(functionDef.name, params);

				// Step 5: Get contract address from context
				const contractAddress = selectedContract?.address;
				if (!contractAddress) {
					throw new Error("Lütfen navbar'dan kontrat seçin");
				}

				// Step 6: Prepare transaction using thirdweb's prepareTransaction
				// This ensures the transaction object is properly formatted with chain info
				const preparedTx = prepareTransaction({
					client,
					chain,
					to: contractAddress as `0x${string}`,
					data: data as `0x${string}`,
					value: 0n,
				});

				// Step 7: Send transaction using thirdweb
				const tx = await thirdwebSendTransaction({
					account,
					transaction: preparedTx,
				});

				return tx.transactionHash;
			} catch (err) {
				const errorMessage =
					err instanceof Error ? err.message : "Unknown error";
				setError(errorMessage);
				console.error("[useTxBuilder] Transaction failed:", {
					functionName: functionDef?.name,
					error: errorMessage,
					paramValues,
					hasAccount: !!account,
					hasChain: !!chain,
					hasClient: !!client,
					chainId: chain?.id,
					chainName: chain?.name,
					chainType: typeof chain,
					chainConstructor: chain?.constructor?.name,
					chainKeys: chain ? Object.keys(chain) : [],
					chainStringified: chain ? JSON.stringify(chain, null, 2) : "null",
				});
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
