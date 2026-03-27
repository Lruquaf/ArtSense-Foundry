"use client";

import { useState, useCallback, useMemo, useEffect, useRef } from "react";
import { useActiveAccount } from "thirdweb/react";
import { useQueryClient } from "@tanstack/react-query";
import { validateParams } from "@/lib/tx-builder/validation";
import { generateBatchDescription } from "@/lib/tx-builder/description";
import { createAuditLog, updateAuditLog } from "@/lib/api";
import { supportsV1CsvImport, parseV1CsvForFunction } from "@/lib/tx-builder/v1-csv-import";
import { formatContractError } from "@/lib/tx-builder/decode-revert";
import { useV1BatchTxBuilder } from "./useV1BatchTxBuilder";
import { useTransactionStatus } from "./useTransactionStatus";
import { V1_STATUS_QUERY_KEY } from "./useV1ContractStatus";
import { getArtSenseV1Address } from "@fragmented-art/contracts";
import { getV1Network } from "@/lib/config/v1-network";
import type { V1FunctionDefinition } from "@/lib/tx-builder/v1-types";

export interface UseV1BatchModeResult {
	// State
	batchMode: boolean;
	batchRows: Record<string, unknown>[];
	batchTxHash: string | null;
	batchTxStatus: "idle" | "pending" | "success" | "error";
	batchError: string | null;
	csvImportError: string | null;
	csvFileInputRef: React.RefObject<HTMLInputElement | null>;

	// Derived
	isBatchValid: boolean;
	canImportCsv: boolean;

	// Handlers
	onBatchModeToggle: () => void;
	handleAddBatchRow: () => void;
	handleRemoveBatchRow: (index: number) => void;
	handleBatchRowChange: (index: number, paramName: string, value: unknown) => void;
	handleCsvImport: (e: React.ChangeEvent<HTMLInputElement>) => void;
	handleExecuteBatch: () => Promise<void>;

	// External
	isBatchLoading: boolean;
	batchTxBuilderError: string | null;
}

/**
 * State manager for V1 batch mode.
 * V1 is EOA-only and targets a single fixed contract — no Safe or multi-contract support.
 */
