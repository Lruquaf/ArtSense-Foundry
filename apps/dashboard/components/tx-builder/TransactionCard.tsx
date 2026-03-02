"use client";

import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import type { FunctionDefinition } from "@/lib/tx-builder/types";
import { ParameterInput } from "./ParameterInput";
import { ContractStateDisplay } from "./ContractStateDisplay";
import { SafeTransactionModal } from "./SafeTransactionModal";
import { EOATransactionModal } from "./EOATransactionModal";
import { useTransactionCard, useTransactionStatus } from "@/lib/hooks";
import { useBatchTxBuilder } from "@/lib/hooks/useBatchTxBuilder";
import { useSafeWallet } from "@/lib/hooks/useSafeWallet";
import { getTransactionModeSync } from "@/lib/tx-builder/mode-detection";
import { isSafeSigner, SAFE_CONFIG } from "@/lib/safe/config";
import { formatNumber } from "@/lib/format";
import { useActiveAccount } from "thirdweb/react";
import { encodeTransaction, prepareTransactionParams } from "@/lib/tx-builder/encoding";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";
import { validateParams } from "@/lib/tx-builder/validation";
import { generateBatchDescription } from "@/lib/tx-builder/description";
import { createAuditLog, updateAuditLog } from "@/lib/api";
import { BatchTransactionModal } from "./BatchTransactionModal";

/**
 * TransactionCard Component Props
 */
interface TransactionCardProps {
	/** Function definition for the transaction */
	functionDef: FunctionDefinition;
	/** Whether the card should be collapsed by default */
	defaultCollapsed?: boolean;
	/** Whether there is already a pending Safe proposal for this contract */
	hasPendingSafeProposal?: boolean;
}

const ETHERSCAN_BASE = "https://sepolia.etherscan.io";

