"use client";

import { useState, useMemo } from "react";
import type { FunctionDefinition } from "@/lib/tx-builder/types";
import { ParameterInput } from "./ParameterInput";
import { ContractStateDisplay } from "./ContractStateDisplay";
import { SafeTransactionModal } from "./SafeTransactionModal";
import { EOATransactionModal } from "./EOATransactionModal";
import { useTransactionCard } from "@/lib/hooks";
import { useSafeWallet } from "@/lib/hooks/useSafeWallet";
import { getTransactionModeSync } from "@/lib/tx-builder/mode-detection";
import { isSafeSigner, SAFE_CONFIG } from "@/lib/safe/config";
import { formatNumber } from "@/lib/format";
import { useActiveAccount } from "thirdweb/react";
import { encodeTransaction, prepareTransactionParams } from "@/lib/tx-builder/encoding";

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
	const [pendingNote, setPendingNote] = useState<string | undefined>();
	const account = useActiveAccount();
	const { isSafeConnected, safeAddress } = useSafeWallet();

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

	// Handle execute with modal for Safe transactions
	const handleExecuteWithModal = () => {
		if (requiresSafe && transactionMode === "safe") {
			// Show modal for Safe transactions
			setShowProposeModal(true);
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
				{/* Parameters */}
				{functionDef.params.length > 0 && (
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
						disabled={!isValid || isLoading || txStatus === "pending" || !canExecute}
						className={`w-full py-2 px-3 rounded-lg text-xs font-medium transition-colors ${
							isValid && !isLoading && txStatus !== "pending" && canExecute
								? requiresSafe && isSafeConnected
									? "bg-green-600 hover:bg-green-700 text-white"
									: "bg-blue-600 hover:bg-blue-700 text-white"
								: "bg-neutral-200 text-neutral-500 cursor-not-allowed dark:bg-neutral-800 dark:text-neutral-400"
						}`}
					>
						{isLoading || txStatus === "pending" ? (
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
							requiresSafe ? "Propose Transaction" : "Execute"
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
		</div>
	);
}
