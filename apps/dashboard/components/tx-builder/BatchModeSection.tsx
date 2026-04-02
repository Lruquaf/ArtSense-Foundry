"use client";

import type { FunctionDefinition } from "@/lib/tx-builder/types";
import { ParameterInput } from "./ParameterInput";
import { BatchRow } from "./BatchRow";
import { getParamTypeLabel } from "@/lib/tx-builder/utils";
import { getExplorerTxUrl } from "@/lib/config/explorer";
import type { ArtSenseContractItem } from "@/lib/hooks/useArtSenseContractList";
import type { Account } from "thirdweb/wallets";

interface BatchModeSectionProps {
	functionDef: FunctionDefinition;
	supportsBatchMode: boolean;
	batchMode: boolean;
	onBatchModeToggle: () => void;
	isMultiContract: boolean;
	contractList: ArtSenseContractItem[];
	batchRows: Record<string, unknown>[];
	onBatchRowChange: (index: number, paramName: string, value: unknown) => void;
	onBatchRowGuardChange: (index: number, payload: { hardBlocked: boolean }) => void;
	onRemoveBatchRow: (index: number) => void;
	onAddBatchRow: () => void;
	csvFileInputRef: React.RefObject<HTMLInputElement | null>;
	onCsvImport: (e: React.ChangeEvent<HTMLInputElement>) => void;
	canImportCsv: boolean;
	csvImportError: string | null;
	batchError: string | null;
	batchTxBuilderError: string | null;
	batchTxStatus: "idle" | "pending" | "success" | "error";
	batchTxHash: string | null;
	requiresSafe: boolean;
	chainId: number | undefined;
	account: Account | undefined;
}