export function useV1BatchMode(functionDef: V1FunctionDefinition): UseV1BatchModeResult {
	const account = useActiveAccount();
	const queryClient = useQueryClient();
	const {
		sendV1BatchTransaction,
		isLoading: isBatchLoading,
		error: batchTxBuilderError,
	} = useV1BatchTxBuilder();

	const [batchMode, setBatchMode] = useState(false);
	const [batchRows, setBatchRows] = useState<Record<string, unknown>[]>([{}]);
	const [batchTxHash, setBatchTxHash] = useState<string | null>(null);
	const [batchTxStatus, setBatchTxStatus] = useState<"idle" | "pending" | "success" | "error">(
		"idle",
	);
	const [batchError, setBatchError] = useState<string | null>(null);
	const [batchAuditLogId, setBatchAuditLogId] = useState<string | null>(null);
	const [csvImportError, setCsvImportError] = useState<string | null>(null);
	const csvFileInputRef = useRef<HTMLInputElement>(null);
	const batchAuditLogSyncedRef = useRef(false);
	const batchBlockInfoSentRef = useRef(false);

	const { status: batchReceiptStatus, receipt: batchReceipt } = useTransactionStatus(batchTxHash);

	// Build valid rows from current batch state (filter incomplete rows)
	const buildBatchParamRows = useCallback((): Record<string, unknown>[] => {
		return batchRows.filter((row) =>
			functionDef.params.every((p) => {
				const v = row[p.name];
				if (p.type === "bool") {
					return v === true || v === false || v === "true" || v === "false";
				}
				return v !== undefined && v !== "";
			}),
		);
	}, [batchRows, functionDef.params]);

	const isBatchValid = useMemo(() => {
		if (!batchMode) return false;
		const rows = buildBatchParamRows();
		if (rows.length === 0) return false;
		for (const row of rows) {
			const validation = validateParams(functionDef.params, row);
			if (!validation.valid) return false;
		}
		return true;
	}, [batchMode, buildBatchParamRows, functionDef.params]);

	const canImportCsv = supportsV1CsvImport(functionDef.name) && batchMode;

	const onBatchModeToggle = useCallback(() => {
		setBatchMode((v) => {
			if (!v) {
				setBatchRows((prev) => (prev.length === 0 ? [{}] : prev));
				setCsvImportError(null);
			}
			return !v;
		});
		setBatchTxHash(null);
		setBatchTxStatus("idle");
		setBatchError(null);
	}, []);

	const handleAddBatchRow = useCallback(() => {
		setBatchRows((prev) => [...prev, {}]);
	}, []);

	const handleRemoveBatchRow = useCallback((index: number) => {
		setBatchRows((prev) => prev.filter((_, i) => i !== index));
	}, []);

	const handleBatchRowChange = useCallback(
		(index: number, paramName: string, value: unknown) => {
			setBatchRows((prev) => {
				const next = [...prev];
				next[index] = { ...next[index], [paramName]: value };
				return next;
			});
			setCsvImportError(null);
		},
		[],
	);

	const handleCsvImport = useCallback(
		(e: React.ChangeEvent<HTMLInputElement>) => {
			const file = e.target.files?.[0];
			if (!file || !canImportCsv) return;
			setCsvImportError(null);
			const reader = new FileReader();
			reader.onload = () => {
				const text = String(reader.result ?? "");
				const { rows, errors } = parseV1CsvForFunction(text, functionDef.name);
				if (errors.length > 0) {
					setCsvImportError(errors.join("; "));
					return;
				}
				if (rows.length > 0) {
					setBatchRows(rows);
				}
			};
			reader.readAsText(file, "UTF-8");
			e.target.value = "";
		},
		[canImportCsv, functionDef.name],
	);

	const handleExecuteBatch = useCallback(async () => {
		const paramRows = buildBatchParamRows();
		if (paramRows.length === 0) {
			setBatchError("Add at least one valid row");
			return;
		}
		if (!account?.address) {
			setBatchError("Wallet not connected");
			return;
		}

		const v1Address = getArtSenseV1Address(getV1Network());
		if (!v1Address) {
			setBatchError("ArtSenseV1 contract address is not configured");
			return;
		}

		setBatchError(null);
		setBatchTxStatus("pending");
		setBatchAuditLogId(null);
		batchAuditLogSyncedRef.current = false;
		batchBlockInfoSentRef.current = false;

		const description = generateBatchDescription(functionDef.name, paramRows);

		try {
			const hash = await sendV1BatchTransaction(functionDef, paramRows);
			setBatchTxHash(hash);
			setBatchTxStatus("success");
			setBatchRows([{}]);
			setBatchError(null);

			createAuditLog({
				contractAddress: v1Address,
				contractName: "ArtSenseV1",
				contractSymbol: "ASV1",
				functionName: functionDef.name,
				params: {
					batch: true,
					itemCount: paramRows.length,
					items: paramRows,
					...paramRows[0],
				} as Record<string, unknown>,
				description,
				mode: "eoa",
				fromAddress: account.address,
				status: "pending",
				transactionHash: hash,
			})
				.then((res) => {
					if (res?.id) setBatchAuditLogId(res.id);
					if (typeof window !== "undefined") {
						window.dispatchEvent(new CustomEvent("audit_log_updated"));
					}
				})
				.catch((e) => console.warn("[useV1BatchMode] Audit log failed:", e));
		} catch (err) {
			setBatchTxStatus("error");
			setBatchError(formatContractError(err));
		}
	}, [buildBatchParamRows, functionDef, sendV1BatchTransaction, account?.address]);

	// Sync batch receipt to status and audit log
	useEffect(() => {
		if (
			!batchTxHash ||
			(batchReceiptStatus !== "success" && batchReceiptStatus !== "error")
		)
			return;
		setBatchTxStatus(batchReceiptStatus === "success" ? "success" : "error");
		if (batchReceiptStatus === "success") {
			queryClient.invalidateQueries({ queryKey: V1_STATUS_QUERY_KEY });
		}
		if (!batchAuditLogId) return;
		if (batchAuditLogSyncedRef.current && (batchBlockInfoSentRef.current || !batchReceipt))
			return;

		batchAuditLogSyncedRef.current = true;
		const updatePayload: Parameters<typeof updateAuditLog>[1] = {
			status: batchReceiptStatus === "success" ? "success" : "fail",
			transactionHash: batchTxHash,
		};
		if (batchReceipt) {
			updatePayload.blockNumber = batchReceipt.blockNumber;
			updatePayload.blockTimestamp =
				batchReceipt.blockTimestamp > 0n ? batchReceipt.blockTimestamp : undefined;
			batchBlockInfoSentRef.current = true;
		}
		updateAuditLog(batchAuditLogId, updatePayload)
			.catch((e) => console.warn("[useV1BatchMode] Failed to update batch audit log", e))
			.finally(() => {
				if (typeof window !== "undefined") {
					window.dispatchEvent(new CustomEvent("audit_log_updated"));
				}
			});
	}, [batchTxHash, batchAuditLogId, batchReceiptStatus, batchReceipt, queryClient]);

	// Reset success state after delay so the user can see the result
	useEffect(() => {
		if (batchTxStatus !== "success" || !batchMode) return;
		const t = setTimeout(() => {
			setBatchTxHash(null);
			setBatchAuditLogId(null);
			setBatchTxStatus("idle");
			batchAuditLogSyncedRef.current = false;
			batchBlockInfoSentRef.current = false;
		}, 8000);
		return () => clearTimeout(t);
	}, [batchTxStatus, batchMode]);

	return {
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
		batchTxBuilderError: batchTxBuilderError ?? null,
	};
}
