/**
 * useSafeTransaction Hook
 *
 * Hook for signing, executing, and deleting Safe transactions.
 * Provides loading states and error handling.
 * 
 * Features:
 * - Sign transaction with current signer
 * - Execute transaction when threshold is met
 * - Delete own proposal (proposer only, off-chain)
 * - Reject someone else's proposal (propose cancellation tx with same nonce)
 * - Loading states for sign/execute/delete/reject operations
 * - Error handling with detailed messages
 * - Success tracking (executed transaction hash)
 * 
 * @returns {Object} Hook state and functions
 * @returns {boolean} isSigning - Whether signing is in progress
 * @returns {boolean} isExecuting - Whether execution is in progress
 * @returns {boolean} isDeleting - Whether delete is in progress
 * @returns {boolean} isRejecting - Whether reject (propose cancellation) is in progress
 * @returns {string | null} signError - Sign error message if any
 * @returns {string | null} executeError - Execute error message if any
 * @returns {string | null} deleteError - Delete error message if any
 * @returns {string | null} rejectError - Reject error message if any
 * @returns {string | null} executedTxHash - On-chain transaction hash after execution
 * @returns {string | null} executedSafeTxHash - Safe transaction hash that was executed
 * @returns {Function} signTransaction - Sign a Safe transaction
 * @returns {Function} executeTransaction - Execute a Safe transaction
 * @returns {Function} deleteProposal - Delete a queued proposal (proposer only)
 * @returns {Function} rejectProposal - Propose a cancellation for a given nonce (any signer)
 * @returns {Function} resetErrors - Clear all errors
 * @returns {Function} clearExecutionSuccess - Clear execution success state
 */

import { useState, useCallback } from "react";
import { useActiveAccount, useActiveWallet, useActiveWalletChain } from "thirdweb/react";
import { signSafeTransaction } from "../safe/signing";
import { executeSafeTransaction } from "../safe/execution";
import { deleteProposalTransaction } from "../safe/service";
import { proposeRejectionTransaction } from "../safe/proposal";
import { formatContractError } from "../tx-builder/decode-revert";
import { useSafeSignerGuard } from "./useFunctionAccessGuard";

interface UseSafeTransactionState {
	isSigning: boolean;
	isExecuting: boolean;
	isDeleting: boolean;
	isRejecting: boolean;
	signError: string | null;
	executeError: string | null;
	deleteError: string | null;
	rejectError: string | null;
	executedTxHash: string | null; // On-chain transaction hash after successful execution
	executedSafeTxHash: string | null; // Safe transaction hash that was executed
	signingSafeTxHash: string | null; // Safe transaction hash currently being signed
	executingSafeTxHash: string | null; // Safe transaction hash currently being executed
	deletingSafeTxHash: string | null; // Safe transaction hash currently being deleted
	rejectingNonce: number | null; // Nonce of the proposal being rejected
}

export interface ExecuteTransactionOptions {
	/** If true and current signer has not signed yet, sign first then execute (sign & execute flow). */
	signFirstIfNeeded?: boolean;
}

interface UseSafeTransactionReturn extends UseSafeTransactionState {
	signTransaction: (safeTxHash: string) => Promise<void>;
	executeTransaction: (safeTxHash: string, options?: ExecuteTransactionOptions) => Promise<string>;
	deleteProposal: (safeTxHash: string) => Promise<void>;
	rejectProposal: (nonce: number) => Promise<void>;
	resetErrors: () => void;
	clearExecutionSuccess: () => void;
}

/**
 * Hook for Safe transaction signing and execution
 *
 * @returns Sign and execute functions with loading/error states
 */
/** Safe TX Service owner doğrulaması tamamlanmadan işlem yapılmasın (undefined = bekleniyor). */
function safeSignerBlockedMessage(guard: boolean | undefined): string | null {
	if (guard === true) return null;
	if (guard === false) return "Connected wallet is not a Safe signer";
	return "Verifying Safe signer status…";
}

