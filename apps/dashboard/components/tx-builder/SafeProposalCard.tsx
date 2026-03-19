"use client";

import { useState } from "react";
import type { SafeProposal } from "@/lib/hooks/useSafeProposals";
import { SAFE_CONFIG, getSafeAddress } from "@/lib/safe/config";
import { SafeTransactionModal } from "./SafeTransactionModal";
import { ContractLabel } from "../ContractLabel";
import { generateRoleBatchDescription } from "@/lib/tx-builder/description";
import { FUNCTION_DEFINITIONS } from "@/lib/tx-builder/functions";
import type { OwnerFunction } from "@/lib/tx-builder/types";
import { formatToken, formatBps } from "@/lib/format";
import { getExplorerTxUrl } from "@/lib/config/explorer";
import { SAFE_APP_BASE, getSafeAppUrl } from "@/lib/safe/config";
import { useResolveAddress } from "@/lib/context/AddressBookContext";

function shortenAddress(address: string): string {
	if (!address) return "";
	if (address.length < 10) return address;
	return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function formatTimeAgo(dateString: string | null): string {
	if (!dateString) return "";
	try {
		const date = new Date(dateString);
		const now = new Date();
		const diffMs = now.getTime() - date.getTime();
		const diffMins = Math.floor(diffMs / 60000);
		const diffHours = Math.floor(diffMs / 3600000);
		const diffDays = Math.floor(diffMs / 86400000);

		if (diffMins < 1) return "just now";
		if (diffMins < 60) return `${diffMins}m ago`;
		if (diffHours < 24) return `${diffHours}h ago`;
		if (diffDays < 7) return `${diffDays}d ago`;
		return date.toLocaleDateString();
	} catch {
		return "";
	}
}

/** G-2: Param değerlerini okunabilir formatta göster (token amount, dueDate, refundFeeBps) */
function formatProposalParamValue(
	functionName: string,
	key: string,
	value: unknown,
	symbol?: string
): string {
	if (value === null || value === undefined) return "-";
	const functionDef = FUNCTION_DEFINITIONS[functionName as OwnerFunction];
	const param = functionDef?.params?.find((p) => p.name === key);
	if (param?.tokenAmount) {
		try {
			const v = typeof value === "string" ? BigInt(value) : typeof value === "bigint" ? value : undefined;
			if (v !== undefined) return formatToken(v, 6, symbol, 4);
		} catch {
			// fall through to String(value)
		}
	}
	if (key === "dueDate") {
		try {
			const ts = typeof value === "bigint" ? Number(value) : typeof value === "string" ? Number(value) : NaN;
			if (!Number.isNaN(ts)) return new Date(ts * 1000).toLocaleString();
		} catch {
			// fall through
		}
	}
	if (key === "refundFeeBps") {
		try {
			const v = typeof value === "string" ? BigInt(value) : typeof value === "bigint" ? value : undefined;
			if (v !== undefined) return formatBps(v);
		} catch {
			// fall through
		}
	}
	if (typeof value === "string" && value.startsWith("0x") && value.length === 42) {
		return shortenAddress(value);
	}
	return String(value);
}

/**
 * SafeProposalCard Component Props
 */
interface SafeProposalCardProps {
	/** Safe proposal data */
	proposal: SafeProposal;
	/** Currently connected signer address */
	currentSigner: string | undefined;
	/** Callback when sign is confirmed (note is optional) */
	onSign?: (note?: string) => Promise<void> | void;
	/**
	 * Callback when execute is confirmed.
	 * hasSigned: whether current signer has already signed.
	 * note: optional explanation/note.
	 */
	onExecute?: (hasSigned?: boolean, note?: string) => Promise<void> | void;
	/** Callback when delete is confirmed (own proposal only, with optional note) */
	onDelete?: (note?: string) => Promise<void> | void;
	/** Callback when reject is confirmed (someone else's proposal: cancellation tx, with optional note) */
	onReject?: (note?: string) => Promise<void> | void;
	/** Whether signing is in progress */
	isSigning?: boolean;
	/** Whether execution is in progress */
	isExecuting?: boolean;
	/** Whether delete is in progress */
	isDeleting?: boolean;
	/** Whether reject (propose cancellation) is in progress */
	isRejecting?: boolean;
	/** On-chain transaction hash after successful execution */
	executedTxHash?: string | null;
	/** Sign error message */
	signError?: string | null;
	/** Execute error message */
	executeError?: string | null;
	/** Delete error message */
	deleteError?: string | null;
	/** Reject error message */
	rejectError?: string | null;
	/** G-1: Bağlı cüzdan Safe owner listesinde mi? (useSafeSignerGuard sonucu; undefined = yükleniyor, env fallback) */
	isCurrentSignerSafeOwner?: boolean | undefined;
}

/**
 * SafeProposalCard Component
 * 
 * Displays a Safe multisig transaction proposal card with:
 * - Function name and parameters
 * - Signature status (X/Y signatures)
 * - Signer status indicators
 * - Sign/Execute action buttons
 * - Links to Safe app and Etherscan
 * 
 * @param proposal - Safe proposal data
 * @param currentSigner - Currently connected signer address
 * @param onSign - Callback for signing the transaction
 * @param onExecute - Callback for executing the transaction
 * @param isSigning - Whether signing is in progress
 * @param isExecuting - Whether execution is in progress
 * @param executedTxHash - On-chain transaction hash after execution
 */
export function SafeProposalCard({
	proposal,
	currentSigner,
	onSign,
	onExecute,
	onDelete,
	onReject,
	isSigning = false,
	isExecuting = false,
	isDeleting = false,
	isRejecting = false,
	executedTxHash = null,
	signError = null,
	executeError = null,
	deleteError = null,
	rejectError = null,
	isCurrentSignerSafeOwner,
}: SafeProposalCardProps) {
	const resolveAddress = useResolveAddress();
	const [showSignModal, setShowSignModal] = useState(false);
	const [showExecuteModal, setShowExecuteModal] = useState(false);
	const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
	const [showRejectConfirm, setShowRejectConfirm] = useState(false);

	const hasSigned = proposal.signatures.some(
		(sig) =>
			sig.signer.toLowerCase() === (currentSigner ?? "").toLowerCase()
	);
	const isOwnProposal =
		!!currentSigner &&
		!!proposal.proposer &&
		proposal.proposer.toLowerCase() === currentSigner.toLowerCase();
	// G-1: Gerçek Safe owner listesinden kontrol; API yoksa env SIGNERS fallback
	const isSignerAllowed =
		isCurrentSignerSafeOwner ??
		(currentSigner
			? SAFE_CONFIG.SIGNERS.some(
					(s) => s.toLowerCase() === currentSigner.toLowerCase()
				)
			: false);

	const canSign =
		currentSigner &&
		!hasSigned &&
		!proposal.canExecute &&
		isSignerAllowed;
	// Safe executes in nonce order: only the proposal whose nonce matches Safe's current nonce can be executed.
	// Any of the signers can click Execute; if they haven't signed yet, backend does sign+execute.
	const canExecute =
		proposal.canExecute &&
		proposal.isNextInLine &&
		currentSigner &&
		isSignerAllowed;
	const hasEnoughSignaturesButNotNext =
		proposal.canExecute && !proposal.isNextInLine;
	const canReject =
		!isOwnProposal &&
		currentSigner &&
		!proposal.canExecute &&
		isSignerAllowed;

	const displayName =
		proposal.isBatch && proposal.contractCount && proposal.functionName
			? generateRoleBatchDescription(proposal.functionName, proposal.contractCount)
			: (proposal.functionName ?? "Unknown");
	// K-2: Threshold proposal'dan (API); yoksa env fallback
	const threshold = proposal.threshold ?? SAFE_CONFIG.THRESHOLD;
	const isExecuted = !!executedTxHash;

	const handleSignClick = () => {
		setShowSignModal(true);
	};

	const handleExecuteClick = () => {
		setShowExecuteModal(true);
	};

	const handleSignConfirm = async (note?: string) => {
		if (onSign) {
			try {
				// Keep modal open while waiting for MetaMask
				// onSign will trigger MetaMask popup
				await onSign(note);
				// Close modal after successful sign
				// Note: onSign may throw, in which case modal stays open
				setShowSignModal(false);
			} catch (error) {
				// Keep modal open on error - error is handled by useSafeTransaction hook
				// Modal will show error state via signError prop
				// Don't close modal so user can see the error
				console.error("[SafeProposalCard] Sign confirm error:", error);
			}
		}
	};

	const handleExecuteConfirm = async (note?: string) => {
		if (onExecute) {
			try {
				// Keep modal open while waiting for MetaMask. Pass hasSigned so backend can sign+execute if needed.
				await onExecute(hasSigned, note);
				// Close modal after successful execution
				// Note: onExecute may throw, in which case modal stays open
				setShowExecuteModal(false);
			} catch (error) {
				// Keep modal open on error - error is handled by useSafeTransaction hook
				// Modal will show error state via executeError prop
				// Don't close modal so user can see the error
				console.error("[SafeProposalCard] Execute confirm error:", error);
			}
		}
	};

	const handleDeleteClick = () => setShowDeleteConfirm(true);
	const handleDeleteConfirm = async (note?: string) => {
		if (onDelete) {
			try {
				await onDelete(note);
				setShowDeleteConfirm(false);
			} catch (error) {
				console.error("[SafeProposalCard] Delete error:", error);
				// Keep dialog open so user sees error via deleteError prop
			}
		}
	};

	const handleRejectClick = () => setShowRejectConfirm(true);
	const handleRejectConfirm = async (note?: string) => {
		if (onReject) {
			try {
				await onReject(note);
				setShowRejectConfirm(false);
			} catch (error) {
				console.error("[SafeProposalCard] Reject error:", error);
			}
		}
	};

	return (
		<div className="rounded-lg border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-950 h-full flex flex-col">
			<div className="mb-2 flex items-start justify-between gap-2">
				<div className="flex-1 min-w-0">
					<h3 className="font-semibold text-xs text-neutral-900 dark:text-neutral-100 truncate">
						{displayName}
					</h3>
					{/* Contract info: summary for batch, detail for single contract */}
					{proposal.to && (
						<div className="mt-1">
							{proposal.isBatch && proposal.contractCount ? (
								<div className="text-xs text-neutral-600 dark:text-neutral-400">
									<span className="font-medium">Batch:</span>{" "}
									{proposal.contractCount} contracts
								</div>
							) : (
								<ContractLabel
									address={proposal.to as `0x${string}`}
									name={proposal.contractName ?? undefined}
									symbol={proposal.contractSymbol ?? undefined}
								/>
							)}
						</div>
					)}
					<div className="mt-0.5 flex items-center gap-2 flex-wrap">
						<span className="text-xs text-neutral-500 dark:text-neutral-400">
							Nonce {proposal.nonce}
						</span>
						{proposal.isNextInLine && (
							<span className="rounded bg-green-100 px-1.5 py-0.5 text-xs font-medium text-green-800 dark:bg-green-900/40 dark:text-green-300">
								Next in line
							</span>
						)}
						{proposal.submissionDate && (
							<span className="text-xs text-neutral-500 dark:text-neutral-400">
								• {formatTimeAgo(proposal.submissionDate)}
							</span>
						)}
					</div>
				</div>
				<span
					className={`rounded px-1.5 py-0.5 text-xs font-medium whitespace-nowrap flex-shrink-0 ${
						isExecuted
							? "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200"
							: proposal.canExecute
								? "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200"
								: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"
					}`}
				>
					{isExecuted
						? "Executed"
						: `${proposal.signatures.length}/${threshold}`}
				</span>
			</div>

			{/* Execution Success Message */}
			{isExecuted && executedTxHash && (
				<div className="mb-2 rounded border border-green-200 bg-green-50 p-2 dark:border-green-800 dark:bg-green-950/40">
					<div className="flex items-center gap-1.5">
						<span className="text-xs font-medium text-green-800 dark:text-green-200">
							✓ Executed
						</span>
					</div>
					<div className="mt-1 flex items-center gap-1.5">
						<a
							href={getExplorerTxUrl(SAFE_CONFIG.CHAIN_ID, executedTxHash)}
							target="_blank"
							rel="noreferrer"
							className="font-mono text-xs text-green-600 underline hover:text-green-800 dark:text-green-400 dark:hover:text-green-200"
						>
							{shortenAddress(executedTxHash)}
						</a>
					</div>
				</div>
			)}

			{/* Params - Compact (G-2: token amount, dueDate, refundFeeBps formatlanır) */}
			{Object.keys(proposal.params).length > 0 && (
				<div className="mb-2 space-y-0.5 text-xs flex-1 min-h-0">
					{Object.entries(proposal.params).slice(0, 2).map(([key, value]) => (
						<div key={key} className="flex gap-1.5 truncate">
							<span className="font-mono text-neutral-500 dark:text-neutral-400 flex-shrink-0">
								{key}:
							</span>
							<span className="truncate text-neutral-700 dark:text-neutral-300 min-w-0">
								{formatProposalParamValue(
									proposal.functionName ?? "unknown",
									key,
									value,
									proposal.contractSymbol
								)}
							</span>
						</div>
					))}
					{Object.keys(proposal.params).length > 2 && (
						<div className="text-xs text-neutral-500 dark:text-neutral-400">
							+{Object.keys(proposal.params).length - 2} more
						</div>
					)}
				</div>
			)}

			{/* Signers - Compact */}
			<div className="mb-2">
				<div className="flex flex-wrap gap-1">
					{SAFE_CONFIG.SIGNERS.map((signer) => {
						const signature = proposal.signatures.find(
							(s) => s.signer.toLowerCase() === signer.toLowerCase()
						);
						const signed = !!signature;
						const signerLabel = resolveAddress(signer);
						return (
							<span
								key={signer}
								className={`rounded px-1.5 py-0.5 text-xs ${
									signed
										? "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200"
										: "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400"
								}`}
								title={`${signer}${signed && signature.signedAt ? ` · Signed ${formatTimeAgo(signature.signedAt)}` : ""}`}
							>
								{signerLabel} {signed && "✓"}
							</span>
						);
					})}
				</div>
			</div>

			{/* Delete / Reject errors */}
			{(deleteError || rejectError) && (
				<div className="mb-2 rounded border border-red-200 bg-red-50 px-2 py-1 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
					{deleteError ?? rejectError}
				</div>
			)}

			{/* Actions: Delete (own) / Reject (others) + Sign + Execute */}
			<div className="flex flex-wrap gap-1.5 mt-auto items-center">
				{!isExecuted && isOwnProposal && onDelete && (
					<button
						onClick={handleDeleteClick}
						disabled={isDeleting}
						className="rounded border border-red-300 bg-white px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors dark:border-red-700 dark:bg-transparent dark:text-red-300 dark:hover:bg-red-950/40"
						title="Remove this proposal from the queue (only proposer)"
					>
						{isDeleting ? (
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
								Deleting
							</span>
						) : (
							"Delete"
						)}
					</button>
				)}
				{!isExecuted && canReject && onReject && (
					<button
						onClick={handleRejectClick}
						disabled={isRejecting}
						className="rounded border border-amber-400 bg-white px-2 py-1 text-xs font-medium text-amber-700 hover:bg-amber-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors dark:border-amber-600 dark:bg-transparent dark:text-amber-300 dark:hover:bg-amber-950/40"
						title="Propose a cancellation for this proposal (same nonce); when executed it cancels this tx"
					>
						{isRejecting ? (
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
								Rejecting
							</span>
						) : (
							"Reject"
						)}
					</button>
				)}
				{!isExecuted && canSign && onSign && (
					<button
						onClick={handleSignClick}
						disabled={isSigning}
						className="rounded bg-blue-600 px-2 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex-1 min-w-0"
						title="Add your signature to reach threshold"
					>
						{isSigning ? (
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
								Signing
							</span>
						) : (
							"Sign"
						)}
					</button>
				)}
				{!isExecuted && (canExecute || hasEnoughSignaturesButNotNext) && onExecute && (
					<button
						onClick={handleExecuteClick}
						disabled={isExecuting || hasEnoughSignaturesButNotNext}
						className="rounded bg-green-600 px-2 py-1 text-xs font-medium text-white hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex-1 min-w-0 disabled:opacity-60"
						title={
							hasEnoughSignaturesButNotNext
								? "Execute in order: another proposal must be executed first (Safe uses nonce order)"
								: "Execute transaction on-chain (threshold reached)"
						}
					>
						{isExecuting ? (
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
								Executing
							</span>
						) : (
							hasEnoughSignaturesButNotNext ? "Execute (wait)" : "Execute"
						)}
					</button>
				)}
				{proposal.safeTxHash ? (
					<a
						href={getSafeAppUrl(getSafeAddress() ?? proposal.proposer ?? "", "transaction", `multisig_${getSafeAddress() ?? proposal.proposer}_${proposal.safeTxHash}`)}
						target="_blank"
						rel="noreferrer"
						className="rounded border border-neutral-300 px-2 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800 transition-colors"
					>
						Safe TX
					</a>
				) : (
					<a
						href={getSafeAppUrl(getSafeAddress() ?? proposal.proposer ?? "", "home")}
						target="_blank"
						rel="noreferrer"
						className="rounded border border-neutral-300 px-2 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800 transition-colors"
					>
						Safe
					</a>
				)}
			</div>

			{/* Sign Modal */}
			<SafeTransactionModal
				isOpen={showSignModal}
				onClose={() => {
					if (!isSigning) {
						setShowSignModal(false);
					}
				}}
				proposal={proposal}
				onConfirm={handleSignConfirm}
				isLoading={isSigning}
				mode="sign"
				currentSigner={currentSigner}
				error={signError}
			/>

			{/* Execute Modal */}
			<SafeTransactionModal
				isOpen={showExecuteModal}
				onClose={() => {
					if (!isExecuting) {
						setShowExecuteModal(false);
					}
				}}
				proposal={proposal}
				onConfirm={handleExecuteConfirm}
				isLoading={isExecuting}
				mode="execute"
				currentSigner={currentSigner}
				error={executeError}
			/>

			{/* Delete confirmation modal with note */}
			{showDeleteConfirm && (
				<SafeTransactionModal
					isOpen={showDeleteConfirm}
					onClose={() => {
						if (!isDeleting) {
							setShowDeleteConfirm(false);
						}
					}}
					proposal={proposal}
					onConfirm={handleDeleteConfirm}
					isLoading={isDeleting}
					mode="delete"
					currentSigner={currentSigner}
					error={deleteError}
				/>
			)}

			{/* Reject confirmation modal with note */}
			{showRejectConfirm && (
				<SafeTransactionModal
					isOpen={showRejectConfirm}
					onClose={() => {
						if (!isRejecting) {
							setShowRejectConfirm(false);
						}
					}}
					proposal={proposal}
					onConfirm={handleRejectConfirm}
					isLoading={isRejecting}
					mode="reject"
					currentSigner={currentSigner}
					error={rejectError}
				/>
			)}
		</div>
	);
}
