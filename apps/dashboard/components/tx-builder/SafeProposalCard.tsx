"use client";

import type { SafeProposal } from "@/lib/hooks/useSafeProposals";
import { SAFE_CONFIG, getSafeAddress } from "@/lib/safe/config";

const SAFE_APP_BASE = "https://app.safe.global";
const ETHERSCAN_BASE = "https://sepolia.etherscan.io";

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

/**
 * SafeProposalCard Component Props
 */
interface SafeProposalCardProps {
	/** Safe proposal data */
	proposal: SafeProposal;
	/** Currently connected signer address */
	currentSigner: string | undefined;
	/** Callback when sign button is clicked */
	onSign?: (safeTxHash: string) => void;
	/** Callback when execute button is clicked */
	onExecute?: (safeTxHash: string) => void;
	/** Whether signing is in progress */
	isSigning?: boolean;
	/** Whether execution is in progress */
	isExecuting?: boolean;
	/** On-chain transaction hash after successful execution */
	executedTxHash?: string | null;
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
	isSigning = false,
	isExecuting = false,
	executedTxHash = null,
}: SafeProposalCardProps) {
	const hasSigned = proposal.signatures.some(
		(sig) =>
			sig.signer.toLowerCase() === (currentSigner ?? "").toLowerCase()
	);
	const canSign =
		currentSigner &&
		!hasSigned &&
		!proposal.canExecute &&
		SAFE_CONFIG.SIGNERS.some(
			(s) => s.toLowerCase() === currentSigner.toLowerCase()
		);
	const canExecute =
		proposal.canExecute &&
		currentSigner &&
		SAFE_CONFIG.SIGNERS.some(
			(s) => s.toLowerCase() === currentSigner.toLowerCase()
		);

	const displayName = proposal.functionName ?? "Unknown";
	const threshold = SAFE_CONFIG.THRESHOLD;
	const isExecuted = !!executedTxHash;

	return (
		<div className="rounded-lg border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-950 h-full flex flex-col">
			<div className="mb-2 flex items-start justify-between gap-2">
				<div className="flex-1 min-w-0">
					<h3 className="font-semibold text-xs text-neutral-900 dark:text-neutral-100 truncate">
						{displayName}
					</h3>
					<div className="mt-0.5 flex items-center gap-2 flex-wrap">
						<span className="text-xs text-neutral-500 dark:text-neutral-400">
							Nonce {proposal.nonce}
						</span>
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
							href={`${ETHERSCAN_BASE}/tx/${executedTxHash}`}
							target="_blank"
							rel="noreferrer"
							className="font-mono text-xs text-green-600 underline hover:text-green-800 dark:text-green-400 dark:hover:text-green-200"
						>
							{shortenAddress(executedTxHash)}
						</a>
					</div>
				</div>
			)}

			{/* Params - Compact */}
			{Object.keys(proposal.params).length > 0 && (
				<div className="mb-2 space-y-0.5 text-xs flex-1 min-h-0">
					{Object.entries(proposal.params).slice(0, 2).map(([key, value]) => (
						<div key={key} className="flex gap-1.5 truncate">
							<span className="font-mono text-neutral-500 dark:text-neutral-400 flex-shrink-0">
								{key}:
							</span>
							<span className="truncate text-neutral-700 dark:text-neutral-300 min-w-0">
								{String(value)}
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
						return (
							<span
								key={signer}
								className={`rounded px-1.5 py-0.5 text-xs ${
									signed
										? "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200"
										: "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400"
								}`}
								title={signed && signature.signedAt ? `Signed ${formatTimeAgo(signature.signedAt)}` : undefined}
							>
								{shortenAddress(signer)} {signed && "✓"}
							</span>
						);
					})}
				</div>
			</div>

			{/* Actions */}
			<div className="flex flex-wrap gap-1.5 mt-auto">
				{!isExecuted && canSign && onSign && (
					<button
						onClick={() => onSign(proposal.safeTxHash)}
						disabled={isSigning}
						className="rounded bg-blue-600 px-2 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex-1 min-w-0"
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
				{!isExecuted && canExecute && onExecute && (
					<button
						onClick={() => onExecute(proposal.safeTxHash)}
						disabled={isExecuting}
						className="rounded bg-green-600 px-2 py-1 text-xs font-medium text-white hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex-1 min-w-0"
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
							"Execute"
						)}
					</button>
				)}
				<a
					href={`${SAFE_APP_BASE}/home?safe=sep:${getSafeAddress() ?? proposal.proposer}`}
					target="_blank"
					rel="noreferrer"
					className="rounded border border-neutral-300 px-2 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800 transition-colors"
				>
					Safe
				</a>
			</div>
		</div>
	);
}