function shortenAddress(address: string): string {
	if (!address) return "";
	if (address.length < 10) return address;
	return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

/**
 * TransactionCard Component
 * 
 * Displays a transaction card for executing owner functions on the ArtSenseV3 contract.
 * Supports both EOA (Externally Owned Account) and Safe multisig transaction modes.
 * 
 * Features:
 * - Automatic mode detection (EOA vs Safe)
 * - Visual differentiation for Safe-only functions (green border + badge)
 * - Parameter input validation
 * - Gas estimation
 * - Transaction execution with proper error handling
 * 
 * @param functionDef - Function definition containing name, params, and metadata
 * @param defaultCollapsed - Whether the card should start collapsed
 */
export function TransactionCard({
	functionDef,
	defaultCollapsed = false,
	hasPendingSafeProposal = false,
}: TransactionCardProps) {
	const [collapsed, setCollapsed] = useState(defaultCollapsed);
	const [showProposeModal, setShowProposeModal] = useState(false);
	const [showEOAModal, setShowEOAModal] = useState(false);
	const [showBatchModal, setShowBatchModal] = useState(false);
	const [pendingNote, setPendingNote] = useState<string | undefined>();
	const [batchMode, setBatchMode] = useState(false);
	const [batchRows, setBatchRows] = useState<Record<string, any>[]>([{}]);
	const [batchPayProceedsOnchain, setBatchPayProceedsOnchain] = useState(true);
	const [batchTxHash, setBatchTxHash] = useState<string | null>(null);
	const [batchTxStatus, setBatchTxStatus] = useState<"idle" | "pending" | "success" | "error">("idle");
	const [batchError, setBatchError] = useState<string | null>(null);
	const [batchAuditLogId, setBatchAuditLogId] = useState<string | null>(null);
	const batchAuditLogSyncedRef = useRef(false);
	const account = useActiveAccount();
	const { isSafeConnected, safeAddress } = useSafeWallet();
	const { sendBatchTransaction, isLoading: isBatchLoading, error: batchTxBuilderError } = useBatchTxBuilder();
	const { status: batchReceiptStatus } = useTransactionStatus(batchTxHash);
	const { selectedContract } = useSelectedContract();

	// Determine if function requires Safe
	const requiresSafe = functionDef.requiresSafe ?? false;
	
	// Check if connected address is a Safe signer
	const isSafeSignerConnected = useMemo(() => {
		return account?.address ? isSafeSigner(account.address) : false;
	}, [account?.address]);
	
	// Detect transaction mode synchronously for UI
	const transactionMode = useMemo(
		() => getTransactionModeSync(functionDef.name, account?.address, isSafeConnected, isSafeSignerConnected),
		[functionDef.name, account?.address, isSafeConnected, isSafeSignerConnected]
	);

	// Check if transaction can be executed
	const canExecute = useMemo(() => {
		if (requiresSafe) {
			// Safe-required functions: can execute if Safe signer/Safe wallet connected
			// and there is no other pending Safe proposal for this contract.
			if (hasPendingSafeProposal) return false;
			return isSafeSignerConnected || isSafeConnected;
		}
		// Other functions: always executable
		return true;
	}, [requiresSafe, isSafeSignerConnected, isSafeConnected, hasPendingSafeProposal]);

	// Use custom hook for all state and logic
	const {
		params,
		errors,
		txHash,
		txStatus,
		txError,
		gasEstimate,
		isEstimatingGas,
		gasError,
		isValid,
		isLoading,
		handleParamChange,
		handleExecute,
		handleRetry,
	} = useTransactionCard(functionDef, transactionMode);

	// Prepare transaction data for modal (for propose mode)
	const transactionData = useMemo(() => {
		if (!isValid || Object.keys(params).length === 0) return "0x";
		try {
			const preparedParams = prepareTransactionParams(functionDef.name, params);
			return encodeTransaction(functionDef.name, preparedParams);
		} catch {
			return "0x";
		}
	}, [functionDef.name, params, isValid]);

	const supportsBatchMode = functionDef.supportsBatchMode ?? false;
	const isPayProceeds = functionDef.name === "payProceeds";

	const buildBatchParamRows = useCallback((): Record<string, any>[] => {
		if (isPayProceeds) {
			return batchRows
				.filter((r) => r.tokenId !== undefined && r.tokenId !== "")
				.map((r) => ({ tokenId: r.tokenId, isOnchain: batchPayProceedsOnchain }));
		}
		return batchRows.filter((row) =>
			functionDef.params.every((p) => {
				const v = row[p.name];
				return v !== undefined && v !== "";
			})
		);
	}, [batchRows, isPayProceeds, batchPayProceedsOnchain, functionDef.params]);

	const isBatchValid = useMemo(() => {
		if (!supportsBatchMode || !batchMode) return false;
		const rows = buildBatchParamRows();
		if (rows.length === 0) return false;
		for (const row of rows) {
			const validation = validateParams(functionDef.params, isPayProceeds ? { ...row, isOnchain: batchPayProceedsOnchain } : row);
			if (!validation.valid) return false;
		}
		return true;
	}, [supportsBatchMode, batchMode, buildBatchParamRows, functionDef.params, isPayProceeds, batchPayProceedsOnchain]);

	const handleAddBatchRow = useCallback(() => {
		setBatchRows((prev) => [...prev, {}]);
	}, []);

	const handleRemoveBatchRow = useCallback((index: number) => {
		setBatchRows((prev) => prev.filter((_, i) => i !== index));
	}, []);

	const handleBatchRowChange = useCallback((index: number, paramName: string, value: any) => {
		setBatchRows((prev) => {
			const next = [...prev];
			next[index] = { ...next[index], [paramName]: value };
			return next;
		});
	}, []);

	const handleExecuteBatch = useCallback(async (note?: string) => {
		const paramRows = buildBatchParamRows();
		if (paramRows.length === 0) {
			setBatchError("En az bir geçerli satır ekleyin");
			return;
		}
		if (!selectedContract?.address || !account?.address) {
			setBatchError("Kontrat seçili veya cüzdan bağlı değil");
			return;
		}
		setBatchError(null);
		setBatchTxStatus("pending");
		setBatchAuditLogId(null);

		const description = generateBatchDescription(functionDef.name, paramRows);
		const auditPayload = {
			contractAddress: selectedContract.address,
			contractName: selectedContract.name ?? undefined,
			contractSymbol: selectedContract.symbol ?? undefined,
			functionName: functionDef.name,
			params: { batch: true, itemCount: paramRows.length, items: paramRows } as Record<string, unknown>,
			description,
			note,
			mode: "eoa" as const,
			fromAddress: account.address,
			status: "pending" as const,
		};

		let auditLogId: string | null = null;
		try {
			const auditRes = await createAuditLog(auditPayload);
			auditLogId = auditRes?.id ?? null;
			if (auditLogId) setBatchAuditLogId(auditLogId);
			if (typeof window !== "undefined") {
				window.dispatchEvent(new CustomEvent("audit_log_updated"));
			}

			const hash = await sendBatchTransaction(functionDef, paramRows);
			setBatchTxHash(hash);
			if (auditLogId) {
				await updateAuditLog(auditLogId, { transactionHash: hash });
				if (typeof window !== "undefined") {
					window.dispatchEvent(new CustomEvent("audit_log_updated"));
				}
			}
			setShowBatchModal(false);
			setBatchRows([{}]);
		} catch (err) {
			setBatchTxStatus("error");
			setBatchError(err instanceof Error ? err.message : "Batch failed");
			if (auditLogId) {
				updateAuditLog(auditLogId, { status: "fail" }).catch(() => {});
				if (typeof window !== "undefined") {
					window.dispatchEvent(new CustomEvent("audit_log_updated"));
				}
			}
			return;
		}

		// Keep status "pending" until receipt is in; effect below will set success/error
		setBatchTxStatus("pending");
	}, [buildBatchParamRows, functionDef, sendBatchTransaction, selectedContract, account?.address]);

	// Sync batch tx receipt status to audit log and local batch status (once per batch)
	useEffect(() => {
		if (!batchTxHash) {
			batchAuditLogSyncedRef.current = false;
			return;
		}
		if (!batchAuditLogId || (batchReceiptStatus !== "success" && batchReceiptStatus !== "error")) {
			return;
		}
		if (batchAuditLogSyncedRef.current) return;
		batchAuditLogSyncedRef.current = true;
		const newStatus = batchReceiptStatus === "success" ? "success" : "fail";
		setBatchTxStatus(batchReceiptStatus === "success" ? "success" : "error");
		updateAuditLog(batchAuditLogId, { status: newStatus })
			.catch((e) => console.warn("[TransactionCard] Failed to update batch audit log", e))
			.finally(() => {
				if (typeof window !== "undefined") {
					window.dispatchEvent(new CustomEvent("audit_log_updated"));
				}
			});
	}, [batchTxHash, batchAuditLogId, batchReceiptStatus]);

	// Handle execute with modal for Safe transactions
	const handleExecuteWithModal = () => {
		if (requiresSafe && transactionMode === "safe") {
			// Show modal for Safe transactions
			setShowProposeModal(true);
		} else if (supportsBatchMode && batchMode) {
			// Batch mode: open batch confirm modal
			setShowBatchModal(true);
		} else {
			// EOA işlemlerinde önce onay + not modal'ı aç
			setShowEOAModal(true);
		}
	};

	// Handle Safe modal confirm - keep modal open during MetaMask interaction
	const handleModalConfirm = async (note?: string) => {
		try {
			setPendingNote(note);
			// Execute transaction - this will trigger MetaMask popup
			// Modal stays open during this process
			await handleExecute({ note });
			// Close modal after successful execution
			setShowProposeModal(false);
		} catch (error) {
			// Keep modal open on error - error will be shown in modal
			// Error is already captured by handleExecute and set in errors._general
			// Modal will display it via the error prop
			console.error("[TransactionCard] Modal confirm error:", error);
			// Don't close modal so user can see the error
		}
	};

	return (
		<div className={`rounded-xl border-2 bg-white hover:shadow-md transition-all duration-200 dark:bg-neutral-950 ${
			requiresSafe
				? "border-green-500 bg-green-50/50 dark:bg-green-950/20 dark:border-green-500"
				: supportsBatchMode
					? "border-yellow-400 bg-yellow-50/30 dark:bg-yellow-950/10 dark:border-yellow-500"
					: "border-neutral-200 dark:border-neutral-800"
		} ${collapsed ? "p-2" : "p-3"}`}>
			{/* Function Header - Collapsible */}
			<div
				className="cursor-pointer"
				onClick={() => setCollapsed(!collapsed)}
			>
				<div className="flex items-center justify-between">
					<div className="flex-1">
						<h3 className="font-semibold text-sm text-neutral-900 dark:text-neutral-100">
							{functionDef.name}
						</h3>
						{!collapsed && (
							<p className="text-xs text-neutral-600 mt-0.5 dark:text-neutral-400 line-clamp-1">
								{functionDef.description}
							</p>
						)}
					</div>
					<span className="text-xs text-neutral-500 dark:text-neutral-400 ml-2">
						{collapsed ? "▼" : "▲"}
					</span>
				</div>
			</div>

			{/* Parameters and Controls - Collapsible */}
			{!collapsed && (
				<div className="mt-2">
				{/* Batch mode toggle - only for functions that support it */}
				{supportsBatchMode && !requiresSafe && (
					<div className="mb-3 flex items-center justify-between rounded-lg border border-neutral-200 dark:border-neutral-700 p-2 bg-neutral-50 dark:bg-neutral-900/50">
						<span className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
							Batch mode (EIP-5792 / 7702)
						</span>
						<button
							type="button"
							role="switch"
							aria-checked={batchMode}
							onClick={() => {
								setBatchMode((v) => !v);
								if (!batchMode) setBatchRows([{}]);
								setBatchTxHash(null);
								setBatchTxStatus("idle");
								setBatchError(null);
							}}
							className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ${
								batchMode ? "bg-blue-600" : "bg-neutral-300 dark:bg-neutral-600"
							}`}
						>
							<span
								className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition ${
									batchMode ? "translate-x-4" : "translate-x-0.5"
								}`}
							/>
						</button>
					</div>
				)}

				{/* Single mode: parameters */}
				{!batchMode && functionDef.params.length > 0 && (
					<div className="space-y-1.5 mb-2">
						{functionDef.params.map((param) => (
							<div key={param.name}>
								<label className="block text-xs font-medium mb-0.5 text-neutral-700 dark:text-neutral-300">
									{param.name}{" "}
									<span className="text-neutral-500 dark:text-neutral-500">
										({param.type})
									</span>
								</label>
								<ParameterInput
									param={param}
									value={params[param.name]}
									onChange={(value) => handleParamChange(param.name, value)}
									error={errors[param.name]}
								/>
								{param.description && (
									<p className="text-xs text-neutral-500 mt-0.5 dark:text-neutral-500 line-clamp-1">
										{param.description}
									</p>
								)}
							</div>
						))}
					</div>
				)}

				{/* Batch mode: multiple rows */}
				{batchMode && supportsBatchMode && (
					<div className="mb-3 space-y-2">
						{isPayProceeds && (
							<div className="flex items-center gap-2 rounded-lg border border-neutral-200 dark:border-neutral-700 p-2">
								<label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
									Ödeme türü (tüm satırlar):
								</label>
								<button
									type="button"
									onClick={() => setBatchPayProceedsOnchain((v) => !v)}
									className={`text-xs px-2 py-1 rounded ${batchPayProceedsOnchain ? "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200" : "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400"}`}
								>
									{batchPayProceedsOnchain ? "On-chain" : "Off-chain"}
								</button>
							</div>
						)}
						<div className="space-y-2 max-h-48 overflow-y-auto">
							{batchRows.map((row, index) => (
								<div key={index} className="flex gap-2 items-start rounded-lg border border-neutral-200 dark:border-neutral-700 p-2 bg-white dark:bg-neutral-900">
									<div className="flex-1 grid grid-cols-1 gap-1.5 min-w-0">
										{(isPayProceeds ? functionDef.params.filter((p) => p.name === "tokenId") : functionDef.params).map((param) => (
											<div key={param.name}>
												<label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400">
													{param.name}
												</label>
												<ParameterInput
													param={param}
													value={row[param.name]}
													onChange={(value) => handleBatchRowChange(index, param.name, value)}
													error={undefined}
												/>
											</div>
										))}
									</div>
									<button
										type="button"
										onClick={() => handleRemoveBatchRow(index)}
										disabled={batchRows.length <= 1}
										className="mt-5 p-1.5 rounded text-neutral-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-40 disabled:cursor-not-allowed"
										aria-label="Remove row"
									>
										<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
									</button>
								</div>
							))}
						</div>
						<button
							type="button"
							onClick={handleAddBatchRow}
							className="w-full py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 border border-dashed border-blue-300 dark:border-blue-700 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-950/30"
						>
							+ Add row
						</button>
						{(batchError || batchTxBuilderError) && (batchTxStatus === "error" || batchTxBuilderError) && (
							<div className="text-xs text-red-600 dark:text-red-400">
								{batchError || batchTxBuilderError}
							</div>
						)}
						{batchTxStatus === "success" && batchTxHash && (
							<div className="text-xs text-green-600 dark:text-green-400">
								✅ Batch executed.{" "}
								<a href={`${ETHERSCAN_BASE}/tx/${batchTxHash}`} target="_blank" rel="noreferrer" className="underline">
									View tx
								</a>
							</div>
						)}
					</div>
				)}

				{/* Contract State Display */}
				<ContractStateDisplay functionDef={functionDef} />

				{/* Warnings */}
				{functionDef.requiresApproval && (
					<div className="mb-2 rounded-lg p-2 bg-yellow-50 border border-yellow-200 text-xs dark:bg-yellow-900/20 dark:border-yellow-800">
						⚠️ Requires ERC20 approval
					</div>
				)}

				{/* Safe Wallet Requirement / Pending Proposal Warning */}
				{requiresSafe && !canExecute && (
					<div className="mb-2 rounded-lg p-2 bg-amber-50 border border-amber-200 text-xs text-amber-800 dark:bg-amber-900/20 dark:border-amber-800 dark:text-amber-200">
						{hasPendingSafeProposal
							? "⚠️ There is already a pending Safe proposal for this contract. Please execute or cancel the existing proposal before creating a new one."
							: "⚠️ Safe wallet connection required. Please connect a Safe signer wallet or the Safe wallet itself to execute this transaction."}
					</div>
				)}


				{/* Gas Estimate */}
				{isEstimatingGas && (
					<div className="mb-2 text-xs text-neutral-500 dark:text-neutral-400">
						<strong>Gas:</strong> Estimating...
					</div>
				)}
				{gasEstimate && !isEstimatingGas && (
					<div className="mb-2 text-xs text-neutral-600 dark:text-neutral-400">
						<strong>Gas:</strong> ~{formatNumber(gasEstimate.toString())}
					</div>
				)}
				{gasError && !isEstimatingGas && (
					<div className="mb-2 text-xs text-amber-600 dark:text-amber-400">
						⚠️ Gas estimation unavailable
					</div>
				)}

				{/* Error Display */}
				{(txError || errors._general) && txStatus === "error" && (
					<div className={`mb-2 p-1.5 rounded text-xs ${
						requiresSafe && transactionMode === "safe"
							? "bg-red-50 border border-red-200 text-red-800 dark:bg-red-900/20 dark:border-red-800 dark:text-red-200"
							: "bg-red-50 border border-red-200 text-red-800 dark:bg-red-900/20 dark:border-red-800 dark:text-red-200"
					}`}>
						<div className="flex items-start gap-1.5">
							<span>❌</span>
							<div className="flex-1">
								{requiresSafe && transactionMode === "safe" ? (
									<>
										<div className="font-medium mb-0.5">Safe Transaction Failed</div>
										<div>{txError || errors._general}</div>
										<div className="text-xs mt-1 opacity-75">
											The transaction proposal could not be created. Please check your Safe configuration and try again.
										</div>
									</>
								) : (
									<>
										<div className="font-medium mb-0.5">Transaction Failed</div>
										<div>{txError || errors._general}</div>
									</>
								)}
							</div>
						</div>
					</div>
				)}

				{/* Execute/Retry Button */}
				{txStatus === "error" ? (
					<div className="space-y-2">
						{txError && (
							<div className="rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-800 dark:bg-red-950/40 dark:border-red-800 dark:text-red-200">
								<strong>Error:</strong> {txError}
							</div>
						)}
						<button
							onClick={handleRetry}
							disabled={isLoading || isEstimatingGas}
							className="w-full py-2 px-3 rounded-lg text-xs font-medium transition-colors bg-red-600 hover:bg-red-700 text-white disabled:bg-neutral-200 disabled:text-neutral-500 disabled:cursor-not-allowed dark:bg-red-500 dark:hover:bg-red-600 dark:disabled:bg-neutral-800 dark:disabled:text-neutral-400"
						>
							{isLoading ? (
								<span className="flex items-center justify-center gap-1">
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
									Retrying...
								</span>
							) : (
								<span className="flex items-center justify-center gap-1">
									🔄 Retry Transaction
								</span>
							)}
						</button>
					</div>
				) : (
					<button
						onClick={handleExecuteWithModal}
						disabled={
							batchMode
								? !isBatchValid || isBatchLoading || batchTxStatus === "pending" || !canExecute
								: !isValid || isLoading || txStatus === "pending" || !canExecute
						}
						className={`w-full py-2 px-3 rounded-lg text-xs font-medium transition-colors ${
							(batchMode ? isBatchValid && !isBatchLoading && batchTxStatus !== "pending" && canExecute : isValid && !isLoading && txStatus !== "pending" && canExecute)
								? requiresSafe && isSafeConnected
									? "bg-green-600 hover:bg-green-700 text-white"
									: "bg-blue-600 hover:bg-blue-700 text-white"
								: "bg-neutral-200 text-neutral-500 cursor-not-allowed dark:bg-neutral-800 dark:text-neutral-400"
						}`}
					>
						{isBatchLoading || (batchMode && batchTxStatus === "pending") ? (
							<span className="flex items-center justify-center gap-1.5">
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
								Executing batch...
							</span>
						) : !batchMode && (isLoading || txStatus === "pending") ? (
							<span className="flex items-center justify-center gap-1.5">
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
								{requiresSafe && transactionMode === "safe" ? "Proposing..." : "Executing..."}
							</span>
						) : txStatus === "success" ? (
							<span className="flex items-center justify-center gap-1.5">
								✅ {requiresSafe && transactionMode === "safe" ? "Proposed!" : "Success!"}
								{txHash && requiresSafe && transactionMode === "safe" ? (
									<span className="text-xs opacity-90">(Safe TX: {shortenAddress(txHash)})</span>
								) : txHash ? (
									<a
										href={`${ETHERSCAN_BASE}/tx/${txHash}`}
										target="_blank"
										rel="noreferrer"
										className="underline opacity-90 hover:opacity-100"
										onClick={(e) => e.stopPropagation()}
									>
										View
									</a>
								) : null}
							</span>
						) : (
							requiresSafe ? "Propose Transaction" : batchMode ? `Execute batch (${buildBatchParamRows().length} items)` : "Execute"
						)}
					</button>
				)}

				{/* Transaction Hash / Success Message - Only for Safe-required functions */}
				{txHash && txStatus === "success" && requiresSafe && transactionMode === "safe" && (
					<div className="mt-2 rounded-lg border border-green-200 bg-green-50 p-2 text-xs dark:border-green-800 dark:bg-green-950/40">
						<div className="space-y-1">
							<div className="font-medium text-green-800 dark:text-green-200">
								✓ Transaction Proposed Successfully
							</div>
							<div className="text-green-700 dark:text-green-300">
								Waiting for {SAFE_CONFIG.THRESHOLD - 1} more signature(s) before execution.
							</div>
							<div className="flex items-center gap-2 pt-1">
								<span className="text-green-600 dark:text-green-400">Safe TX:</span>
								<a
									href={`https://app.safe.global/home?safe=sep:${safeAddress || ""}`}
									target="_blank"
									rel="noreferrer"
									className="font-mono text-green-600 underline hover:text-green-800 dark:text-green-400 dark:hover:text-green-200"
								>
									{shortenAddress(txHash)}
								</a>
							</div>
						</div>
					</div>
				)}
				</div>
			)}

			{/* Safe Transaction Propose Modal */}
			{requiresSafe && transactionMode === "safe" && (
				<SafeTransactionModal
					isOpen={showProposeModal}
					onClose={() => {
						if (!isLoading) {
							setShowProposeModal(false);
						}
					}}
					onConfirm={handleModalConfirm}
					isLoading={isLoading}
					mode="propose"
					currentSigner={account?.address}
					functionDef={functionDef}
					params={params}
					data={transactionData}
					error={txError || errors._general}
				/>
			)}

			{/* EOA Transaction Modal */}
			{showEOAModal && (
				<EOATransactionModal
					isOpen={true}
					onClose={() => {
						if (!isLoading) {
							setShowEOAModal(false);
							setPendingNote(undefined);
						}
					}}
					functionDef={functionDef}
					params={params}
					isLoading={isLoading}
					error={txError || errors._general}
					onConfirm={async (note) => {
						try {
							setPendingNote(note);
							await handleExecute({ note });
							setShowEOAModal(false);
						} catch (error) {
							// Hata zaten hook tarafından set ediliyor; modal açık kalmaya devam
							console.error("[TransactionCard] EOA modal confirm error:", error);
						}
					}}
				/>
			)}

			{/* Batch confirmation modal (audit log + note) */}
			{showBatchModal && (
				<BatchTransactionModal
					isOpen={true}
					onClose={() => {
						if (!isBatchLoading) {
							setShowBatchModal(false);
							setBatchError(null);
						}
					}}
					functionDef={functionDef}
					paramRows={buildBatchParamRows()}
					isLoading={isBatchLoading}
					error={batchError}
					onConfirm={async (note) => {
						try {
							await handleExecuteBatch(note);
						} catch (e) {
							console.error("[TransactionCard] Batch confirm error:", e);
						}
					}}
				/>
			)}
		</div>
	);
}
