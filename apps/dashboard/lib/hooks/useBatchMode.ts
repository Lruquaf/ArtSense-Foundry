"use client";

import { useState, useCallback, useMemo, useEffect, useRef } from "react";
import { useActiveAccount, useActiveWallet, useActiveWalletChain } from "thirdweb/react";
import type { FunctionDefinition } from "@/lib/tx-builder/types";
import { validateParams } from "@/lib/tx-builder/validation";
import { generateBatchDescription, generateRoleBatchDescription } from "@/lib/tx-builder/description";
import { proposeSafeBatchTransaction } from "@/lib/safe/proposal";
import { createAuditLog, updateAuditLog } from "@/lib/api";
import { supportsCsvImport, parseCsvForFunction } from "@/lib/tx-builder/csv-import";
import { formatContractError } from "@/lib/tx-builder/decode-revert";
import { useBatchTxBuilder } from "./useBatchTxBuilder";
import { useTransactionStatus } from "./useTransactionStatus";
import { useArtSenseContractList } from "./useArtSenseContractList";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";

export interface UseBatchModeOptions {
	functionDef: FunctionDefinition;
	requiresSafe: boolean;
}

export interface UseBatchModeResult {
	// State
	batchMode: boolean;
	batchRows: Record<string, unknown>[];
	batchRowGuards: Record<number, { hardBlocked: boolean }>;
	batchTxHash: string | null;
	batchTxStatus: "idle" | "pending" | "success" | "error";
	batchError: string | null;
	batchSafeTxHash: string | null;
	csvImportError: string | null;
	csvFileInputRef: React.RefObject<HTMLInputElement | null>;

	// Derived
	buildBatchParamRows: () => Record<string, unknown>[];
	isBatchValid: boolean;
	anyBatchRowHardBlocked: boolean;
	canImportCsv: boolean;

	// Handlers
	setBatchMode: React.Dispatch<React.SetStateAction<boolean>>;
	setBatchError: React.Dispatch<React.SetStateAction<string | null>>;
	onBatchModeToggle: () => void;
	handleAddBatchRow: () => void;
	handleRemoveBatchRow: (index: number) => void;
	handleBatchRowChange: (index: number, paramName: string, value: unknown) => void;
	handleBatchRowGuardChange: (index: number, payload: { hardBlocked: boolean }) => void;
	handleCsvImport: (e: React.ChangeEvent<HTMLInputElement>) => void;
	handleExecuteBatch: (note?: string) => Promise<void>;

	// External
	isBatchLoading: boolean;
	batchTxBuilderError: string | null;
}

