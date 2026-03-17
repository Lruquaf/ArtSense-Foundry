"use client";

import { useEffect, useState } from "react";
import type { FactoryInitFormValues } from "./FactoryInitForm";
import { SAFE_CONFIG, getSafeAddress } from "@/lib/safe/config";
import { formatContractError } from "@/lib/tx-builder/decode-revert";
import { getExplorerAddressUrl } from "@/lib/config/explorer";
import { SAFE_APP_BASE } from "@/lib/safe/config";

function shortenAddress(address: string): string {
	if (!address) return "";
	if (address.length < 10) return address;
	return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

interface FactoryProposalModalProps {
	isOpen: boolean;
	onClose: () => void;
	values: FactoryInitFormValues;
	factoryAddress: string;
	encodedCalldata?: string | null;
	onConfirm: (note?: string) => Promise<void>;
	isLoading: boolean;
	error?: string | null;
}

const PARAM_LABELS: Record<keyof FactoryInitFormValues, string> = {
	name: "Name",
	symbol: "Symbol",
	baseTokenURI: "Base Token URI",
	finalTokenURI: "Final Token URI",
	contractURI: "Contract URI",
	multisigAdmin: "Multisig Admin (DEFAULT_ADMIN_ROLE)",
	operators: "Operators (OPERATOR_ROLE)",
	paymentToken: "Payment Token (ERC20)",
	dueDate: "Due Date (Unix timestamp, s)",
	maxSupply: "Max Supply",
	reserveSupply: "Reserve Supply",
	publicSupply: "Public Supply",
	preSaleQty: "Pre-sale Qty",
	openSaleQty: "Open-sale Qty",
	maxPerWallet: "Max per Wallet",
	preSalePrice: "Pre-sale Price",
	openSalePrice: "Open-sale Price",
	refundFeeBps: "Refund Fee (bps)",
};

export function FactoryProposalModal({
	isOpen,
	onClose,
	values,
	factoryAddress,
	encodedCalldata,
	onConfirm,
	isLoading,
	error: propError,
}: FactoryProposalModalProps) {
	const [localError, setLocalError] = useState<string | null>(null);
	const [isProcessing, setIsProcessing] = useState(false);
	const [note, setNote] = useState("New ArtSenseV3 deployment via Safe multisig");
	const [showRawData, setShowRawData] = useState(false);

	const safeAddress = getSafeAddress();
	const error = propError ?? localError;
	const showLoading = isLoading || isProcessing;

	useEffect(() => {
		if (!isOpen) {
			setLocalError(null);
			setIsProcessing(false);
			setNote("New ArtSenseV3 deployment via Safe multisig");
		}
	}, [isOpen]);

	useEffect(() => {
		if (!isOpen) return;
		const handleEscape = (e: KeyboardEvent) => {
			if (e.key === "Escape" && !showLoading) onClose();
		};
		window.addEventListener("keydown", handleEscape);
		return () => window.removeEventListener("keydown", handleEscape);
	}, [isOpen, showLoading, onClose]);

	if (!isOpen) return null;

	const handleConfirmClick = async () => {
		if (showLoading) return;
		setIsProcessing(true);
		setLocalError(null);
		try {
			await onConfirm(note || undefined);
			setIsProcessing(false);
		} catch (err) {
			setLocalError(formatContractError(err));
			setIsProcessing(false);
		}
	};

	return (
		<div
			className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm"
			onClick={(e) => {
				if (e.target === e.currentTarget && !showLoading) onClose();
			}}
		>
			<div className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-neutral-950 rounded-xl border border-neutral-200 dark:border-neutral-800 shadow-2xl m-4">
				{/* Header */}
				<div className="sticky top-0 bg-white dark:bg-neutral-950 border-b border-neutral-200 dark:border-neutral-800 px-6 py-4 flex items-center justify-between z-10">
					<div>
						<h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
							Review &amp; Propose Transaction
						</h2>
						<p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
							Please review all details carefully before proposing
						</p>
					</div>
					{!showLoading && (
						<button
							onClick={onClose}
							className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 transition-colors"
							aria-label="Close"
						>
							<svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
								<path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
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
								<p className="text-sm font-medium text-amber-800 dark:text-amber-200">Critical Transaction</p>
								<p className="text-xs text-amber-700 dark:text-amber-300 mt-1">
									This is a Safe multisig transaction. You are about to propose deploying a new{" "}
									<strong>ArtSenseV3</strong> contract. Once enough signatures are collected, it can be executed.
								</p>
							</div>
						</div>
					</div>

					{/* Function Details */}
					<div>
						<h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-3">Function Details</h3>
						<div className="space-y-2">
							<div className="flex items-start justify-between py-2 border-b border-neutral-100 dark:border-neutral-800">
								<span className="text-sm text-neutral-500 dark:text-neutral-400">Function:</span>
								<span className="text-sm font-mono text-neutral-900 dark:text-neutral-100">
									createArtSense(InitParams)
								</span>
							</div>
							<div className="flex items-start justify-between py-2 border-b border-neutral-100 dark:border-neutral-800">
								<span className="text-sm text-neutral-500 dark:text-neutral-400">Description:</span>
								<span className="text-sm text-neutral-900 dark:text-neutral-100 text-right max-w-[70%]">
									Deploy new ArtSenseV3 NFT contract
								</span>
							</div>
							<div className="flex items-start justify-between py-2 border-b border-neutral-100 dark:border-neutral-800">
								<span className="text-sm text-neutral-500 dark:text-neutral-400">Category:</span>
								<span className="text-sm text-neutral-900 dark:text-neutral-100">Factory</span>
							</div>
						</div>
					</div>

					{/* Init Params */}
					<div>
						<h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-3">
							Parameters (InitParams)
						</h3>
						<div className="space-y-2">
							{(Object.keys(PARAM_LABELS) as Array<keyof FactoryInitFormValues>).map((key) => {
								const val = values[key];
								return (
									<div
										key={key}
										className="flex items-start justify-between py-2 border-b border-neutral-100 dark:border-neutral-800"
									>
										<span className="text-sm text-neutral-500 dark:text-neutral-400 flex-shrink-0 mr-4">
											{PARAM_LABELS[key]}:
										</span>
										<span className="text-sm font-mono text-neutral-700 dark:text-neutral-300 text-right break-all max-w-[60%]">
											{val || <span className="text-neutral-400 dark:text-neutral-500 not-italic">—</span>}
										</span>
									</div>
								);
							})}
						</div>
					</div>

					{/* Transaction Details */}
					<div>
						<h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-3">
							Transaction Details
						</h3>
						<div className="space-y-2">
							<div className="flex items-start justify-between py-2 border-b border-neutral-100 dark:border-neutral-800">
								<span className="text-sm text-neutral-500 dark:text-neutral-400">Safe Address:</span>
								{safeAddress ? (
									<a
										href={getExplorerAddressUrl(SAFE_CONFIG.CHAIN_ID, safeAddress)}
										target="_blank"
										rel="noreferrer"
										className="text-sm font-mono text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 underline"
									>
										{shortenAddress(safeAddress)}
									</a>
								) : (
									<span className="text-sm font-mono text-neutral-400">Not configured</span>
								)}
							</div>
							<div className="flex items-start justify-between py-2 border-b border-neutral-100 dark:border-neutral-800">
								<span className="text-sm text-neutral-500 dark:text-neutral-400">To (Factory):</span>
								<a
									href={getExplorerAddressUrl(SAFE_CONFIG.CHAIN_ID, factoryAddress)}
									target="_blank"
									rel="noreferrer"
									className="text-sm font-mono text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 underline"
								>
									{shortenAddress(factoryAddress)}
								</a>
							</div>
							<div className="flex items-start justify-between py-2 border-b border-neutral-100 dark:border-neutral-800">
								<span className="text-sm text-neutral-500 dark:text-neutral-400">Value:</span>
								<span className="text-sm font-mono text-neutral-900 dark:text-neutral-100">0 ETH</span>
							</div>
						</div>
					</div>

					{/* Transaction Data (Calldata) */}
					<div>
						<button
							type="button"
							onClick={() => setShowRawData((v) => !v)}
							className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-3 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
						>
							<span>Transaction Data (Calldata)</span>
							<svg
								className={`w-4 h-4 transition-transform ${showRawData ? "rotate-180" : ""}`}
								fill="none"
								viewBox="0 0 24 24"
								stroke="currentColor"
							>
								<path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
							</svg>
						</button>
						{showRawData && (
							<div className="space-y-3">
								<div>
									<div className="text-xs text-neutral-500 dark:text-neutral-400 mb-1">Decoded:</div>
									<div className="p-3 bg-neutral-50 dark:bg-neutral-900 rounded border border-neutral-200 dark:border-neutral-800 space-y-1.5">
										<div className="text-xs">
											<span className="font-semibold text-neutral-700 dark:text-neutral-300">Function:</span>
											<span className="ml-2 font-mono text-neutral-900 dark:text-neutral-100">createArtSense(InitParams)</span>
										</div>
										<div className="mt-2 space-y-0.5">
											{(Object.keys(PARAM_LABELS) as Array<keyof FactoryInitFormValues>).map((key) => (
												<div key={key} className="ml-2 text-xs flex gap-2">
													<span className="font-mono text-neutral-500 dark:text-neutral-400 flex-shrink-0">{key}:</span>
													<span className="font-mono text-neutral-900 dark:text-neutral-100 break-all">{values[key] || "—"}</span>
												</div>
											))}
										</div>
									</div>
								</div>
								{encodedCalldata && (
									<div>
										<div className="text-xs text-neutral-500 dark:text-neutral-400 mb-1">Raw Hex:</div>
										<div className="p-3 bg-neutral-50 dark:bg-neutral-900 rounded border border-neutral-200 dark:border-neutral-800">
											<code className="text-xs font-mono text-neutral-700 dark:text-neutral-300 break-all">
												{encodedCalldata}
											</code>
										</div>
									</div>
								)}
							</div>
						)}
					</div>

					{/* Note */}
					<div>
						<label className="block text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-2">
							Description / Note (Optional)
						</label>
						<textarea
							value={note}
							onChange={(e) => setNote(e.target.value)}
							placeholder="Add transaction reason or description (optional)..."
							className="w-full px-3 py-2 border border-neutral-300 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-900 text-sm text-neutral-900 dark:text-neutral-100 placeholder-neutral-400 dark:placeholder-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
							rows={3}
						/>
					</div>

					{/* Error */}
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
									{(error.includes("rejected") || error.includes("denied")) && (
										<p className="text-xs text-red-600 dark:text-red-400 mt-2">
											💡 Compare the transaction details shown above with MetaMask before confirming.
										</p>
									)}
								</div>
							</div>
						</div>
					)}

					{/* Loading */}
					{showLoading && !error && (
						<div className="rounded-lg border border-blue-200 bg-blue-50 dark:border-blue-800 dark:bg-blue-950/40 p-4">
							<div className="flex items-start gap-3">
								<svg
									className="animate-spin h-5 w-5 text-blue-600 dark:text-blue-400 flex-shrink-0 mt-0.5"
									xmlns="http://www.w3.org/2000/svg"
									fill="none"
									viewBox="0 0 24 24"
								>
									<circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
									<path
										className="opacity-75"
										fill="currentColor"
										d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
									/>
								</svg>
								<div className="flex-1">
									<p className="text-sm font-medium text-blue-800 dark:text-blue-200">
										Waiting for MetaMask...
									</p>
									<p className="text-xs text-blue-700 dark:text-blue-300 mt-1">
										Please check your MetaMask popup and confirm the transaction. Compare the details shown
										here with MetaMask to ensure they match.
									</p>
								</div>
							</div>
						</div>
					)}
				</div>

				{/* Footer */}
				<div className="sticky bottom-0 bg-white dark:bg-neutral-950 border-t border-neutral-200 dark:border-neutral-800 px-6 py-4 flex items-center justify-end gap-3">
					<button
						onClick={onClose}
						disabled={showLoading}
						className="px-4 py-2 text-sm font-medium text-neutral-700 dark:text-neutral-300 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
					>
						{showLoading ? "Processing..." : "Cancel"}
					</button>
					<button
						onClick={handleConfirmClick}
						disabled={showLoading}
						className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
					>
						{showLoading ? (
							<span className="flex items-center gap-2">
								<svg
									className="animate-spin h-4 w-4"
									xmlns="http://www.w3.org/2000/svg"
									fill="none"
									viewBox="0 0 24 24"
								>
									<circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
									<path
										className="opacity-75"
										fill="currentColor"
										d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
									/>
								</svg>
								Proposing...
							</span>
						) : (
							"Propose Transaction"
						)}
					</button>
				</div>
			</div>
		</div>
	);
}
