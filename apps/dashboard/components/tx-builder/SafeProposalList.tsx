"use client";

import { useEffect } from "react";
import { useActiveAccount } from "thirdweb/react";
import { useSafeProposals, useSafeWallet, useSafeTransaction, useTxHistory } from "@/lib/hooks";
import { SafeProposalCard } from "./SafeProposalCard";

/**
 * SafeProposalList Component
 * 
 * Displays a list of pending Safe multisig transaction proposals.
 * 
 * Features:
 * - Fetches pending proposals from Safe Transaction Service
 * - Real-time polling (every 15 seconds)
 * - Sign and execute functionality
 * - Error handling with user-friendly messages
 * - Success notifications
 * 
 * Only visible when:
 * - Safe is configured (NEXT_PUBLIC_SAFE_ADDRESS is set)
 * - User has wallet connected (for signer validation)
 * 
 * Automatically refreshes proposals after signing or executing transactions.
 */
export function SafeProposalList() {
	const account = useActiveAccount();
	const { safeAddress, isSafeConfigured } = useSafeWallet();
	const { proposals, isLoading, error, refresh } = useSafeProposals();
	const { updateTransaction } = useTxHistory();
	const {
		signTransaction,
		executeTransaction,
		isSigning,
		isExecuting,
		signError,
		executeError,
		executedTxHash,
		executedSafeTxHash,
		resetErrors,
		clearExecutionSuccess,
	} = useSafeTransaction();

	// Reset errors when proposals change
	useEffect(() => {
		resetErrors();
	}, [proposals, resetErrors]);

	// Clear execution success after 10 seconds
	useEffect(() => {
		if (executedTxHash) {
			const timer = setTimeout(() => {
				clearExecutionSuccess();
			}, 10000); // Clear after 10 seconds
			return () => clearTimeout(timer);
		}
	}, [executedTxHash, clearExecutionSuccess]);

	// Refresh proposals after signing or executing
	const handleSign = async (safeTxHash: string) => {
		try {
			await signTransaction(safeTxHash);
			// Refresh proposals after successful sign
			setTimeout(() => {
				refresh();
			}, 2000); // Wait 2 seconds for Safe Transaction Service to update
		} catch (error) {
			// Error is handled by useSafeTransaction hook
			console.error("[SafeProposalList] Sign failed:", error);
		}
	};

	const handleExecute = async (safeTxHash: string) => {
		try {
			const txHash = await executeTransaction(safeTxHash);
			console.log("[SafeProposalList] Transaction executed:", txHash);
			
			// Update transaction history with executed hash and success status
			updateTransaction(safeTxHash, {
				status: "success",
				executedTxHash: txHash,
			});
			
			// Refresh proposals after successful execution
			// Wait a bit longer for Safe Transaction Service to mark as executed
			setTimeout(() => {
				refresh();
			}, 3000); // Wait 3 seconds for Safe Transaction Service to update
		} catch (error) {
			// Error is handled by useSafeTransaction hook
			console.error("[SafeProposalList] Execute failed:", error);
		}
	};

	if (!isSafeConfigured || !safeAddress) {
		return null;
	}

	return (
		<div className="mb-6 flex flex-col rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-950 overflow-hidden box-border h-[300px]">
			{/* Header */}
			<div className="border-b border-neutral-200 px-4 py-3 dark:border-neutral-800 flex-shrink-0">
				<div className="flex items-center justify-between">
					<div>
						<h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
							Safe Proposals (Pending)
						</h2>
						<p className="text-xs text-neutral-500 dark:text-neutral-400">
							Transactions waiting for signatures
						</p>
					</div>
					<button
						onClick={refresh}
						disabled={isLoading}
						className="rounded-lg border border-neutral-300 px-2 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 disabled:cursor-not-allowed dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800 transition-colors"
					>
						{isLoading ? (
							<span className="flex items-center gap-1.5">
								<svg
									className="animate-spin h-3 w-3"
									xmlns="http://www.w3.org/2000/svg"
									fill="none"
									viewBox="0 0 24 24"
								>
									<circle
										className="opacity-25"
										cx="12"
										cy="12"
										r="10"
										stroke="currentColor"
										strokeWidth="4"
									></circle>
									<path
										className="opacity-75"
										fill="currentColor"
										d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
									></path>
								</svg>
								Refreshing
							</span>
						) : (
							"Refresh"
						)}
					</button>
				</div>
			</div>

			{/* Content Area */}
			<div className="flex flex-col flex-1 min-h-0">
				{/* Success Notification */}
				{executedTxHash && executedSafeTxHash && (
					<div className="px-4 pt-4 pb-2 flex-shrink-0">
						<div className="rounded-lg border border-green-200 bg-green-50 p-3 dark:border-green-800 dark:bg-green-950/40">
							<div className="flex items-start justify-between">
								<div className="flex-1">
									<div className="text-sm font-medium text-green-800 dark:text-green-200">
										✓ Transaction Executed Successfully
									</div>
									<div className="mt-1 text-xs text-green-700 dark:text-green-300">
										Transaction has been submitted to the blockchain. It may take
										a few moments to confirm.
									</div>
								</div>
								<button
									onClick={clearExecutionSuccess}
									className="ml-2 text-green-600 hover:text-green-800 dark:text-green-400 dark:hover:text-green-200"
									aria-label="Dismiss"
								>
									×
								</button>
							</div>
						</div>
					</div>
				)}

				{/* Error Messages */}
				{(error || signError || executeError) && (
					<div className="px-4 pt-2 pb-2 flex-shrink-0 space-y-2">
						{error && (
							<div className="rounded-lg border border-red-200 bg-red-50 p-3 dark:border-red-800 dark:bg-red-950/40">
								<div className="flex items-start gap-2">
									<span className="text-red-600 dark:text-red-400">⚠️</span>
									<div className="flex-1">
										<div className="text-xs font-medium text-red-800 dark:text-red-200 mb-1">
											Failed to Load Proposals
										</div>
										<div className="text-xs text-red-700 dark:text-red-300">
											{error}
										</div>
										{error.includes("rate limit") && (
											<div className="text-xs text-red-600 dark:text-red-400 mt-1">
												Please wait a moment and try refreshing.
											</div>
										)}
									</div>
								</div>
							</div>
						)}
						{signError && (
							<div className="rounded-lg border border-red-200 bg-red-50 p-3 dark:border-red-800 dark:bg-red-950/40">
								<div className="flex items-start gap-2">
									<span className="text-red-600 dark:text-red-400">❌</span>
									<div className="flex-1">
										<div className="text-xs font-medium text-red-800 dark:text-red-200 mb-1">
											Signing Failed
										</div>
										<div className="text-xs text-red-700 dark:text-red-300">
											{signError}
										</div>
									</div>
								</div>
							</div>
						)}
						{executeError && (
							<div className="rounded-lg border border-red-200 bg-red-50 p-3 dark:border-red-800 dark:bg-red-950/40">
								<div className="flex items-start gap-2">
									<span className="text-red-600 dark:text-red-400">❌</span>
									<div className="flex-1">
										<div className="text-xs font-medium text-red-800 dark:text-red-200 mb-1">
											Execution Failed
										</div>
										<div className="text-xs text-red-700 dark:text-red-300">
											{executeError}
										</div>
										{executeError.includes("Not enough signatures") && (
											<div className="text-xs text-red-600 dark:text-red-400 mt-1">
												Please wait for more signers to confirm the transaction.
											</div>
										)}
									</div>
								</div>
							</div>
						)}
					</div>
				)}

				{/* Scrollable Content */}
				<div className="flex-1 overflow-y-auto px-4 pb-4 min-h-0">
					{isLoading && proposals.length === 0 ? (
						<div className="py-12 text-center">
							<div className="inline-flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400">
								<svg
									className="animate-spin h-4 w-4"
									xmlns="http://www.w3.org/2000/svg"
									fill="none"
									viewBox="0 0 24 24"
								>
									<circle
										className="opacity-25"
										cx="12"
										cy="12"
										r="10"
										stroke="currentColor"
										strokeWidth="4"
									></circle>
									<path
										className="opacity-75"
										fill="currentColor"
										d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
									></path>
								</svg>
								Loading proposals...
							</div>
						</div>
					) : proposals.length === 0 ? (
						<div className="py-12 text-center">
							<div className="text-sm text-neutral-500 dark:text-neutral-400">
								No pending Safe proposals
							</div>
							<div className="text-xs text-neutral-400 dark:text-neutral-500 mt-1">
								All transactions have been executed or are waiting for proposals
							</div>
						</div>
					) : (
						<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 pt-4">
							{proposals.map((proposal) => (
								<SafeProposalCard
									key={proposal.safeTxHash}
									proposal={proposal}
									currentSigner={account?.address}
									onSign={handleSign}
									onExecute={handleExecute}
									isSigning={isSigning}
									isExecuting={isExecuting}
									executedTxHash={
										executedSafeTxHash === proposal.safeTxHash
											? executedTxHash
											: null
									}
								/>
							))}
						</div>
					)}
				</div>
			</div>
		</div>
	);
}
