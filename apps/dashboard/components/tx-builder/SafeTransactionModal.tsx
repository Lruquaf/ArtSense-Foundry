"use client";

import { useEffect, useState, useMemo } from "react";
import { decodeFunctionData } from "viem";
import type { SafeProposal } from "@/lib/hooks/useSafeProposals";
import type { FunctionDefinition, OwnerFunction } from "@/lib/tx-builder/types";
import { SAFE_CONFIG, getSafeAddress } from "@/lib/safe/config";
import { FUNCTION_DEFINITIONS } from "@/lib/tx-builder/functions";
import { generateRoleBatchDescription } from "@/lib/tx-builder/description";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";
import { decodeMultiSendTransactions } from "@/lib/tx-builder/parse-calldata";
import { formatUnits } from "@/lib/format";
import { getExplorerTxUrl, getExplorerAddressUrl } from "@/lib/config/explorer";
import { SAFE_APP_BASE, getSafeAppUrl } from "@/lib/safe/config";

const CHAIN_ID = SAFE_CONFIG.CHAIN_ID;

function shortenAddress(address: string): string {
	if (!address) return "";
	if (address.length < 10) return address;
	return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function isOwnerFunctionName(name: string): name is OwnerFunction {
	return name in FUNCTION_DEFINITIONS;
}

interface SafeTransactionModalProps {
	isOpen: boolean;
	onClose: () => void;
	proposal?: SafeProposal | null; // Optional for propose mode
	onConfirm: (note?: string) => Promise<void> | void; // Can be async now
	isLoading: boolean;
	mode: "sign" | "execute" | "propose" | "reject" | "delete";
	currentSigner: string | undefined;
	error?: string | null; // Error message to display
	// For propose mode
	functionDef?: FunctionDefinition;
	params?: Record<string, unknown>;
	data?: string;
	/** When deposit: batch (approve + deposit) so modal shows MultiSend to and decoded batch content */
	depositBatch?: { to: string; data: string } | null;
	defaultNote?: string;
}

function formatValue(value: unknown, paramType?: string): string {
	if (value === null || value === undefined) return "N/A";
	
	if (typeof value === "bigint") {
		return value.toString();
	}
	
	if (typeof value === "object" && Array.isArray(value)) {
		return `[${value.map(v => formatValue(v)).join(", ")}]`;
	}
	
	if (typeof value === "string" && value.startsWith("0x") && value.length === 42) {
		return shortenAddress(value);
	}
	
	return String(value);
}

export function SafeTransactionModal({
	isOpen,
	onClose,
	proposal,
	onConfirm,
	isLoading,
	mode,
	currentSigner,
	error: propError,
	functionDef: propFunctionDef,
	params: propParams,
	data: propData,
	depositBatch: propDepositBatch,
	defaultNote,
}: SafeTransactionModalProps) {
	const { selectedContract } = useSelectedContract();
	const [localError, setLocalError] = useState<string | null>(null);
	const [isProcessing, setIsProcessing] = useState(false);
	const [note, setNote] = useState<string>(
		defaultNote ??
			(mode === "propose" || mode === "sign" || mode === "execute"
				? "Urgent transaction - detailed explanation could not be added due to urgency"
				: ""),
	);

	// Reset error when modal opens/closes
	useEffect(() => {
		if (!isOpen) {
			setLocalError(null);
			setIsProcessing(false);
			setNote(
				defaultNote ??
					(mode === "propose" || mode === "sign" || mode === "execute"
						? "Urgent transaction - detailed explanation could not be added due to urgency"
						: ""),
			);
		}
	}, [isOpen, defaultNote, mode]);

	const error = propError || localError;
	const showLoading = isLoading || isProcessing;
	// Close on Escape key (only when not loading)
	useEffect(() => {
		if (!isOpen) return;
		
		const handleEscape = (e: KeyboardEvent) => {
			if (e.key === "Escape" && !showLoading) {
				onClose();
			}
		};
		
		window.addEventListener("keydown", handleEscape);
		return () => window.removeEventListener("keydown", handleEscape);
	}, [isOpen, showLoading, onClose]);

	// Determine function definition and params based on mode (before any early return so hooks order is stable)
	const functionDef =
		mode === "propose" && propFunctionDef
			? propFunctionDef
			: proposal?.functionName && isOwnerFunctionName(proposal.functionName)
				? FUNCTION_DEFINITIONS[proposal.functionName]
				: null;

	const params =
		mode === "propose" && propParams
			? propParams
			: proposal?.params || {};
	
	const transactionData =
		mode === "propose" && (propDepositBatch ?? propData)
			? (propDepositBatch?.data ?? propData ?? "0x")
			: proposal?.data || "0x";

	const toAddress =
		mode === "propose"
			? (propDepositBatch?.to ?? selectedContract?.address ?? "")
			: proposal?.to || "";

	// Decode deposit batch (MultiSend) for display: [approve(spender, amount), deposit(amount)]
	// Must be called unconditionally (before early return) to satisfy Rules of Hooks
	const depositBatchDecoded = useMemo(() => {
		if (mode !== "propose" || !propDepositBatch?.data || propFunctionDef?.name !== "deposit") return null;
		try {
			const inner = decodeMultiSendTransactions(propDepositBatch.data);
			if (inner.length !== 2) return null;
			const [approveTx, depositTx] = inner;
			const approveDecoded = decodeFunctionData({
				abi: [
					{
						type: "function",
						name: "approve",
						inputs: [
							{ name: "spender", type: "address" },
							{ name: "amount", type: "uint256" },
						],
						outputs: [{ type: "bool" }],
					},
				],
				data: approveTx.data as `0x${string}`,
			});
			const depositDecoded = decodeFunctionData({
				abi: [{ type: "function", name: "deposit", inputs: [{ name: "amount", type: "uint256" }], outputs: [] }],
				data: depositTx.data as `0x${string}`,
			});
			const approveArgs = approveDecoded.args as [string, bigint] | undefined;
			const depositArgs = depositDecoded.args as [bigint] | undefined;
			return {
				approve: {
					to: approveTx.to,
					spender: approveArgs?.[0],
					amount: approveArgs?.[1],
				},
				deposit: {
					to: depositTx.to,
					amount: depositArgs?.[0],
				},
			};
		} catch {
			return null;
		}
	}, [mode, propDepositBatch?.data, propFunctionDef?.name]);

	if (!isOpen) return null;

	// K-2: Threshold proposal'dan (API); yoksa env fallback
	const threshold = proposal?.threshold ?? SAFE_CONFIG.THRESHOLD;
	const currentSignatures = proposal?.signatures.length || 0;
	const canExecute = proposal?.canExecute || false;
	const isExecuted = !!proposal?.executedTxHash;
	const nonce = proposal?.nonce || 0;
	const value = proposal?.value || "0";

	const functionDisplayName =
		proposal?.isBatch && proposal?.contractCount && proposal?.functionName
			? generateRoleBatchDescription(proposal.functionName, proposal.contractCount)
			: functionDef?.name || proposal?.functionName || "Unknown";

	return (
		<div
			className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm"
			onClick={(e) => {
				if (e.target === e.currentTarget && !showLoading) {
					onClose();
				}
			}}
		>
			<div className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-neutral-100 dark:bg-neutral-900 rounded-xl border border-neutral-500 dark:border-neutral-500 shadow-2xl m-4">
				{/* Header */}
					<div className="sticky top-0 bg-neutral-100 dark:bg-neutral-900 border-b border-neutral-500 dark:border-neutral-500 px-6 py-4 flex items-center justify-between z-10">
					<div>
						<h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
							{mode === "propose"
								? "Review & Propose Transaction"
								: mode === "sign"
									? "Review & Sign Transaction"
									: mode === "execute"
										? "Review & Execute Transaction"
										: mode === "reject"
											? "Review & Reject Proposal"
											: "Review & Delete Proposal"}
						</h2>
						<p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
							Please review all details carefully before{" "}
							{mode === "propose"
								? "proposing"
								: mode === "sign"
									? "signing"
									: mode === "execute"
										? "executing"
										: mode === "reject"
											? "rejecting"
											: "deleting"}
						</p>
					</div>
					{!showLoading && (
						<button
							onClick={onClose}
							className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 transition-colors"
							aria-label="Close"
						>
							<svg
								className="w-6 h-6"
								fill="none"
								viewBox="0 0 24 24"
								stroke="currentColor"
							>
								<path
									strokeLinecap="round"
									strokeLinejoin="round"
									strokeWidth={2}
									d="M6 18L18 6M6 6l12 12"
								/>
							</svg>
						</button>
					)}
				</div>

				{/* Content */}
				<div className="px-6 py-4 space-y-6">
					{/* Warning */}
					<div className="rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40 p-4">
						<div className="flex items-start gap-3">
							<span className="text-xl">⚠️</span>
							<div className="flex-1">
								<p className="text-sm font-medium text-amber-800 dark:text-amber-200">
									Critical Transaction
								</p>
								<p className="text-xs text-amber-700 dark:text-amber-300 mt-1">
									This is a Safe multisig transaction.{" "}
									{mode === "propose"
										? "You are about to propose this transaction. Once enough signatures are collected, it can be executed."
										: mode === "sign"
											? "You are about to sign this transaction. Once enough signatures are collected, it can be executed."
											: mode === "execute"
												? "You are about to execute this transaction on-chain. This action is irreversible."
												: mode === "reject"
													? "You are about to reject this proposal. This will cancel the pending transaction."
													: "You are about to delete this proposal from the Safe Transaction Service."}
								</p>
							</div>
						</div>
					</div>

					{/* Function Information */}
					<div>
						<h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-3">
							Function Details
						</h3>
						<div className="space-y-2">
							<div className="flex items-start justify-between py-2 border-b border-neutral-100 dark:border-neutral-500">
								<span className="text-sm text-neutral-500 dark:text-neutral-400">Function:</span>
								<span className="text-sm font-mono text-neutral-900 dark:text-neutral-100 text-right">
									{functionDisplayName}
								</span>
							</div>
							{functionDef?.description && (
								<div className="flex items-start justify-between py-2 border-b border-neutral-100 dark:border-neutral-500">
									<span className="text-sm text-neutral-500 dark:text-neutral-400">Description:</span>
									<span className="text-sm text-neutral-900 dark:text-neutral-100 text-right max-w-[70%]">
										{functionDef.description}
									</span>
								</div>
							)}
							<div className="flex items-start justify-between py-2 border-b border-neutral-100 dark:border-neutral-500">
								<span className="text-sm text-neutral-500 dark:text-neutral-400">Category:</span>
								<span className="text-sm text-neutral-900 dark:text-neutral-100 text-right capitalize">
									{functionDef?.category?.replace("-", " ") || "N/A"}
								</span>
							</div>
						</div>
					</div>

					{/* Parameters */}
					{Object.keys(params).length > 0 && (
						<div>
							<h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-3">
								Parameters
							</h3>
							<div className="space-y-2">
								{Object.entries(params).map(([key, value]) => {
									const paramDef = functionDef?.params?.find(p => p.name === key);
									return (
										<div
											key={key}
											className="flex items-start justify-between py-2 border-b border-neutral-100 dark:border-neutral-500"
										>
											<div className="flex-1 min-w-0 mr-4">
												<div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
													{key}
												</div>
												{paramDef?.description && (
													<div className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
														{paramDef.description}
													</div>
												)}
											</div>
											<span className="text-sm font-mono text-neutral-700 dark:text-neutral-300 text-right break-all">
												{formatValue(value, paramDef?.type)}
											</span>
										</div>
									);
								})}
							</div>
						</div>
					)}

					{/* Transaction Details */}
					<div>
						<h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-3">
							Transaction Details
						</h3>
						<div className="space-y-2">
							<div className="flex items-start justify-between py-2 border-b border-neutral-100 dark:border-neutral-500">
								<span className="text-sm text-neutral-500 dark:text-neutral-400">Safe Address:</span>
								<a
									href={getExplorerAddressUrl(CHAIN_ID, getSafeAddress() ?? "")}
									target="_blank"
									rel="noreferrer"
									className="text-sm font-mono text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 underline"
								>
									{shortenAddress(getSafeAddress() || "")}
								</a>
							</div>
							<div className="flex items-start justify-between py-2 border-b border-neutral-100 dark:border-neutral-500">
								<span className="text-sm text-neutral-500 dark:text-neutral-400">
									{depositBatchDecoded
										? "To (MultiSendCallOnly, DELEGATECALL):"
										: proposal?.isBatch && proposal?.contractCount
											? "Scope (Batch):"
											: "To (Contract):"}
								</span>
									{proposal?.isBatch && proposal?.contractCount ? (
									<span className="text-sm font-mono text-neutral-900 dark:text-neutral-100">
										{proposal.contractCount} contracts
									</span>
								) : toAddress ? (
									<a
										href={getExplorerAddressUrl(CHAIN_ID, toAddress)}
										target="_blank"
										rel="noreferrer"
										className="text-sm font-mono text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 underline"
									>
										{shortenAddress(toAddress)}
									</a>
								) : (
									<span className="text-sm font-mono text-neutral-900 dark:text-neutral-100">
										N/A
									</span>
								)}
							</div>
							<div className="flex items-start justify-between py-2 border-b border-neutral-100 dark:border-neutral-500">
								<span className="text-sm text-neutral-500 dark:text-neutral-400">Value:</span>
								<span className="text-sm font-mono text-neutral-900 dark:text-neutral-100">
									{value === "0" ? "0 ETH" : `${value} wei`}
								</span>
							</div>
							{mode !== "propose" && (
								<>
									<div className="flex items-start justify-between py-2 border-b border-neutral-100 dark:border-neutral-500">
										<span className="text-sm text-neutral-500 dark:text-neutral-400">Nonce:</span>
										<span className="text-sm font-mono text-neutral-900 dark:text-neutral-100">
											{nonce}
										</span>
									</div>
									{proposal?.safeTxHash && (
										<div className="flex items-start justify-between py-2 border-b border-neutral-100 dark:border-neutral-500">
											<span className="text-sm text-neutral-500 dark:text-neutral-400">Safe Tx Hash:</span>
											<a
												href={getSafeAppUrl(getSafeAddress() || "", "transaction", `multisig_${getSafeAddress() || ""}_${proposal.safeTxHash}`)}
												target="_blank"
												rel="noreferrer"
												className="text-sm font-mono text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 underline break-all"
											>
												{shortenAddress(proposal.safeTxHash)}
											</a>
										</div>
									)}
								</>
							)}
						</div>
					</div>

					{/* Deposit batch: Approve + Deposit details */}
					{depositBatchDecoded && (
						<div>
							<h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-3">
								Batch: Approve + Deposit
							</h3>
							<p className="text-xs text-neutral-500 dark:text-neutral-400 mb-2">
								Safe runs this batch via DELEGATECALL so msg.sender = Safe in both calls. First approve(ArtSense, amount) on the token contract, then ArtSense.deposit(amount) transfers tokens from the Safe wallet to the contract.
							</p>
							<div className="space-y-4 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/30 p-4">
								<div>
									<div className="text-xs font-semibold text-blue-900 dark:text-blue-100 mb-1.5">
										1. Approve (Payment Token)
									</div>
									<div className="text-xs space-y-1 ml-2">
										<div>
											<span className="text-neutral-500 dark:text-neutral-400">Target (token):</span>{" "}
											<a
												href={getExplorerAddressUrl(CHAIN_ID, depositBatchDecoded.approve.to)}
												target="_blank"
												rel="noreferrer"
												className="font-mono text-blue-600 dark:text-blue-400 underline"
											>
												{shortenAddress(depositBatchDecoded.approve.to)}
											</a>
										</div>
										<div>
											<span className="text-neutral-500 dark:text-neutral-400">Spender (contract):</span>{" "}
											<span className="font-mono">{shortenAddress(depositBatchDecoded.approve.spender ?? "")}</span>
										</div>
										<div>
											<span className="text-neutral-500 dark:text-neutral-400">Amount:</span>{" "}
											<span className="font-mono">{depositBatchDecoded.approve.amount != null ? formatUnits(depositBatchDecoded.approve.amount, 6) : "N/A"}</span>
										</div>
									</div>
								</div>
								<div>
									<div className="text-xs font-semibold text-blue-900 dark:text-blue-100 mb-1.5">
										2. Deposit (ArtSense)
									</div>
									<div className="text-xs space-y-1 ml-2">
										<div>
											<span className="text-neutral-500 dark:text-neutral-400">Target (contract):</span>{" "}
											<a
												href={getExplorerAddressUrl(CHAIN_ID, depositBatchDecoded.deposit.to)}
												target="_blank"
												rel="noreferrer"
												className="font-mono text-blue-600 dark:text-blue-400 underline"
											>
												{shortenAddress(depositBatchDecoded.deposit.to)}
											</a>
										</div>
										<div>
											<span className="text-neutral-500 dark:text-neutral-400">Amount:</span>{" "}
											<span className="font-mono">{depositBatchDecoded.deposit.amount != null ? formatUnits(depositBatchDecoded.deposit.amount, 6) : "N/A"}</span>
										</div>
									</div>
								</div>
							</div>
						</div>
					)}

					{/* Note / Explanation */}
					<div>
						<label className="block text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-2">
							Description / Note (Optional)
						</label>
						<textarea
							value={note}
							onChange={(e) => setNote(e.target.value)}
							placeholder={
								mode === "reject" || mode === "delete"
									? "Add reason for Reject/Delete (optional)..."
									: "Add transaction reason or description (optional)..."
							}
							className="w-full px-3 py-2 border border-neutral-500 dark:border-neutral-500 rounded-lg bg-neutral-100 dark:bg-neutral-900 text-sm text-neutral-900 dark:text-neutral-100 placeholder-neutral-400 dark:placeholder-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
							rows={3}
						/>
					</div>

					{/* Transaction Data */}
					<div>
						<h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-3">
							Transaction Data (Calldata)
						</h3>
						<div className="space-y-3">
							<div>
								<div className="text-xs text-neutral-500 dark:text-neutral-400 mb-1">Raw Data (Hex):</div>
								<div className="p-3 bg-neutral-100 dark:bg-neutral-900 rounded border border-neutral-500 dark:border-neutral-500">
									<code className="text-xs font-mono text-neutral-700 dark:text-neutral-300 break-all">
										{transactionData || "0x"}
									</code>
								</div>
							</div>
							{transactionData && transactionData !== "0x" && (
								<div>
									<div className="text-xs text-neutral-500 dark:text-neutral-400 mb-1">Decoded Data:</div>
									<div className="p-3 bg-neutral-100 dark:bg-neutral-900 rounded border border-neutral-500 dark:border-neutral-500">
										{depositBatchDecoded ? (
											<div className="space-y-2 text-xs">
												<div className="font-semibold text-neutral-700 dark:text-neutral-300">MultiSend (2 calls)</div>
												<div className="ml-2 space-y-1.5">
													<div>
														<span className="font-mono text-neutral-600 dark:text-neutral-400">1. approve(</span>
														<span className="font-mono text-neutral-900 dark:text-neutral-100">spender: {shortenAddress(depositBatchDecoded.approve.spender ?? "")}, amount: {depositBatchDecoded.approve.amount != null ? formatUnits(depositBatchDecoded.approve.amount, 6) : "N/A"}</span>
														<span className="font-mono text-neutral-600 dark:text-neutral-400">)</span>
													</div>
													<div>
														<span className="font-mono text-neutral-600 dark:text-neutral-400">2. deposit(</span>
														<span className="font-mono text-neutral-900 dark:text-neutral-100">amount: {depositBatchDecoded.deposit.amount != null ? formatUnits(depositBatchDecoded.deposit.amount, 6) : "N/A"}</span>
														<span className="font-mono text-neutral-600 dark:text-neutral-400">)</span>
													</div>
												</div>
											</div>
										) : (
											<div className="space-y-1.5">
												<div className="text-xs">
													<span className="font-semibold text-neutral-700 dark:text-neutral-300">Function:</span>
													<span className="ml-2 font-mono text-neutral-900 dark:text-neutral-100">
														{functionDisplayName}
													</span>
												</div>
												{Object.keys(params).length > 0 && (
													<div className="mt-2 space-y-1">
														<div className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">Parameters:</div>
														{Object.entries(params).map(([key, value]) => {
															const paramDef = functionDef?.params?.find(p => p.name === key);
															return (
																<div key={key} className="ml-2 text-xs">
																	<span className="font-mono text-neutral-600 dark:text-neutral-400">{key}:</span>
																	<span className="ml-2 font-mono text-neutral-900 dark:text-neutral-100">
																		{formatValue(value, paramDef?.type)}
																	</span>
																	{paramDef?.description && (
																		<span className="ml-2 text-neutral-500 dark:text-neutral-500 text-[10px]">
																			({paramDef.description})
																		</span>
																	)}
																</div>
															);
														})}
													</div>
												)}
											</div>
										)}
									</div>
								</div>
							)}
						</div>
					</div>

					{/* Signatures Status - Only show for sign/execute modes */}
					{mode !== "propose" && proposal && (
						<div>
							<h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-3">
								Signatures Status
							</h3>
							<div className="space-y-2">
								<div className="flex items-center justify-between py-2 border-b border-neutral-100 dark:border-neutral-500">
									<span className="text-sm text-neutral-500 dark:text-neutral-400">Current Signatures:</span>
									<span className={`text-sm font-semibold ${
										currentSignatures >= threshold
											? "text-green-600 dark:text-green-400"
											: "text-amber-600 dark:text-amber-400"
									}`}>
										{currentSignatures} / {threshold}
									</span>
								</div>
								<div className="space-y-1.5">
									{SAFE_CONFIG.SIGNERS.map((signer) => {
										const signature = proposal.signatures.find(
											(s) => s.signer.toLowerCase() === signer.toLowerCase()
										);
										const signed = !!signature;
										const isCurrentSigner = currentSigner?.toLowerCase() === signer.toLowerCase();
										
										return (
											<div
												key={signer}
												className={`flex items-center justify-between py-2 px-3 rounded ${
													signed
														? "bg-green-50 dark:bg-green-950/20 border border-green-200 dark:border-green-800"
														: "bg-neutral-100 dark:bg-neutral-900 border border-neutral-500 dark:border-neutral-500"
												}`}
											>
												<span className="text-xs font-mono text-neutral-700 dark:text-neutral-300">
													{shortenAddress(signer)}
													{isCurrentSigner && (
														<span className="ml-2 text-xs text-blue-600 dark:text-blue-400">
															(You)
														</span>
													)}
												</span>
												<span className={`text-xs font-medium ${
													signed
														? "text-green-700 dark:text-green-300"
														: "text-neutral-500 dark:text-neutral-400"
												}`}>
													{signed ? "✓ Signed" : "Pending"}
												</span>
											</div>
										);
									})}
								</div>
							</div>
						</div>
					)}

					{/* Error Display */}
					{error && (
						<div className="rounded-lg border border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-950/40 p-4">
							<div className="flex items-start gap-2">
								<span className="text-red-600 dark:text-red-400">❌</span>
								<div className="flex-1">
									<p className="text-sm font-medium text-red-800 dark:text-red-200">
										{error.includes("rejected") || error.includes("denied")
											? "Transaction Rejected"
											: "Transaction Failed"}
									</p>
									<p className="text-xs text-red-700 dark:text-red-300 mt-1">
										{error.includes("rejected") || error.includes("denied")
											? "You rejected the transaction in MetaMask. Please try again if you want to proceed."
											: error}
									</p>
									{error.includes("rejected") || error.includes("denied") && (
										<p className="text-xs text-red-600 dark:text-red-400 mt-2">
											💡 Tip: Compare the transaction details shown above with MetaMask to ensure they match before confirming.
										</p>
									)}
								</div>
							</div>
						</div>
					)}

					{/* Loading State - Waiting for MetaMask */}
					{showLoading && !error && (
						<div className="rounded-lg border border-blue-200 bg-blue-50 dark:border-blue-800 dark:bg-blue-950/40 p-4">
							<div className="flex items-start gap-3">
								<svg
									className="animate-spin h-5 w-5 text-blue-600 dark:text-blue-400"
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
								<div className="flex-1">
									<p className="text-sm font-medium text-blue-800 dark:text-blue-200">
										Waiting for MetaMask...
									</p>
									<p className="text-xs text-blue-700 dark:text-blue-300 mt-1">
										Please check your MetaMask popup and confirm the transaction. Compare the details shown here with MetaMask to ensure they match.
									</p>
								</div>
							</div>
						</div>
					)}

					{/* Execution Status */}
					{isExecuted && proposal?.executedTxHash && (
						<div className="rounded-lg border border-green-200 bg-green-50 dark:border-green-800 dark:bg-green-950/40 p-4">
							<div className="flex items-center gap-2">
								<span className="text-green-600 dark:text-green-400">✓</span>
								<div className="flex-1">
									<p className="text-sm font-medium text-green-800 dark:text-green-200">
										Transaction Executed
									</p>
									<a
										href={getExplorerTxUrl(CHAIN_ID, proposal.executedTxHash)}
										target="_blank"
										rel="noreferrer"
										className="text-xs text-green-700 dark:text-green-300 underline mt-1 block"
									>
										View on Etherscan: {shortenAddress(proposal.executedTxHash)}
									</a>
								</div>
							</div>
						</div>
					)}
				</div>

				{/* Footer Actions */}
				<div className="sticky bottom-0 bg-neutral-100 dark:bg-neutral-900 border-t border-neutral-500 dark:border-neutral-500 px-6 py-4 flex items-center justify-end gap-3">
					<button
						onClick={onClose}
						disabled={showLoading}
						className="px-4 py-2 text-sm font-medium text-neutral-700 dark:text-neutral-300 bg-neutral-100 dark:bg-neutral-900 border border-neutral-500 dark:border-neutral-500 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
					>
						{showLoading ? "Processing..." : "Cancel"}
					</button>
					<button
						onClick={async () => {
							if (showLoading) return;
							setIsProcessing(true);
							setLocalError(null);
							try {
								await onConfirm(note || undefined);
								// Don't close modal here - let parent component handle it after success
								// Reset processing state after successful confirmation
								setIsProcessing(false);
							} catch (err) {
								const errorMessage = err instanceof Error ? err.message : "Transaction failed";
								console.error("[SafeTransactionModal] Confirm error:", err);
								setLocalError(errorMessage);
								setIsProcessing(false);
							}
						}}
						disabled={showLoading || (mode === "execute" && !canExecute)}
						className={`px-4 py-2 text-sm font-medium text-white rounded-lg disabled:opacity-50 disabled:cursor-not-allowed transition-colors ${
							mode === "propose"
								? "bg-blue-600 hover:bg-blue-700"
								: mode === "sign"
									? "bg-blue-600 hover:bg-blue-700"
									: "bg-green-600 hover:bg-green-700"
						}`}
					>
						{showLoading ? (
							<span className="flex items-center gap-2">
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
								{mode === "propose" ? "Proposing..." : mode === "sign" ? "Signing..." : "Executing..."}
							</span>
						) : (
							<>
								{mode === "propose" ? "Propose Transaction" : mode === "sign" ? "Sign Transaction" : "Execute Transaction"}
							</>
						)}
					</button>
				</div>
			</div>
		</div>
	);
}
