"use client";

import { useActiveAccount } from "thirdweb/react";
import { useV1TransactionCard } from "@/lib/hooks/useV1TransactionCard";
import { useV1BatchMode } from "@/lib/hooks/useV1BatchMode";
import { V1ContractStateDisplay } from "./V1ContractStateDisplay";
import { getV1CsvFormat } from "@/lib/tx-builder/v1-csv-import";
import type { V1FunctionDefinition } from "@/lib/tx-builder/v1-types";

// ─── Category icons ─────────────────────────────────────────────────────────────
const CATEGORY_ICONS: Record<string, string> = {
	"nft-operations": "🎨",
	configuration: "⚙️",
	"access-control": "🔐",
};

// ─── Parameter Input ────────────────────────────────────────────────────────────
interface ParamInputProps {
	name: string;
	type: string;
	description?: string;
	placeholder?: string;
	value: unknown;
	error?: string;
	disabled: boolean;
	onChange: (name: string, value: unknown) => void;
}

function ParamInput({
	name,
	type,
	description,
	placeholder,
	value,
	error,
	disabled,
	onChange,
}: ParamInputProps) {
	if (type === "bool") {
		const boolVal =
			value === true || value === "true" ? true
			: value === false || value === "false" ? false
			: null;

		return (
			<div className="space-y-1">
				{description && (
					<p className="text-[11px] text-neutral-500 dark:text-neutral-400">{description}</p>
				)}
				<div className="flex gap-2">
					{([true, false] as const).map((opt) => (
						<button
							key={String(opt)}
							type="button"
							disabled={disabled}
							onClick={() => onChange(name, opt)}
							className={`flex-1 rounded-lg border px-3 py-2 text-sm font-medium transition-colors
								${
									boolVal === opt
										? opt
											? "border-emerald-500 bg-emerald-50 text-emerald-700 dark:border-emerald-400 dark:bg-emerald-950/40 dark:text-emerald-300"
											: "border-rose-500 bg-rose-50 text-rose-700 dark:border-rose-400 dark:bg-rose-950/40 dark:text-rose-300"
										: "border-neutral-500 bg-neutral-100 text-neutral-600 hover:bg-neutral-200 dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-700"
								} disabled:opacity-50 disabled:cursor-not-allowed`}
						>
							{opt ? "true" : "false"}
						</button>
					))}
				</div>
				{error && <p className="text-[11px] text-rose-600 dark:text-rose-400">{error}</p>}
			</div>
		);
	}

	return (
		<div className="space-y-1">
			{description && (
				<p className="text-[11px] text-neutral-500 dark:text-neutral-400">{description}</p>
			)}
			<input
				type={type === "uint256" ? "number" : "text"}
				min={type === "uint256" ? "0" : undefined}
				step={type === "uint256" ? "1" : undefined}
				value={typeof value === "string" || typeof value === "number" ? String(value) : ""}
				onChange={(e) => onChange(name, e.target.value)}
				placeholder={placeholder ?? name}
				disabled={disabled}
				className={`w-full rounded-lg border px-3 py-2 text-sm font-mono transition-colors
					${
						error
							? "border-rose-300 bg-rose-50 focus:ring-rose-400 dark:border-rose-700 dark:bg-rose-950/30"
							: "border-neutral-500 bg-neutral-100 focus:border-blue-400 focus:ring-blue-200 dark:border-neutral-500 dark:bg-neutral-900"
					}
					placeholder:text-neutral-400 placeholder:font-sans
					focus:outline-none focus:ring-1
					disabled:opacity-50 disabled:cursor-not-allowed
					dark:text-neutral-100`}
			/>
			{error && <p className="text-[11px] text-rose-600 dark:text-rose-400">{error}</p>}
		</div>
	);
}

// ─── Status / feedback banners ───────────────────────────────────────────────────
interface TxBannerProps {
	txStatus: string;
	txHash: string | null;
	txError: string | null;
	generalError: string | undefined;
}

