"use client";

import { useEffect, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useActiveAccount } from "thirdweb/react";
import { useSafeProposals, useSafeWallet, useSafeTransaction } from "@/lib/hooks";
import { useSafeSignerGuard } from "@/lib/hooks/useFunctionAccessGuard";
import { SafeProposalCard } from "./SafeProposalCard";
import { createAuditLog } from "@/lib/api";
import { generateDescription } from "@/lib/tx-builder/description";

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
	const queryClient = useQueryClient();
	const { safeAddress, isSafeConfigured } = useSafeWallet();
	// G-1: Gerçek Safe owner listesinden signer kontrolü (env fallback ile)
	const isCurrentSignerSafeOwner = useSafeSignerGuard();
	const { proposals, isLoading, error, refresh } = useSafeProposals();
	const {
		signTransaction,
		executeTransaction,
		deleteProposal,
		rejectProposal,
		isSigning,
		isExecuting,
		isDeleting,
		isRejecting,
		signError,
		executeError,
		deleteError,
		rejectError,
		executedTxHash,
		executedSafeTxHash,
		signingSafeTxHash,
		executingSafeTxHash,
		deletingSafeTxHash,
		rejectingNonce,
		resetErrors,
		clearExecutionSuccess,
	} = useSafeTransaction();

	// Reset errors when proposal set actually changes (stable deps to avoid infinite loop)
	const proposalIdsKey = useMemo(
		() => proposals.map((p) => p.safeTxHash).join(","),
		[proposals]
	);
	useEffect(() => {
		resetErrors();
	}, [proposalIdsKey, resetErrors]);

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
	const handleSign = async (proposalSafeTxHash: string, note?: string) => {
		try {
			// This will trigger MetaMask popup - modal stays open during this
			await signTransaction(proposalSafeTxHash);
			
			// Audit log: Safe sign (pending)
			if (account?.address) {
				// Find proposal by hash
				const proposal = proposals.find((p) => p.safeTxHash === proposalSafeTxHash);
				if (proposal) {
					const description = generateDescription(proposal.functionName ?? "unknown", proposal.params);
					createAuditLog({
						contractAddress: proposal.to,
						contractName: proposal.contractName,
						contractSymbol: proposal.contractSymbol,
						functionName: (proposal.functionName ?? "unknown") as any,
						params: proposal.params,
						description,
						note: note ?? "Urgent transaction - detailed explanation could not be added due to urgency",
						mode: "safe",
						safeActionType: "sign",
						safeTxHash: proposal.safeTxHash,
						fromAddress: account.address,
						status: "pending",
					})
						.catch((e) => {
							console.warn("[SafeProposalList] Failed to create sign audit log", e);
						})
						.finally(() => {
							if (typeof window !== "undefined") {
								window.dispatchEvent(new CustomEvent("audit_log_updated"));
							}
						});
				}
			}
			// Refresh proposals after successful sign
			setTimeout(() => {
				refresh();
			}, 2000); // Wait 2 seconds for Safe Transaction Service to update
		} catch (error) {
			// Error is handled by useSafeTransaction hook
			// Re-throw so modal can handle it
			throw error;
		}
	};

	const handleExecute = async (proposalSafeTxHash: string, hasSigned?: boolean, note?: string) => {
		try {
			// If current signer hasn't signed yet, backend does sign then execute (one flow, two MetaMask steps)
			const txHash = await executeTransaction(proposalSafeTxHash, {
				signFirstIfNeeded: hasSigned === false,
			});
			console.log("[SafeProposalList] Transaction executed:", txHash);

			// E-4: Invalidate contract state cache — Safe execute changes on-chain state
			const proposal = proposals.find((p) => p.safeTxHash === proposalSafeTxHash);
			if (proposal?.to) {
				queryClient.invalidateQueries({
					queryKey: ["contract-state", proposal.to],
				});
			}

			// Audit log: Safe execute (success)
			if (account?.address) {
				if (proposal) {
					const description = generateDescription(proposal.functionName ?? "unknown", proposal.params);
					createAuditLog({
						contractAddress: proposal.to,
						contractName: proposal.contractName,
						contractSymbol: proposal.contractSymbol,
						functionName: (proposal.functionName ?? "unknown") as any,
						params: proposal.params,
						description,
						note: note ?? "Urgent transaction - detailed explanation could not be added due to urgency",
						mode: "safe",
						safeActionType: "execute",
						safeTxHash: proposal.safeTxHash,
						fromAddress: account.address,
						status: "success",
						transactionHash: txHash,
					})
						.catch((e) => {
							console.warn("[SafeProposalList] Failed to create execute audit log", e);
						})
						.finally(() => {
							if (typeof window !== "undefined") {
								window.dispatchEvent(new CustomEvent("audit_log_updated"));
							}
						});
				}
			}
			
			// Refresh proposals after successful execution
			// Wait a bit longer for Safe Transaction Service to mark as executed
			setTimeout(() => {
				refresh();
			}, 3000); // Wait 3 seconds for Safe Transaction Service to update
		} catch (error) {
			// Error is handled by useSafeTransaction hook
			// Re-throw so modal can handle it
			throw error;
		}
	};

	const handleDelete = async (proposalSafeTxHash: string, note?: string) => {
		try {
			// Delete öncesinde proposal'ı yakala; delete sonrası Safe API'den kaybolacağı için
			const proposal = proposals.find((p) => p.safeTxHash === proposalSafeTxHash);

			await deleteProposal(proposalSafeTxHash);

			// Audit log: Safe delete (success)
			if (account?.address && proposal) {
				const description = generateDescription(proposal.functionName ?? "unknown", proposal.params);
				createAuditLog({
					contractAddress: proposal.to,
					contractName: proposal.contractName,
					contractSymbol: proposal.contractSymbol,
					functionName: (proposal.functionName ?? "unknown") as any,
					params: proposal.params,
					description,
					note: note ?? "Urgent transaction - detailed explanation could not be added due to urgency",
					mode: "safe",
					safeActionType: "delete",
					safeTxHash: proposal.safeTxHash,
					fromAddress: account.address,
					status: "success",
				})
					.catch((e) => {
						console.warn("[SafeProposalList] Failed to create delete audit log", e);
					})
					.finally(() => {
						if (typeof window !== "undefined") {
							window.dispatchEvent(new CustomEvent("audit_log_updated"));
						}
					});
			}
			setTimeout(() => refresh(), 1500);
		} catch (error) {
			throw error;
		}
	};

	const handleReject = async (nonce: number, note?: string) => {
		try {
			await rejectProposal(nonce);
			
			// Audit log: Safe reject (success)
			if (account?.address) {
				// Find proposal by nonce
				const proposal = proposals.find((p) => p.nonce === nonce);
				if (proposal) {
					const description = generateDescription(proposal.functionName ?? "unknown", proposal.params);
					createAuditLog({
						contractAddress: proposal.to,
						contractName: proposal.contractName,
						contractSymbol: proposal.contractSymbol,
						functionName: (proposal.functionName ?? "unknown") as any,
						params: proposal.params,
						description,
						note: note ?? "Urgent transaction - detailed explanation could not be added due to urgency",
						mode: "safe",
						safeActionType: "reject",
						safeTxHash: proposal.safeTxHash,
						fromAddress: account.address,
						status: "success",
					})
						.catch((e) => {
							console.warn("[SafeProposalList] Failed to create reject audit log", e);
						})
						.finally(() => {
							if (typeof window !== "undefined") {
								window.dispatchEvent(new CustomEvent("audit_log_updated"));
							}
						});
				}
			}
			setTimeout(() => refresh(), 2000);
		} catch (error) {
			throw error;
		}
	};

	if (!isSafeConfigured || !safeAddress) {
		return null;
	}

	return (
		<div className="mb-6 flex flex-col rounded-xl border border-neutral-500 bg-neutral-100 dark:border-neutral-500 dark:bg-neutral-900 overflow-hidden box-border h-[300px]">
			{/* Header */}
			<div className="border-b border-neutral-500 px-4 py-3 dark:border-neutral-500 flex-shrink-0">
				<div className="flex items-center justify-between">
					<div>
						<h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
							Safe Proposal (Pending)
						</h2>
						<p className="text-xs text-neutral-500 dark:text-neutral-400">
							Single transaction waiting for signatures
						</p>
					</div>
					<button
						onClick={() => refresh()}
						disabled={isLoading}
						className="rounded-lg border border-neutral-500 px-2 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-200 disabled:opacity-50 disabled:cursor-not-allowed dark:border-neutral-500 dark:text-neutral-300 dark:hover:bg-neutral-700 transition-colors"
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
						{deleteError && (
							<div className="rounded-lg border border-red-200 bg-red-50 p-3 dark:border-red-800 dark:bg-red-950/40">
								<div className="flex items-start gap-2">
									<span className="text-red-600 dark:text-red-400">❌</span>
									<div className="flex-1">
										<div className="text-xs font-medium text-red-800 dark:text-red-200 mb-1">
											Delete Failed
										</div>
										<div className="text-xs text-red-700 dark:text-red-300">
											{deleteError}
										</div>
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
								No pending Safe proposal
							</div>
							<div className="text-xs text-neutral-400 dark:text-neutral-500 mt-1">
								All transactions have been executed or are waiting for proposals
							</div>
						</div>
					) : (
						<div className="pt-4">
							{(() => {
								const proposal = proposals[0];
								const isThisSigning = isSigning && signingSafeTxHash === proposal.safeTxHash;
								const isThisExecuting = isExecuting && executingSafeTxHash === proposal.safeTxHash;
								const isThisDeleting = isDeleting && deletingSafeTxHash === proposal.safeTxHash;
								const isThisRejecting = isRejecting && rejectingNonce === proposal.nonce;
								const hasSignError = !!signError && signingSafeTxHash === proposal.safeTxHash;
								const hasExecuteError = !!executeError && executingSafeTxHash === proposal.safeTxHash;
								const hasDeleteError = !!deleteError && deletingSafeTxHash === proposal.safeTxHash;
								const hasRejectError = !!rejectError && rejectingNonce === proposal.nonce;

								return (
									<div className="max-w-full">
										<SafeProposalCard
											proposal={proposal}
											currentSigner={account?.address}
											isCurrentSignerSafeOwner={isCurrentSignerSafeOwner}
											onSign={(note) => handleSign(proposal.safeTxHash, note)}
											onExecute={(hasSigned, note) => handleExecute(proposal.safeTxHash, hasSigned, note)}
											onDelete={(note) => handleDelete(proposal.safeTxHash, note)}
											onReject={(note) => handleReject(proposal.nonce, note)}
											isSigning={isThisSigning}
											isExecuting={isThisExecuting}
											isDeleting={isThisDeleting}
											isRejecting={isThisRejecting}
											executedTxHash={
												executedSafeTxHash === proposal.safeTxHash
													? executedTxHash
													: null
											}
											signError={hasSignError ? signError : null}
											executeError={hasExecuteError ? executeError : null}
											deleteError={hasDeleteError ? deleteError : null}
											rejectError={hasRejectError ? rejectError : null}
										/>
										{proposals.length > 1 && (
											<div className="mt-2 text-xs text-amber-600 dark:text-amber-300">
												There are additional pending proposals in the Safe Transaction Service.
												This UI focuses on the earliest one.
											</div>
										)}
									</div>
								);
							})()}
						</div>
					)}
				</div>
			</div>
		</div>
	);
}
