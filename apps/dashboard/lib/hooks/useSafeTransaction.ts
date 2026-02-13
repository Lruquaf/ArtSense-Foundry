/**
 * useSafeTransaction Hook
 *
 * Hook for signing and executing Safe transactions.
 * Provides loading states and error handling.
 * 
 * Features:
 * - Sign transaction with current signer
 * - Execute transaction when threshold is met
 * - Loading states for sign/execute operations
 * - Error handling with detailed messages
 * - Success tracking (executed transaction hash)
 * 
 * @returns {Object} Hook state and functions
 * @returns {boolean} isSigning - Whether signing is in progress
 * @returns {boolean} isExecuting - Whether execution is in progress
 * @returns {string | null} signError - Sign error message if any
 * @returns {string | null} executeError - Execute error message if any
 * @returns {string | null} executedTxHash - On-chain transaction hash after execution
 * @returns {string | null} executedSafeTxHash - Safe transaction hash that was executed
 * @returns {Function} signTransaction - Sign a Safe transaction
 * @returns {Function} executeTransaction - Execute a Safe transaction
 * @returns {Function} resetErrors - Clear all errors
 * @returns {Function} clearExecutionSuccess - Clear execution success state
 */

import { useState, useCallback } from "react";
import { useActiveAccount, useActiveWallet, useActiveWalletChain } from "thirdweb/react";
import { signSafeTransaction } from "../safe/signing";
import { executeSafeTransaction } from "../safe/execution";
import { isSafeSigner } from "../safe/config";

interface UseSafeTransactionState {
	isSigning: boolean;
	isExecuting: boolean;
	signError: string | null;
	executeError: string | null;
	executedTxHash: string | null; // On-chain transaction hash after successful execution
	executedSafeTxHash: string | null; // Safe transaction hash that was executed
}

interface UseSafeTransactionReturn extends UseSafeTransactionState {
	signTransaction: (safeTxHash: string) => Promise<void>;
	executeTransaction: (safeTxHash: string) => Promise<string>;
	resetErrors: () => void;
	clearExecutionSuccess: () => void;
}

/**
 * Hook for Safe transaction signing and execution
 *
 * @returns Sign and execute functions with loading/error states
 */
export function useSafeTransaction(): UseSafeTransactionReturn {
	const account = useActiveAccount();
	const wallet = useActiveWallet();
	const chain = useActiveWalletChain();
	const [state, setState] = useState<UseSafeTransactionState>({
		isSigning: false,
		isExecuting: false,
		signError: null,
		executeError: null,
		executedTxHash: null,
		executedSafeTxHash: null,
	});

	const signTransaction = useCallback(
		async (safeTxHash: string) => {
			if (!account?.address) {
				setState((prev) => ({
					...prev,
					signError: "No wallet connected",
				}));
				return;
			}

			if (!isSafeSigner(account.address)) {
				setState((prev) => ({
					...prev,
					signError: "Connected wallet is not a Safe signer",
				}));
				return;
			}

			setState((prev) => ({
				...prev,
				isSigning: true,
				signError: null,
			}));

			try {
				await signSafeTransaction(account.address, safeTxHash, wallet, chain?.id);
				setState((prev) => ({
					...prev,
					isSigning: false,
					signError: null,
				}));
			} catch (error) {
				const errorMessage =
					error instanceof Error
						? error.message
						: "Failed to sign transaction";
				console.error("[useSafeTransaction] Sign error:", error);
				setState((prev) => ({
					...prev,
					isSigning: false,
					signError: errorMessage,
				}));
				throw error;
			}
		},
		[account?.address, wallet]
	);

	const executeTransaction = useCallback(
		async (safeTxHash: string): Promise<string> => {
			if (!account?.address) {
				const error = "No wallet connected";
				setState((prev) => ({
					...prev,
					executeError: error,
				}));
				throw new Error(error);
			}

			if (!isSafeSigner(account.address)) {
				const error = "Connected wallet is not a Safe signer";
				setState((prev) => ({
					...prev,
					executeError: error,
				}));
				throw new Error(error);
			}

			setState((prev) => ({
				...prev,
				isExecuting: true,
				executeError: null,
			}));

			try {
				const txHash = await executeSafeTransaction(
					account.address,
					safeTxHash,
					wallet,
					chain?.id
				);
				setState((prev) => ({
					...prev,
					isExecuting: false,
					executeError: null,
					executedTxHash: txHash,
					executedSafeTxHash: safeTxHash,
				}));
				return txHash;
			} catch (error) {
				const errorMessage =
					error instanceof Error
						? error.message
						: "Failed to execute transaction";
				console.error("[useSafeTransaction] Execute error:", error);
				setState((prev) => ({
					...prev,
					isExecuting: false,
					executeError: errorMessage,
				}));
				throw error;
			}
		},
		[account?.address, wallet, chain?.id]
	);

	const resetErrors = useCallback(() => {
		setState((prev) => ({
			...prev,
			signError: null,
			executeError: null,
		}));
	}, []);

	const clearExecutionSuccess = useCallback(() => {
		setState((prev) => ({
			...prev,
			executedTxHash: null,
			executedSafeTxHash: null,
		}));
	}, []);

	return {
		...state,
		signTransaction,
		executeTransaction,
		resetErrors,
		clearExecutionSuccess,
	};
}
