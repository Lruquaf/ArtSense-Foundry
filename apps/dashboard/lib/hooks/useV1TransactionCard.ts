"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useActiveAccount } from "thirdweb/react";
import { validateParams } from "@/lib/tx-builder/validation";
import { formatContractError } from "@/lib/tx-builder/decode-revert";
import { generateDescription } from "@/lib/tx-builder/description";
import { createAuditLog, updateAuditLog } from "@/lib/api";
import { useV1TxBuilder } from "./useV1TxBuilder";
import { useTransactionStatus } from "./useTransactionStatus";
import { V1_STATUS_QUERY_KEY } from "./useV1ContractStatus";
import type { V1FunctionDefinition } from "@/lib/tx-builder/v1-types";
import type { TxStatus } from "@/lib/tx-builder/types";
import { getArtSenseV1Address } from "@fragmented-art/contracts";
import { getV1Network } from "@/lib/config/v1-network";

/**
 * State manager for a single V1 function card.
 * ArtSenseV1 is Ownable2Step — owner is always a plain EOA, no Safe multisig.
 */
export function useV1TransactionCard(functionDef: V1FunctionDefinition) {
	const account = useActiveAccount();
	const queryClient = useQueryClient();
	const { sendV1Transaction, isLoading } = useV1TxBuilder();

	const [params, setParams] = useState<Record<string, unknown>>({});
	const [errors, setErrors] = useState<Record<string, string>>({});
	const [txHash, setTxHash] = useState<string | null>(null);
	const [localTxStatus, setLocalTxStatus] = useState<TxStatus>("idle");
	const [auditLogId, setAuditLogId] = useState<string | null>(null);
	const [auditLogStatusSynced, setAuditLogStatusSynced] = useState(false);
	const blockInfoSentRef = useRef(false);

	const { status: receiptStatus, error: receiptError, receipt } = useTransactionStatus(txHash);

	// ── Validation ─────────────────────────────────────────────────────────────
	const paramsKey = useMemo(() => JSON.stringify(params), [params]);

	const validation = useMemo(
		() => validateParams(functionDef.params, params as Record<string, unknown>),
		[functionDef.params, paramsKey]
	);

	const allParamsFilled = useMemo(
		() =>
			functionDef.params.length === 0 ||
			functionDef.params.every((p) => {
				const value = params[p.name];
				if (p.type === "bool") {
					return value === true || value === false || value === "true" || value === "false";
				}
				return value !== undefined && value !== "";
			}),
		[functionDef.params, paramsKey]
	);

	const errorsKey = useMemo(() => JSON.stringify(validation.errors), [validation.errors]);
	const prevErrorsKeyRef = useRef<string>("");
	useEffect(() => {
		if (errorsKey !== prevErrorsKeyRef.current) {
			prevErrorsKeyRef.current = errorsKey;
			setErrors(validation.errors);
		}
	}, [errorsKey, validation.errors]);

	// ── Receipt tracking ────────────────────────────────────────────────────────
	useEffect(() => {
		if (!txHash) return;
		if (receiptStatus === "success") {
			setLocalTxStatus("success");
			queryClient.invalidateQueries({ queryKey: V1_STATUS_QUERY_KEY });
			setTimeout(() => {
				setParams({});
				setLocalTxStatus("idle");
				setTxHash(null);
			}, 5000);
		} else if (receiptStatus === "error") {
			setLocalTxStatus("error");
		} else if (receiptStatus === "pending") {
			setLocalTxStatus("pending");
		}
	}, [receiptStatus, txHash, queryClient]);

	// ── Handlers ────────────────────────────────────────────────────────────────
	const handleParamChange = (paramName: string, value: unknown) => {
		setParams((prev) => ({ ...prev, [paramName]: value }));
		setLocalTxStatus("idle");
		setTxHash(null);
		setAuditLogId(null);
		setAuditLogStatusSynced(false);
	};

	const v1Address = getArtSenseV1Address(getV1Network());

	const handleExecute = async () => {
		if (!account) {
			setErrors({ _general: "Please connect your wallet to execute transactions." });
			return;
		}
		if (!v1Address) {
			setErrors({ _general: "ArtSenseV1 contract address is not configured." });
			return;
		}

		setErrors({});
		setLocalTxStatus("pending");
		setTxHash(null);
		setAuditLogId(null);
		setAuditLogStatusSynced(false);

		try {
			const hash = await sendV1Transaction(functionDef, params);

			const description = generateDescription(functionDef.name, params as Record<string, unknown>);
			createAuditLog({
				contractAddress: v1Address,
				contractName: "ArtSenseV1",
				contractSymbol: "ASV1",
				functionName: functionDef.name,
				params,
				description,
				mode: "eoa",
				fromAddress: account.address,
				status: "pending",
				transactionHash: hash,
			})
				.then((res) => {
					if (res?.id) setAuditLogId(res.id);
				})
				.catch((e) => console.warn("[useV1TransactionCard] Audit log create failed", e));

			if (typeof window !== "undefined") {
				window.dispatchEvent(new CustomEvent("audit_log_updated"));
			}

			setTxHash(hash);
			setLocalTxStatus("pending");
		} catch (err) {
			setLocalTxStatus("error");
			setErrors({ _general: formatContractError(err) });
			console.error("[useV1TransactionCard] Error:", formatContractError(err));
		}
	};

	// ── Audit log sync on receipt ───────────────────────────────────────────────
	useEffect(() => {
		if (!txHash || !auditLogId) return;
		if (auditLogStatusSynced && (blockInfoSentRef.current || !receipt)) return;

		if (receiptStatus === "success" || receiptStatus === "error") {
			if (receiptStatus === "success") {
				queryClient.invalidateQueries({ queryKey: V1_STATUS_QUERY_KEY });
			}
			const updatePayload: Parameters<typeof updateAuditLog>[1] = {
				status: receiptStatus === "success" ? "success" : "fail",
				transactionHash: txHash,
			};
			if (receipt) {
				updatePayload.blockNumber = receipt.blockNumber;
				updatePayload.blockTimestamp =
					receipt.blockTimestamp > 0n ? receipt.blockTimestamp : undefined;
				blockInfoSentRef.current = true;
			}
			updateAuditLog(auditLogId, updatePayload)
				.catch((e) => console.warn("[useV1TransactionCard] Audit log update failed", e))
				.finally(() => {
					setAuditLogStatusSynced(true);
					if (typeof window !== "undefined") {
						window.dispatchEvent(new CustomEvent("audit_log_updated"));
					}
				});
		}
	}, [auditLogId, auditLogStatusSynced, receipt, receiptStatus, txHash, queryClient]);

	// ── Derived state ───────────────────────────────────────────────────────────
	const isValid =
		Object.keys(errors).length === 0 &&
		(functionDef.params.length === 0 ||
			functionDef.params.every((p) => {
				const value = params[p.name];
				if (p.type === "bool") {
					return value === true || value === false || value === "true" || value === "false";
				}
				return value !== undefined && value !== "";
			}));

	const txStatus: TxStatus = txHash
		? receiptStatus || localTxStatus
		: localTxStatus;

	return {
		params,
		errors,
		txHash,
		txStatus,
		txError: receiptError || null,
		isValid,
		isLoading,
		allParamsFilled,
		handleParamChange,
		handleExecute,
	};
}