export function useBatchMode({ functionDef, requiresSafe }: UseBatchModeOptions): UseBatchModeResult {
	const account = useActiveAccount();
	const wallet = useActiveWallet();
	const chain = useActiveWalletChain();
	const { list: contractList } = useArtSenseContractList();
	const { selectedContract } = useSelectedContract();
	const { sendBatchTransaction, isLoading: isBatchLoading, error: batchTxBuilderError } = useBatchTxBuilder();

	const [batchMode, setBatchMode] = useState(false);
	const [batchRows, setBatchRows] = useState<Record<string, unknown>[]>([{}]);
	const [batchTxHash, setBatchTxHash] = useState<string | null>(null);
	const [batchTxStatus, setBatchTxStatus] = useState<"idle" | "pending" | "success" | "error">("idle");
	const [batchError, setBatchError] = useState<string | null>(null);
	const [batchAuditLogId, setBatchAuditLogId] = useState<string | null>(null);
	const [batchSafeTxHash, setBatchSafeTxHash] = useState<string | null>(null);
	const [csvImportError, setCsvImportError] = useState<string | null>(null);
	const [batchRowGuards, setBatchRowGuards] = useState<Record<number, { hardBlocked: boolean }>>({});
	const csvFileInputRef = useRef<HTMLInputElement>(null);
	const batchAuditLogSyncedRef = useRef(false);
	const batchBlockInfoSentRef = useRef(false);

	const { status: batchReceiptStatus, receipt: batchReceipt } = useTransactionStatus(batchTxHash);

	const supportsBatchMode = functionDef.supportsBatchMode ?? false;
	const batchModeType = functionDef.batchModeType ?? "multi-row";
	const isMultiContract = batchModeType === "multi-contract";
	const isPayProceeds = functionDef.name === "payProceeds";

	const buildBatchParamRows = useCallback((): Record<string, unknown>[] => {
		if (isMultiContract) {
			const row = batchRows[0] ?? {};
			if (functionDef.name === "renounceRole") {
				if (!account?.address || !row.role) return [];
				return [{ role: row.role, callerConfirmation: account.address }];
			}
			if (functionDef.name === "grantRole" || functionDef.name === "revokeRole") {
				if (row.role && row.account) return [row];
				return [];
			}
			return [];
		}
		if (isPayProceeds) {
			return batchRows
				.filter((r) => r.tokenId !== undefined && r.tokenId !== "")
				.map((r) => ({
					tokenId: r.tokenId,
					isOnchain: r.isOnchain !== undefined ? r.isOnchain : true,
				}));
		}
		return batchRows.filter((row) =>
			functionDef.params.every((p) => {
				const v = row[p.name];
				return v !== undefined && v !== "";
			})
		);
	}, [batchRows, isPayProceeds, functionDef.params, functionDef.name, isMultiContract, account?.address]);

	const isBatchValid = useMemo(() => {
		if (!supportsBatchMode || !batchMode) return false;
		if (isMultiContract && contractList.length === 0) return false;
		const rows = buildBatchParamRows();
		if (rows.length === 0) return false;
		for (const row of rows) {
			const validation = validateParams(functionDef.params, row);
			if (!validation.valid) return false;
		}
		return true;
	}, [
		supportsBatchMode,
		batchMode,
		buildBatchParamRows,
		functionDef.params,
		isPayProceeds,
		isMultiContract,
		contractList.length,
	]);

	const anyBatchRowHardBlocked = useMemo(
		() => Object.values(batchRowGuards).some((g) => g?.hardBlocked),
		[batchRowGuards]
	);

	const handleAddBatchRow = useCallback(() => {
		setBatchRows((prev) => {
			const defaultRow = isPayProceeds ? { isOnchain: true } : {};
			return [...prev, defaultRow];
		});
	}, [isPayProceeds]);

	const handleRemoveBatchRow = useCallback((index: number) => {
		setBatchRows((prev) => prev.filter((_, i) => i !== index));
		setBatchRowGuards((prev) => {
			const next: typeof prev = {};
			for (const [key, guard] of Object.entries(prev)) {
				const rowIndex = Number(key);
				if (Number.isNaN(rowIndex) || rowIndex === index) continue;
				const remappedIndex = rowIndex > index ? rowIndex - 1 : rowIndex;
				next[remappedIndex] = guard;
			}
			return next;
		});
	}, []);

	const handleBatchRowChange = useCallback((index: number, paramName: string, value: unknown) => {
		setBatchRows((prev) => {
			const next = [...prev];
			next[index] = { ...next[index], [paramName]: value };
			return next;
		});
		setCsvImportError(null);
	}, []);

	const handleBatchRowGuardChange = useCallback((index: number, payload: { hardBlocked: boolean }) => {
		setBatchRowGuards((prev) => {
			const prevForIndex = prev[index];
			if (prevForIndex?.hardBlocked === payload.hardBlocked) return prev;
			return { ...prev, [index]: payload };
		});
	}, []);

	const canImportCsv = supportsCsvImport(functionDef.name) && batchMode && !isMultiContract;
	const handleCsvImport = useCallback(
		(e: React.ChangeEvent<HTMLInputElement>) => {
			const file = e.target.files?.[0];
			if (!file || !canImportCsv) return;
			setCsvImportError(null);
			const reader = new FileReader();
			reader.onload = () => {
				const text = String(reader.result ?? "");
				const { rows, errors } = parseCsvForFunction(text, functionDef.name);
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
		[canImportCsv, functionDef.name]
	);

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
		setBatchSafeTxHash(null);
	}, []);

	const handleExecuteBatch = useCallback(
		async (note?: string) => {
			const paramRows = buildBatchParamRows();
			if (paramRows.length === 0) {
				setBatchError("Add at least one valid row");
				return;
			}
			if (!account?.address) {
				setBatchError("Wallet not connected");
				return;
			}
			if (isMultiContract && contractList.length === 0) {
				setBatchError("No known contracts found");
				return;
			}
			if (!isMultiContract && !selectedContract?.address) {
				setBatchError("No contract selected");
				return;
			}
			setBatchError(null);
			setBatchTxStatus("pending");
			setBatchAuditLogId(null);

			const isSafeBatch = isMultiContract && requiresSafe;
			const contractCount = isMultiContract ? contractList.length : paramRows.length;
			const description = isMultiContract
				? generateRoleBatchDescription(functionDef.name, contractCount)
				: generateBatchDescription(functionDef.name, paramRows);

			if (isSafeBatch) {
				try {
					const contractAddresses = contractList.map((c) => c.artsense as `0x${string}`);
					const hash = await proposeSafeBatchTransaction(
						contractAddresses,
						account.address,
						functionDef.name,
						paramRows[0] as Record<string, unknown>,
						wallet ?? undefined,
						chain?.id
					);
					createAuditLog({
						contractAddress: contractList[0]?.artsense ?? "",
						contractName: contractList[0]?.name ?? undefined,
						contractSymbol: contractList[0]?.symbol ?? undefined,
						functionName: functionDef.name,
						params: {
							batch: true,
							itemCount: contractCount,
							contracts: contractList.map((c) => c.artsense),
							...paramRows[0],
						} as Record<string, unknown>,
						description,
						note,
						mode: "safe",
						safeActionType: "propose",
						safeTxHash: hash,
						fromAddress: account.address,
						status: "pending",
					})
						.then(() => {
							if (typeof window !== "undefined") {
								window.dispatchEvent(new CustomEvent("audit_log_updated"));
								window.dispatchEvent(new CustomEvent("safe_proposal_created"));
							}
						})
						.catch((e) => console.warn("[useBatchMode] Failed to create Safe batch audit log", e));
					setBatchSafeTxHash(hash);
					setBatchTxStatus("success");
					setBatchRows([{}]);
				} catch (err) {
					setBatchTxStatus("error");
					setBatchError(formatContractError(err));
				}
				return;
			}

			const auditPayload = {
				contractAddress: isMultiContract ? (contractList[0]?.artsense ?? "") : selectedContract!.address,
				contractName: isMultiContract ? contractList[0]?.name : selectedContract?.name,
				contractSymbol: isMultiContract ? contractList[0]?.symbol : selectedContract?.symbol,
				functionName: functionDef.name,
				params: {
					batch: true,
					itemCount: contractCount,
					items: isMultiContract ? contractList.map((c) => c.artsense) : paramRows,
					...paramRows[0],
				} as Record<string, unknown>,
				description,
				note,
				mode: "eoa" as const,
				fromAddress: account.address,
				status: "pending" as const,
			};

			try {
				const hash = await sendBatchTransaction(functionDef, paramRows);
				setBatchTxHash(hash);
				setBatchTxStatus("success");
				setBatchRows([{}]);
				setBatchError(null);
				createAuditLog({ ...auditPayload, transactionHash: hash })
					.then((res) => {
						if (res?.id) setBatchAuditLogId(res.id);
						if (typeof window !== "undefined") {
							window.dispatchEvent(new CustomEvent("audit_log_updated"));
						}
					})
					.catch((e) => {
						console.warn("[useBatchMode] Audit log failed:", e);
					});
			} catch (err) {
				setBatchTxStatus("error");
				setBatchError(formatContractError(err));
			}
		},
		[
			buildBatchParamRows,
			functionDef,
			sendBatchTransaction,
			selectedContract,
			account?.address,
			isMultiContract,
			requiresSafe,
			contractList,
			wallet,
			chain?.id,
		]
	);

	// Sync batch tx receipt status (I-3: blockNumber/blockTimestamp dahil)
	useEffect(() => {
		if (!batchTxHash || (batchReceiptStatus !== "success" && batchReceiptStatus !== "error")) return;
		setBatchTxStatus(batchReceiptStatus === "success" ? "success" : "error");
		if (!batchAuditLogId) return;
		// Receipt gecikmeli gelebilir; block bilgisi gelene kadar veya gelmeyecekse tek seferlik güncelle
		if (batchAuditLogSyncedRef.current && (batchBlockInfoSentRef.current || !batchReceipt)) return;

		batchAuditLogSyncedRef.current = true;
		const newStatus = batchReceiptStatus === "success" ? "success" : "fail";
		const updatePayload: Parameters<typeof updateAuditLog>[1] = {
			status: newStatus,
			transactionHash: batchTxHash,
		};
		if (batchReceipt) {
			updatePayload.blockNumber = batchReceipt.blockNumber;
			updatePayload.blockTimestamp = batchReceipt.blockTimestamp > 0n ? batchReceipt.blockTimestamp : undefined;
			batchBlockInfoSentRef.current = true;
		}
		updateAuditLog(batchAuditLogId, updatePayload)
			.catch((e) => console.warn("[useBatchMode] Failed to update batch audit log", e))
			.finally(() => {
				if (typeof window !== "undefined") {
					window.dispatchEvent(new CustomEvent("audit_log_updated"));
				}
			});
	}, [batchTxHash, batchAuditLogId, batchReceiptStatus, batchReceipt]);

	// Reset batch success state after delay
	useEffect(() => {
		if (batchTxStatus !== "success" || !batchMode) return;
		const t = setTimeout(() => {
			setBatchTxHash(null);
			setBatchAuditLogId(null);
			setBatchSafeTxHash(null);
			setBatchTxStatus("idle");
			batchAuditLogSyncedRef.current = false;
			batchBlockInfoSentRef.current = false;
		}, 8000);
		return () => clearTimeout(t);
	}, [batchTxStatus, batchMode]);

	return {
		batchMode,
		batchRows,
		batchRowGuards,
		batchTxHash,
		batchTxStatus,
		batchError,
		batchSafeTxHash,
		csvImportError,
		csvFileInputRef,
		buildBatchParamRows,
		isBatchValid,
		anyBatchRowHardBlocked,
		canImportCsv,
		setBatchMode,
		setBatchError,
		onBatchModeToggle,
		handleAddBatchRow,
		handleRemoveBatchRow,
		handleBatchRowChange,
		handleBatchRowGuardChange,
		handleCsvImport,
		handleExecuteBatch,
		isBatchLoading,
		batchTxBuilderError: batchTxBuilderError ?? null,
	};
}
