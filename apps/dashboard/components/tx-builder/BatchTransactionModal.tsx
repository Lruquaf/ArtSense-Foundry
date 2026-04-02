"use client";

import { useState, useEffect } from "react";
import type { FunctionDefinition } from "@/lib/tx-builder/types";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";
import { generateBatchDescription, generateRoleBatchDescription } from "@/lib/tx-builder/description";
import type { ArtSenseContractItem } from "@/lib/hooks/useArtSenseContractList";

interface BatchTransactionModalProps {
	isOpen: boolean;
	onClose: () => void;
	functionDef: FunctionDefinition;
	paramRows: Record<string, unknown>[];
	onConfirm: (note?: string) => Promise<void> | void;
	isLoading?: boolean;
	error?: string | null;
	/** multi-contract: role batch across all known contracts */
	batchModeType?: "multi-row" | "multi-contract";
	/** Contract list for multi-contract mode */
	contractList?: ArtSenseContractItem[];
	/** Safe flow: proposal instead of direct execute */
	isSafeFlow?: boolean;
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

export function BatchTransactionModal({
	isOpen,
	onClose,
	functionDef,
	paramRows,
	onConfirm,
	isLoading = false,
	error = null,
	batchModeType = "multi-row",
	contractList = [],
	isSafeFlow = false,
}: BatchTransactionModalProps) {
	const { selectedContract } = useSelectedContract();
	const [note, setNote] = useState<string>("");

	const isMultiContract = batchModeType === "multi-contract" && contractList.length > 0;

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

	const contractAddress = isMultiContract ? contractList[0]?.artsense ?? "" : (selectedContract?.address ?? "");
	const contractName = isMultiContract ? contractList[0]?.name ?? "" : (selectedContract?.name ?? "");
	const contractSymbol = isMultiContract ? contractList[0]?.symbol ?? "" : (selectedContract?.symbol ?? "");
	const description = isMultiContract
		? generateRoleBatchDescription(functionDef.name, contractList.length)
		: generateBatchDescription(functionDef.name, paramRows);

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
							{isSafeFlow ? "Review & Propose Batch Transaction" : "Review & Execute Batch Transaction"}
						</h2>
						<p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
							{isSafeFlow
								? "Review transaction details; after confirmation it will be sent as a Safe proposal."
								: "Review transaction details; after confirmation it will be recorded in the audit log."}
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
							{isMultiContract ? "Contracts" : "Contract"}
						</h3>
						{isMultiContract ? (
							<p className="text-sm text-neutral-900 dark:text-neutral-100">
								Will apply to {contractList.length} contract(s)
							</p>
						) : (
							<>
								<p className="text-sm text-neutral-900 dark:text-neutral-100">
									{contractName || "Unknown contract"}
									{contractSymbol ? ` (${contractSymbol})` : ""}
								</p>
								{contractAddress && (
									<p className="text-xs font-mono text-neutral-500 dark:text-neutral-400 mt-1">
										{contractAddress}
									</p>
								)}
							</>
						)}
					</div>

					{/* Function + Batch summary */}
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
							<div className="flex items-start justify-between py-2 border-b border-neutral-100 dark:border-neutral-500">
								<span className="text-sm text-neutral-500 dark:text-neutral-400">Batch:</span>
								<span className="text-sm text-neutral-900 dark:text-neutral-100">
									{isMultiContract ? `${contractList.length} contract(s)` : `${paramRows.length} transaction(s)`}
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
						</div>
					</div>

					{/* Batch rows / Contract list summary */}
					<div>
						<h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-2">
							{isMultiContract ? "Contract list" : "Transaction list"}
						</h3>
						<div className="rounded-lg border border-neutral-500 dark:border-neutral-500 overflow-hidden max-h-48 overflow-y-auto">
							{isMultiContract ? (
								<table className="w-full text-xs">
									<thead className="bg-neutral-100 dark:bg-neutral-900 sticky top-0">
										<tr>
											<th className="text-left py-2 px-3 font-medium text-neutral-700 dark:text-neutral-300 w-8">
												#
											</th>
											<th className="text-left py-2 px-3 font-medium text-neutral-700 dark:text-neutral-300">
												Adres
											</th>
											<th className="text-left py-2 px-3 font-medium text-neutral-700 dark:text-neutral-300">
												Name
											</th>
										</tr>
									</thead>
									<tbody className="divide-y divide-neutral-200 dark:divide-neutral-700">
										{contractList.map((c, index) => (
											<tr key={c.artsense} className="bg-neutral-100 dark:bg-neutral-900">
												<td className="py-1.5 px-3 text-neutral-500 dark:text-neutral-400">
													{index + 1}
												</td>
												<td className="py-1.5 px-3 font-mono text-neutral-800 dark:text-neutral-200 break-all">
													{c.artsense}
												</td>
												<td className="py-1.5 px-3 text-neutral-800 dark:text-neutral-200">
													{c.name || "-"}
												</td>
											</tr>
										))}
									</tbody>
								</table>
							) : (
								<table className="w-full text-xs">
									<thead className="bg-neutral-100 dark:bg-neutral-900 sticky top-0">
										<tr>
											<th className="text-left py-2 px-3 font-medium text-neutral-700 dark:text-neutral-300 w-8">
												#
											</th>
											{functionDef.params.map((p) => (
												<th
													key={p.name}
													className="text-left py-2 px-3 font-medium text-neutral-700 dark:text-neutral-300"
												>
													{p.name}
												</th>
											))}
										</tr>
									</thead>
									<tbody className="divide-y divide-neutral-200 dark:divide-neutral-700">
										{paramRows.map((row, index) => (
											<tr key={index} className="bg-neutral-100 dark:bg-neutral-900">
												<td className="py-1.5 px-3 text-neutral-500 dark:text-neutral-400">
													{index + 1}
												</td>
												{functionDef.params.map((p) => (
													<td
														key={p.name}
														className="py-1.5 px-3 font-mono text-neutral-800 dark:text-neutral-200 break-all"
													>
														{formatValue(row[p.name])}
													</td>
												))}
											</tr>
										))}
									</tbody>
								</table>
							)}
						</div>
						<p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
							{isMultiContract && paramRows.length > 0 && (
								<span className="mr-2">
									Parametreler: {Object.entries(paramRows[0])
										.filter(([k]) => k !== "_contractAddress")
										.map(([k, v]) => `${k}=${formatValue(v)}`)
										.join(", ")}
								</span>
							)}
							Summary: {description}
						</p>
					</div>

					{/* Note */}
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
						onClick={async () => {
							try {
								await onConfirm(note || undefined);
							} catch (e) {
								console.error("[BatchTransactionModal] onConfirm error:", e);
							}
						}}
						disabled={isLoading}
						className={`px-4 py-2 text-sm font-medium text-white rounded-lg disabled:opacity-50 disabled:cursor-not-allowed transition-colors ${
							isSafeFlow ? "bg-green-600 hover:bg-green-700" : "bg-blue-600 hover:bg-blue-700"
						}`}
					>
						{isLoading
							? isSafeFlow
								? "Proposing..."
								: "Sending..."
							: isSafeFlow
								? "Propose Transaction"
								: "Confirm and send batch"}
					</button>
				</div>
			</div>
		</div>
	);
}