function TxBanner({ txStatus, txHash, txError, generalError }: TxBannerProps) {
	if (generalError) {
		return (
			<div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
				⚠️ {generalError}
			</div>
		);
	}
	if (txStatus === "pending") {
		return (
			<div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
				<span className="flex items-center gap-1.5">
					<span className="animate-spin inline-block">⏳</span>
					Transaction pending…
				</span>
			</div>
		);
	}
	if (txStatus === "success") {
		return (
			<div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
				<span>✓ Transaction confirmed</span>
				{txHash && (
					<span className="ml-2 font-mono opacity-70">
						{txHash.slice(0, 10)}…{txHash.slice(-8)}
					</span>
				)}
			</div>
		);
	}
	if (txStatus === "error") {
		return (
			<div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
				⚠️ {txError || "Transaction failed. Please try again."}
			</div>
		);
	}
	return null;
}

// ─── Batch Rows UI ──────────────────────────────────────────────────────────────
interface V1BatchRowsProps {
	functionDef: V1FunctionDefinition;
	batchRows: Record<string, unknown>[];
	isBatchLoading: boolean;
	canImportCsv: boolean;
	csvFileInputRef: React.RefObject<HTMLInputElement | null>;
	csvImportError: string | null;
	onRowChange: (index: number, paramName: string, value: unknown) => void;
	onRemoveRow: (index: number) => void;
	onAddRow: () => void;
	onCsvImport: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

function V1BatchRows({
	functionDef,
	batchRows,
	isBatchLoading,
	canImportCsv,
	csvFileInputRef,
	csvImportError,
	onRowChange,
	onRemoveRow,
	onAddRow,
	onCsvImport,
}: V1BatchRowsProps) {
	const csvFormat = getV1CsvFormat(functionDef.name);

	return (
		<div className="space-y-2">
			<div className="space-y-2 max-h-52 overflow-y-auto">
				{batchRows.map((row, index) => (
					<div
						key={index}
						className="flex gap-2 items-start rounded-lg border border-neutral-500 dark:border-neutral-500 p-2 bg-neutral-100 dark:bg-neutral-900"
					>
						<div className="flex-1 grid grid-cols-1 gap-1.5 min-w-0">
							{functionDef.params.map((param) => (
								<div key={param.name}>
									<label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-0.5">
										<span className="font-mono">{param.name}</span>
									</label>
									<ParamInput
										name={param.name}
										type={param.type}
										placeholder={param.placeholder}
										value={row[param.name]}
										disabled={isBatchLoading}
										onChange={(name, value) => onRowChange(index, name, value)}
									/>
								</div>
							))}
						</div>
						<button
							type="button"
							onClick={() => onRemoveRow(index)}
							disabled={batchRows.length <= 1 || isBatchLoading}
							className="mt-5 p-1.5 rounded text-neutral-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-40 disabled:cursor-not-allowed flex-shrink-0"
							aria-label="Remove row"
						>
							<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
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
					onClick={onAddRow}
					disabled={isBatchLoading}
					className="flex-1 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 border border-dashed border-blue-300 dark:border-blue-700 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-950/30 disabled:opacity-40 disabled:cursor-not-allowed"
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
							disabled={isBatchLoading}
							className="py-1.5 px-3 text-xs font-medium text-neutral-600 dark:text-neutral-400 border border-neutral-500 dark:border-neutral-600 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-700 disabled:opacity-40 disabled:cursor-not-allowed"
						>
							Import CSV
						</button>
					</>
				)}
			</div>

			{csvImportError && (
				<p className="text-xs text-amber-600 dark:text-amber-400">CSV error: {csvImportError}</p>
			)}
			{canImportCsv && csvFormat && (
				<p className="text-[11px] text-neutral-500 dark:text-neutral-400">
					CSV format: {csvFormat}
				</p>
			)}
		</div>
	);
}

// ─── Main component ──────────────────────────────────────────────────────────────
interface V1TransactionCardProps {
	functionDef: V1FunctionDefinition;
}

export function V1TransactionCard({ functionDef }: V1TransactionCardProps) {
	const account = useActiveAccount();
	const {
		params,
		errors,
		txHash,
		txStatus,
		txError,
		isValid,
		isLoading,
		allParamsFilled,
		handleParamChange,
		handleExecute,
	} = useV1TransactionCard(functionDef);

	const supportsBatch = functionDef.supportsBatchMode ?? false;

	const {
		batchMode,
		batchRows,
		batchTxHash,
		batchTxStatus,
		batchError,
		csvImportError,
		csvFileInputRef,
		isBatchValid,
		canImportCsv,
		onBatchModeToggle,
		handleAddBatchRow,
		handleRemoveBatchRow,
		handleBatchRowChange,
		handleCsvImport,
		handleExecuteBatch,
		isBatchLoading,
		batchTxBuilderError,
	} = useV1BatchMode(functionDef);

	const isSinglePending = txStatus === "pending" || isLoading;
	const isBatchPending = batchTxStatus === "pending" || isBatchLoading;
	const canSubmitSingle = !!account && isValid && allParamsFilled && !isSinglePending && !batchMode;
	const canSubmitBatch = !!account && isBatchValid && !isBatchPending && batchMode;

	const borderColor =
		functionDef.dangerLevel === "danger"
			? "border-rose-300 dark:border-rose-700"
			: functionDef.dangerLevel === "warning"
				? "border-amber-300 dark:border-amber-700"
				: "border-neutral-500 dark:border-neutral-500";

	const showBatchError =
		(batchError || batchTxBuilderError) &&
		(batchTxStatus === "error" || !!batchTxBuilderError);

	return (
		<div
			className={`flex flex-col gap-3 rounded-xl border bg-neutral-100 p-4 shadow-sm transition-shadow hover:shadow-md dark:bg-neutral-900 ${borderColor}`}
		>
			{/* Header */}
			<div className="min-w-0">
				<div className="flex items-center gap-1.5 flex-wrap">
					<span className="text-base">{CATEGORY_ICONS[functionDef.category] ?? "📋"}</span>
					<h3 className="font-mono text-sm font-semibold text-neutral-900 dark:text-neutral-100 truncate">
						{functionDef.name}
					</h3>
					{functionDef.dangerLevel === "danger" && (
						<span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-medium text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
							Irreversible
						</span>
					)}
					{functionDef.dangerLevel === "warning" && (
						<span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
							Critical
						</span>
					)}
				</div>
				<p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
					{functionDef.description}
				</p>
			</div>

			{/* On-chain state */}
			{functionDef.statusKeys && functionDef.statusKeys.length > 0 && (
				<V1ContractStateDisplay statusKeys={functionDef.statusKeys} />
			)}

			{/* Batch mode toggle */}
			{supportsBatch && (
				<div className="flex items-center justify-between rounded-lg border border-neutral-500 dark:border-neutral-500 p-2 bg-neutral-100 dark:bg-neutral-900/50">
					<span className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
						Batch mode (EIP-5792)
					</span>
					<button
						type="button"
						role="switch"
						aria-checked={batchMode}
						onClick={onBatchModeToggle}
						disabled={isSinglePending || isBatchPending}
						className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${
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
			)}

			{/* ── Single mode ─────────────────────────────────────────────────────── */}
			{!batchMode && (
				<>
					{/* Parameter inputs */}
					{functionDef.params.length > 0 && (
						<div className="space-y-3 border-t border-neutral-100 pt-3 dark:border-neutral-500">
							{functionDef.params.map((param) => (
								<div key={param.name}>
									<label className="mb-1 block text-xs font-medium text-neutral-700 dark:text-neutral-300">
										<span className="font-mono">{param.name}</span>
										<span className="ml-1.5 text-neutral-400 dark:text-neutral-500 font-sans font-normal">
											({param.type})
										</span>
									</label>
									<ParamInput
										name={param.name}
										type={param.type}
										description={param.description}
										placeholder={param.placeholder}
										value={params[param.name]}
										error={errors[param.name]}
										disabled={isSinglePending}
										onChange={handleParamChange}
									/>
								</div>
							))}
						</div>
					)}

					{/* Execute button */}
					<div className="border-t border-neutral-100 pt-3 dark:border-neutral-500">
						<button
							type="button"
							onClick={() => handleExecute()}
							disabled={!canSubmitSingle}
							className={`w-full rounded-lg px-4 py-2.5 text-sm font-semibold transition-all
								${
									functionDef.dangerLevel === "danger"
										? "bg-rose-600 hover:bg-rose-700 text-white disabled:bg-rose-300 dark:disabled:bg-rose-900/40"
										: "bg-neutral-900 hover:bg-neutral-800 text-white disabled:bg-neutral-300 dark:bg-neutral-100 dark:hover:bg-white dark:text-neutral-900 dark:disabled:bg-neutral-700 dark:disabled:text-neutral-500"
								} disabled:cursor-not-allowed disabled:opacity-60`}
						>
							{isSinglePending ? (
								<span className="flex items-center justify-center gap-2">
									<span className="animate-spin inline-block">⏳</span>
									Executing…
								</span>
							) : (
								"Execute"
							)}
						</button>

						{!account && (
							<p className="mt-1.5 text-center text-xs text-amber-600 dark:text-amber-400">
								Connect wallet to execute
							</p>
						)}
					</div>

					{/* Single tx feedback */}
					{(txStatus !== "idle" || errors._general) && (
						<TxBanner
							txStatus={txStatus}
							txHash={txHash}
							txError={txError}
							generalError={errors._general}
						/>
					)}
				</>
			)}

			{/* ── Batch mode ──────────────────────────────────────────────────────── */}
			{batchMode && (
				<>
					{functionDef.params.length > 0 && (
						<div className="border-t border-neutral-100 pt-3 dark:border-neutral-500">
							<V1BatchRows
								functionDef={functionDef}
								batchRows={batchRows}
								isBatchLoading={isBatchPending}
								canImportCsv={canImportCsv}
								csvFileInputRef={csvFileInputRef}
								csvImportError={csvImportError}
								onRowChange={handleBatchRowChange}
								onRemoveRow={handleRemoveBatchRow}
								onAddRow={handleAddBatchRow}
								onCsvImport={handleCsvImport}
							/>
						</div>
					)}

					{/* Batch execute button */}
					<div className="border-t border-neutral-100 pt-3 dark:border-neutral-500">
						<button
							type="button"
							onClick={handleExecuteBatch}
							disabled={!canSubmitBatch}
							className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-all hover:bg-blue-700 disabled:bg-blue-300 dark:disabled:bg-blue-900/40 disabled:cursor-not-allowed disabled:opacity-60"
						>
							{isBatchPending ? (
								<span className="flex items-center justify-center gap-2">
									<span className="animate-spin inline-block">⏳</span>
									Executing batch…
								</span>
							) : (
								`Execute batch (${batchRows.filter((r) => functionDef.params.every((p) => r[p.name] !== undefined && r[p.name] !== "")).length} rows)`
							)}
						</button>

						{!account && (
							<p className="mt-1.5 text-center text-xs text-amber-600 dark:text-amber-400">
								Connect wallet to execute
							</p>
						)}
					</div>

					{/* Batch feedback */}
					{showBatchError && (
						<div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
							⚠️ {batchError || batchTxBuilderError}
						</div>
					)}
					{batchTxStatus === "success" && batchTxHash && (
						<div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
							<span>✓ Batch confirmed</span>
							<span className="ml-2 font-mono opacity-70">
								{batchTxHash.slice(0, 10)}…{batchTxHash.slice(-8)}
							</span>
						</div>
					)}
					{batchTxStatus === "pending" && (
						<div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
							<span className="flex items-center gap-1.5">
								<span className="animate-spin inline-block">⏳</span>
								Batch pending…
							</span>
						</div>
					)}
				</>
			)}
		</div>
	);
}
