import { useState, useEffect, useMemo, useRef } from "react";
import { useActiveAccount } from "thirdweb/react";
import type { FunctionDefinition } from "../tx-builder/types";
import { validateParams } from "../tx-builder/validation";
import { useTxBuilder, useGasEstimate, useTxHistory } from "./index";
import { useTransactionStatus } from "./useTransactionStatus";

/**
 * Custom hook to manage TransactionCard state and logic
 */
export function useTransactionCard(functionDef: FunctionDefinition) {
	const account = useActiveAccount();
	const { sendTransaction, isLoading, error } = useTxBuilder();
	const { addTransaction, updateTransaction } = useTxHistory();

	const [params, setParams] = useState<Record<string, any>>({});
	const [errors, setErrors] = useState<Record<string, string>>({});
	const [txHash, setTxHash] = useState<string | null>(null);
	const [localTxStatus, setLocalTxStatus] = useState<
		"idle" | "pending" | "success" | "error"
	>("idle");

	// Track transaction status
	const { status: receiptStatus, error: receiptError } = useTransactionStatus(txHash);

	// Memoize params key to detect actual changes
	const paramsKey = useMemo(() => JSON.stringify(params), [params]);

	// Real-time validation - memoized to prevent unnecessary re-renders
	const validation = useMemo(
		() => validateParams(functionDef.params, params),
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

	// Gas estimation using hook
	const {
		gasEstimate,
		isEstimating: isEstimatingGas,
		error: gasError,
	} = useGasEstimate(functionDef, params, validation.valid && allParamsFilled);

	// Update errors when validation actually changes (using string comparison)
	const errorsKey = useMemo(() => JSON.stringify(validation.errors), [validation.errors]);
	const prevErrorsKeyRef = useRef<string>("");

	useEffect(() => {
		if (errorsKey !== prevErrorsKeyRef.current) {
			prevErrorsKeyRef.current = errorsKey;
			setErrors(validation.errors);
		}
	}, [errorsKey, validation.errors]);

	// Update status based on receipt and sync with history
	useEffect(() => {
		if (txHash) {
			if (receiptStatus === "success") {
				setLocalTxStatus("success");
				updateTransaction(txHash, "success");
				// Reset form after success
				setTimeout(() => {
					setParams({});
					setLocalTxStatus("idle");
					setTxHash(null);
				}, 5000);
			} else if (receiptStatus === "error") {
				setLocalTxStatus("error");
				updateTransaction(txHash, "error");
			} else if (receiptStatus === "pending") {
				setLocalTxStatus("pending");
				updateTransaction(txHash, "pending");
			}
		}
	}, [receiptStatus, txHash, updateTransaction]);

	const handleParamChange = (paramName: string, value: any) => {
		setParams((prev) => ({ ...prev, [paramName]: value }));
		setLocalTxStatus("idle");
		setTxHash(null);
	};

	const handleExecute = async () => {
		if (!account) {
			alert("Please connect your wallet");
			return;
		}

		// Clear previous errors and reset state
		setErrors({});
		setLocalTxStatus("pending");
		setTxHash(null);

		try {
			const hash = await sendTransaction(functionDef, params);
			setTxHash(hash);
			setLocalTxStatus("pending");
			
			// Add to transaction history
			addTransaction(functionDef.name, hash, params);
			
			// Status will be updated by useTransactionStatus hook
		} catch (err) {
			setLocalTxStatus("error");
			const errorMessage = err instanceof Error ? err.message : "Transaction failed";
			console.error("Transaction error:", err);
			// Error will be displayed via txError from useTxBuilder hook
		}
	};

	const handleRetry = () => {
		// Reset error state and retry
		setLocalTxStatus("idle");
		setTxHash(null);
		setErrors({});
		handleExecute();
	};

	const isValid =
		Object.keys(errors).length === 0 &&
		gasEstimate !== null &&
		(functionDef.params.length === 0 ||
			functionDef.params.every((p) => {
				const value = params[p.name];
				// For boolean params, check if value is explicitly true or false
				if (p.type === "bool") {
					return value === true || value === false || value === "true" || value === "false";
				}
				// For other types, check if value exists and is not empty string
				return value !== undefined && value !== "";
			}));

	const txStatus = txHash ? receiptStatus || localTxStatus : localTxStatus;
	const txError = receiptError || error;

	return {
		// State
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
		
		// Actions
		handleParamChange,
		handleExecute,
		handleRetry,
	};
}