export function useSafeTransaction(): UseSafeTransactionReturn {
	const account = useActiveAccount();
	const wallet = useActiveWallet();
	const chain = useActiveWalletChain();
	const signerGuard = useSafeSignerGuard();
	const [state, setState] = useState<UseSafeTransactionState>({
		isSigning: false,
		isExecuting: false,
		isDeleting: false,
		isRejecting: false,
		signError: null,
		executeError: null,
		deleteError: null,
		rejectError: null,
		executedTxHash: null,
		executedSafeTxHash: null,
		signingSafeTxHash: null,
		executingSafeTxHash: null,
		deletingSafeTxHash: null,
		rejectingNonce: null,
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

			const signerBlock = safeSignerBlockedMessage(signerGuard);
			if (signerBlock) {
				setState((prev) => ({
					...prev,
					signError: signerBlock,
				}));
				return;
			}

			setState((prev) => ({
				...prev,
				isSigning: true,
				signError: null,
				signingSafeTxHash: safeTxHash,
			}));

			try {
				await signSafeTransaction(account.address, safeTxHash, wallet, chain?.id);
				setState((prev) => ({
					...prev,
					isSigning: false,
					signError: null,
					signingSafeTxHash: null,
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
					signingSafeTxHash: null,
				}));
				throw error;
			}
		},
		[account?.address, wallet, signerGuard]
	);

	const executeTransaction = useCallback(
		async (safeTxHash: string, options?: ExecuteTransactionOptions): Promise<string> => {
			if (!account?.address) {
				const error = "No wallet connected";
				setState((prev) => ({
					...prev,
					executeError: error,
				}));
				throw new Error(error);
			}

			const signerBlock = safeSignerBlockedMessage(signerGuard);
			if (signerBlock) {
				setState((prev) => ({
					...prev,
					executeError: signerBlock,
				}));
				throw new Error(signerBlock);
			}

			setState((prev) => ({
				...prev,
				isExecuting: true,
				executeError: null,
				executingSafeTxHash: safeTxHash,
			}));

			try {
				// Sign & execute: if caller requested and current signer hasn't signed yet, sign first then execute
				if (options?.signFirstIfNeeded) {
					try {
						await signSafeTransaction(account.address, safeTxHash, wallet, chain?.id);
					} catch (signErr: unknown) {
						// Already signed by this signer is OK – proceed to execute
						const msg = signErr instanceof Error ? signErr.message : String(signErr);
						if (!msg.includes("already signed")) throw signErr;
					}
					// Wait for Safe Transaction Service to include the new confirmation before executing
					await new Promise((r) => setTimeout(r, 2500));
				}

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
					executingSafeTxHash: null,
				}));
				return txHash;
			} catch (error) {
				const errorMessage = formatContractError(error);
				console.error("[useSafeTransaction] Execute error:", error);
				setState((prev) => ({
					...prev,
					isExecuting: false,
					executeError: errorMessage,
					executingSafeTxHash: null,
				}));
				throw error;
			}
		},
		[account?.address, wallet, chain?.id, signerGuard]
	);

	const deleteProposal = useCallback(
		async (safeTxHash: string) => {
			if (!account?.address) {
				setState((prev) => ({
					...prev,
					deleteError: "No wallet connected",
				}));
				return;
			}

			setState((prev) => ({
				...prev,
				isDeleting: true,
				deleteError: null,
				deletingSafeTxHash: safeTxHash,
			}));

			try {
				await deleteProposalTransaction(
					safeTxHash,
					account.address,
					wallet,
					chain?.id
				);
				setState((prev) => ({
					...prev,
					isDeleting: false,
					deleteError: null,
					deletingSafeTxHash: null,
				}));
			} catch (error) {
				const errorMessage =
					error instanceof Error
						? error.message
						: "Failed to delete proposal";
				console.error("[useSafeTransaction] Delete error:", error);
				setState((prev) => ({
					...prev,
					isDeleting: false,
					deleteError: errorMessage,
					deletingSafeTxHash: null,
				}));
				throw error;
			}
		},
		[account?.address, wallet, chain?.id, signerGuard]
	);

	const rejectProposal = useCallback(
		async (nonce: number) => {
			if (!account?.address) {
				setState((prev) => ({
					...prev,
					rejectError: "No wallet connected",
				}));
				return;
			}

			const signerBlock = safeSignerBlockedMessage(signerGuard);
			if (signerBlock) {
				setState((prev) => ({
					...prev,
					rejectError: signerBlock,
				}));
				return;
			}

			setState((prev) => ({
				...prev,
				isRejecting: true,
				rejectError: null,
				rejectingNonce: nonce,
			}));

			try {
				await proposeRejectionTransaction(
					account.address,
					nonce,
					wallet,
					chain?.id
				);
				setState((prev) => ({
					...prev,
					isRejecting: false,
					rejectError: null,
					rejectingNonce: null,
				}));
			} catch (error) {
				const errorMessage =
					error instanceof Error
						? error.message
						: "Failed to propose rejection";
				console.error("[useSafeTransaction] Reject error:", error);
				setState((prev) => ({
					...prev,
					isRejecting: false,
					rejectError: errorMessage,
					rejectingNonce: null,
				}));
				throw error;
			}
		},
		[account?.address, wallet, chain?.id, signerGuard]
	);

	const resetErrors = useCallback(() => {
		setState((prev) => ({
			...prev,
			signError: null,
			executeError: null,
			deleteError: null,
			rejectError: null,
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
		deleteProposal,
		rejectProposal,
		signTransaction,
		executeTransaction,
		resetErrors,
		clearExecutionSuccess,
	};
}