export function BatchModeSection({
	functionDef,
	supportsBatchMode,
	batchMode,
	onBatchModeToggle,
	isMultiContract,
	contractList,
	batchRows,
	onBatchRowChange,
	onBatchRowGuardChange,
	onRemoveBatchRow,
	onAddBatchRow,
	csvFileInputRef,
	onCsvImport,
	canImportCsv,
	csvImportError,
	batchError,
	batchTxBuilderError,
	batchTxStatus,
	batchTxHash,
	requiresSafe,
	chainId,
	account,
}: BatchModeSectionProps) {
	if (!supportsBatchMode) return null;

	const showBatchError = (batchError || batchTxBuilderError) && (batchTxStatus === "error" || !!batchTxBuilderError);
	const showBatchSuccess = batchTxStatus === "success" && batchTxHash && !requiresSafe;

	return (
		<>
			{/* Batch mode toggle */}
			<div className="mb-3 flex items-center justify-between rounded-lg border border-neutral-500 dark:border-neutral-500 p-2 bg-neutral-100 dark:bg-neutral-900/50">
				<span className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
					Batch mode (EIP-5792 / 7702)
				</span>
				<button
					type="button"
					role="switch"
					aria-checked={batchMode}
					onClick={onBatchModeToggle}
					className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ${
						batchMode ? "bg-blue-600" : "bg-neutral-300 dark:bg-neutral-600"
					}`}
				>
					<span
						className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-neutral-100 shadow ring-0 transition ${
							batchMode ? "translate-x-4" : "translate-x-0.5"
						}`}
					/>
				</button>
			</div>

			{/* Multi-contract (role batch) */}
			{batchMode && isMultiContract && (
				<div className="mb-3 space-y-2">
					<div className="rounded-lg border border-neutral-500 dark:border-neutral-500 p-2 bg-neutral-100 dark:bg-neutral-900/50">
						<p className="text-xs text-neutral-600 dark:text-neutral-400">
							Apply to all known contracts ({contractList.length} contracts)
						</p>
					</div>
					<div className="space-y-2 rounded-lg border border-neutral-500 dark:border-neutral-500 p-2 bg-neutral-100 dark:bg-neutral-900">
						{functionDef.name === "renounceRole" ? (
							<>
								<div>
									<label className="block text-xs font-medium mb-0.5 text-neutral-700 dark:text-neutral-300">
										role ({getParamTypeLabel(functionDef.params.find((p) => p.name === "role")!)})
									</label>
									<ParameterInput
										param={functionDef.params.find((p) => p.name === "role")!}
										value={batchRows[0]?.role}
										onChange={(value) => onBatchRowChange(0, "role", value)}
										error={undefined}
									/>
								</div>
								<div>
									<label className="block text-xs font-medium mb-0.5 text-neutral-700 dark:text-neutral-300">
										callerConfirmation (connected wallet)
									</label>
									<div className="px-3 py-2 rounded border border-neutral-500 dark:border-neutral-500 bg-neutral-100 dark:bg-neutral-900 text-xs font-mono text-neutral-600 dark:text-neutral-400">
										{account?.address
											? `${account.address.slice(0, 10)}...${account.address.slice(-8)}`
											: "Connect wallet"}
									</div>
								</div>
							</>
						) : (
							<>
								<div>
									<label className="block text-xs font-medium mb-0.5 text-neutral-700 dark:text-neutral-300">
										role ({getParamTypeLabel(functionDef.params.find((p) => p.name === "role")!)})
									</label>
									<ParameterInput
										param={functionDef.params.find((p) => p.name === "role")!}
										value={batchRows[0]?.role}
										onChange={(value) => onBatchRowChange(0, "role", value)}
										error={undefined}
									/>
								</div>
								<div>
									<label className="block text-xs font-medium mb-0.5 text-neutral-700 dark:text-neutral-300">
										account (address)
									</label>
									<ParameterInput
										param={functionDef.params.find((p) => p.name === "account")!}
										value={batchRows[0]?.account}
										onChange={(value) => onBatchRowChange(0, "account", value)}
										error={undefined}
									/>
								</div>
							</>
						)}
					</div>
					{contractList.length === 0 && (
						<p className="text-xs text-amber-600 dark:text-amber-400">
							No known contracts found. Please check Worker API or Factory connection.
						</p>
					)}
					{showBatchError && (
						<div className="text-xs text-red-600 dark:text-red-400">
							{batchError || batchTxBuilderError}
						</div>
					)}
					{showBatchSuccess && (
						<div className="text-xs text-green-600 dark:text-green-400">
							✅ Batch executed.{" "}
							<a
								href={getExplorerTxUrl(chainId, batchTxHash!)}
								target="_blank"
								rel="noreferrer"
								className="underline"
							>
								View tx
							</a>
						</div>
					)}
				</div>
			)}

			{/* Multi-row batch */}
			{batchMode && !isMultiContract && (
				<div className="mb-3 space-y-2">
					<div className="space-y-2 max-h-48 overflow-y-auto">
						{batchRows.map((row, index) => (
							<div key={index} className="flex gap-2 items-start">
								<BatchRow
									functionDef={functionDef}
									row={row as Record<string, unknown>}
									index={index}
									onRowChange={onBatchRowChange}
									onGuardChange={onBatchRowGuardChange}
								/>
								<button
									type="button"
									onClick={() => onRemoveBatchRow(index)}
									disabled={batchRows.length <= 1}
									className="mt-5 p-1.5 rounded text-neutral-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-40 disabled:cursor-not-allowed"
									aria-label="Remove row"
								>
									<svg
										className="w-4 h-4"
										fill="none"
										viewBox="0 0 24 24"
										stroke="currentColor"
									>
										<path
											strokeLinecap="round"
											strokeLinejoin="round"
											strokeWidth={2}
											d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
										/>
									</svg>
								</button>
							</div>
						))}
					</div>
					<div className="flex gap-2">
						<button
							type="button"
							onClick={onAddBatchRow}
							className="flex-1 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 border border-dashed border-blue-300 dark:border-blue-700 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-950/30"
						>
							+ Add row
						</button>
						{canImportCsv && (
							<>
								<input
									ref={csvFileInputRef}
									type="file"
									accept=".csv"
									onChange={onCsvImport}
									className="hidden"
								/>
								<button
									type="button"
									onClick={() => csvFileInputRef.current?.click()}
									className="py-1.5 px-3 text-xs font-medium text-neutral-600 dark:text-neutral-400 border border-neutral-500 dark:border-neutral-600 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-700"
								>
									Import CSV
								</button>
							</>
						)}
					</div>
					{csvImportError && (
						<div className="text-xs text-amber-600 dark:text-amber-400">
							CSV error: {csvImportError}
						</div>
					)}
					{canImportCsv && (
						<p className="text-[11px] text-neutral-500 dark:text-neutral-400">
							CSV format:{" "}
							{functionDef.name === "purchaseForWeb2User" && "address, quantity"}
							{functionDef.name === "refundForWeb2User" && "tokenId"}
							{functionDef.name === "payProceeds" && "tokenId, isOnchain (true/false)"}
						</p>
					)}
					{showBatchError && (
						<div className="text-xs text-red-600 dark:text-red-400">
							{batchError || batchTxBuilderError}
						</div>
					)}
					{batchTxStatus === "success" && batchTxHash && (
						<div className="text-xs text-green-600 dark:text-green-400">
							✅ Batch executed.{" "}
							<a
								href={getExplorerTxUrl(chainId, batchTxHash)}
								target="_blank"
								rel="noreferrer"
								className="underline"
							>
								View tx
							</a>
						</div>
					)}
				</div>
			)}
		</>
	);
}
