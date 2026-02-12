"use client";

import { useState } from "react";
import type { FunctionDefinition } from "@/lib/tx-builder/types";
import { ParameterInput } from "./ParameterInput";
import { ContractStateDisplay } from "./ContractStateDisplay";
import { useTransactionCard } from "@/lib/hooks";
import { formatNumber } from "@/lib/format";

interface TransactionCardProps {
	functionDef: FunctionDefinition;
	defaultCollapsed?: boolean;
}

const ETHERSCAN_BASE = "https://sepolia.etherscan.io";

function shortenAddress(address: string): string {
	if (!address) return "";
	if (address.length < 10) return address;
	return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

export function TransactionCard({ functionDef, defaultCollapsed = false }: TransactionCardProps) {
	const [collapsed, setCollapsed] = useState(defaultCollapsed);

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
	} = useTransactionCard(functionDef);

	return (
		<div className={`rounded-xl border border-neutral-200 bg-white hover:shadow-md transition-all duration-200 dark:bg-neutral-950 dark:border-neutral-800 ${
			collapsed ? "p-2" : "p-3"
		}`}>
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
				{txError && txStatus === "error" && (
					<div className="mb-2 p-1.5 bg-red-50 border border-red-200 rounded text-xs text-red-800 dark:bg-red-900/20 dark:border-red-800 dark:text-red-200">
						❌ {txError}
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
						onClick={handleExecute}
						disabled={!isValid || isLoading || txStatus === "pending"}
						className={`w-full py-2 px-3 rounded-lg text-xs font-medium transition-colors ${
							isValid && !isLoading && txStatus !== "pending"
								? "bg-blue-600 hover:bg-blue-700 text-white"
								: "bg-neutral-200 text-neutral-500 cursor-not-allowed dark:bg-neutral-800 dark:text-neutral-400"
						}`}
					>
						{isLoading || txStatus === "pending" ? (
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
								Executing...
							</span>
						) : txStatus === "success" ? (
							<span className="flex items-center justify-center gap-1">
								✅ Success!
								{txHash && (
									<a
										href={`${ETHERSCAN_BASE}/tx/${txHash}`}
										target="_blank"
										rel="noreferrer"
										className="underline"
										onClick={(e) => e.stopPropagation()}
									>
										View
									</a>
								)}
							</span>
						) : (
							"Execute"
						)}
					</button>
				)}

				{/* Transaction Hash */}
				{txHash && (
					<div className="mt-1 text-xs">
						<a
							href={`${ETHERSCAN_BASE}/tx/${txHash}`}
							target="_blank"
							rel="noreferrer"
							className="text-blue-600 hover:underline dark:text-blue-400"
						>
							View: {shortenAddress(txHash)}
						</a>
					</div>
				)}
				</div>
			)}
		</div>
	);
}
