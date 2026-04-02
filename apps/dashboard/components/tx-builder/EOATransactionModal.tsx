"use client";

import { useState, useEffect } from "react";
import type { FunctionDefinition } from "@/lib/tx-builder/types";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";

interface EOATransactionModalProps {
	isOpen: boolean;
	onClose: () => void;
	functionDef: FunctionDefinition;
	params: Record<string, unknown>;
	onConfirm: (note?: string) => Promise<void> | void;
	isLoading?: boolean;
	error?: string | null;
}

function shortenAddress(address: string): string {
	if (!address) return "";
	if (address.length < 10) return address;
	return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function formatValue(value: unknown): string {
	if (value === null || value === undefined) return "N/A";
	if (typeof value === "bigint") return value.toString();
	if (Array.isArray(value)) return `[${value.map((v) => formatValue(v)).join(", ")}]`;
	if (typeof value === "string" && value.startsWith("0x") && value.length === 42) {
		return shortenAddress(value);
	}
	return String(value);
}

export function EOATransactionModal({
	isOpen,
	onClose,
	functionDef,
	params,
	onConfirm,
	isLoading = false,
	error = null,
}: EOATransactionModalProps) {
	const { selectedContract } = useSelectedContract();
	const [note, setNote] = useState<string>("");

	useEffect(() => {
		if (!isOpen) {
			setNote("");
		}
	}, [isOpen]);

	useEffect(() => {
		if (!isOpen) return;
		const handleEscape = (e: KeyboardEvent) => {
			if (e.key === "Escape" && !isLoading) {
				onClose();
			}
		};
		window.addEventListener("keydown", handleEscape);
		return () => window.removeEventListener("keydown", handleEscape);
	}, [isOpen, isLoading, onClose]);

	if (!isOpen) return null;

	const contractAddress = selectedContract?.address ?? "";
	const contractName = selectedContract?.name ?? "";
	const contractSymbol = selectedContract?.symbol ?? "";

	return (
		<div
			className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm"
			onClick={(e) => {
				if (e.target === e.currentTarget && !isLoading) {
					onClose();
				}
			}}
		>
			<div className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-neutral-100 dark:bg-neutral-900 rounded-xl border border-neutral-500 dark:border-neutral-500 shadow-2xl m-4">
				{/* Header */}
				<div className="sticky top-0 bg-neutral-100 dark:bg-neutral-900 border-b border-neutral-500 dark:border-neutral-500 px-6 py-4 flex items-center justify-between z-10">
					<div>
						<h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
							Review & Execute Transaction
						</h2>
						<p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
							Please review all details carefully before executing.
						</p>
					</div>
					{!isLoading && (
						<button
							onClick={onClose}
							className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 transition-colors"
							aria-label="Close"
						>
							<svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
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
					{/* Contract Info */}
					<div>
						<h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-2">
							Contract
						</h3>
						<p className="text-sm text-neutral-900 dark:text-neutral-100">
							{contractName || "Unknown contract"}
							{contractSymbol ? ` (${contractSymbol})` : ""}
						</p>
						{contractAddress && (
							<p className="text-xs font-mono text-neutral-500 dark:text-neutral-400 mt-1">
								{contractAddress}
							</p>
						)}
					</div>

					{/* Function Details */}
					<div>
						<h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-2">
							Function
						</h3>
						<div className="space-y-2">
							<div className="flex items-start justify-between py-2 border-b border-neutral-100 dark:border-neutral-500">
								<span className="text-sm text-neutral-500 dark:text-neutral-400">Name:</span>
								<span className="text-sm font-mono text-neutral-900 dark:text-neutral-100">
									{functionDef.name}
								</span>
							</div>
							{functionDef.description && (
								<div className="flex items-start justify-between py-2 border-b border-neutral-100 dark:border-neutral-500">
									<span className="text-sm text-neutral-500 dark:text-neutral-400">Description:</span>
									<span className="text-sm text-neutral-900 dark:text-neutral-100 max-w-[70%] text-right">
										{functionDef.description}
									</span>
								</div>
							)}
							<div className="flex items-start justify-between py-2 border-b border-neutral-100 dark:border-neutral-500">
								<span className="text-sm text-neutral-500 dark:text-neutral-400">Category:</span>
								<span className="text-sm text-neutral-900 dark:text-neutral-100 capitalize">
									{functionDef.category?.replace("-", " ") || "N/A"}
								</span>
							</div>
						</div>
					</div>

					{/* Parameters */}
					{Object.keys(params).length > 0 && (
						<div>
							<h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-2">
								Parameters
							</h3>
							<div className="space-y-2">
								{Object.entries(params).map(([key, value]) => {
									const paramDef = functionDef.params.find((p) => p.name === key);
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
												{formatValue(value)}
											</span>
										</div>
									);
								})}
							</div>
						</div>
					)}

					{/* Note / Explanation */}
					<div>
						<label className="block text-sm font-semibold mb-2 text-neutral-900 dark:text-neutral-100">
							Explanation / Note (Optional)
						</label>
						<textarea
							value={note}
							onChange={(e) => setNote(e.target.value)}
							placeholder="Add transaction rationale or explanation (optional)..."
							className="w-full px-3 py-2 border border-neutral-500 dark:border-neutral-500 rounded-lg bg-neutral-100 dark:bg-neutral-900 text-sm text-neutral-900 dark:text-neutral-100 placeholder-neutral-400 dark:placeholder-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
							rows={3}
						/>
					</div>

					{/* Error */}
					{error && (
						<div className="rounded-lg border border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-950/40 p-3">
							<p className="text-xs text-red-700 dark:text-red-300">{error}</p>
						</div>
					)}
				</div>

				{/* Footer */}
				<div className="sticky bottom-0 bg-neutral-100 dark:bg-neutral-900 border-t border-neutral-500 dark:border-neutral-500 px-6 py-4 flex items-center justify-end gap-3">
					<button
						onClick={onClose}
						disabled={isLoading}
						className="px-4 py-2 text-sm font-medium text-neutral-700 dark:text-neutral-300 bg-neutral-100 dark:bg-neutral-900 border border-neutral-500 dark:border-neutral-500 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
					>
						{isLoading ? "Processing..." : "Cancel"}
					</button>
					<button
						onClick={() => onConfirm(note || undefined)}
						disabled={isLoading}
						className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
					>
						{isLoading ? "Executing..." : "Confirm & Execute"}
					</button>
				</div>
			</div>
		</div>
	);
}

