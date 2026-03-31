import { useState, useEffect, useMemo, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useActiveAccount, useActiveWallet, useActiveWalletChain } from "thirdweb/react";
import type { FunctionDefinition, TransactionMode } from "../tx-builder/types";
import { validateParams } from "../tx-builder/validation";
import { useTxBuilder } from "./index";
import { useTransactionStatus } from "./useTransactionStatus";
import type { ModeDetectionResult } from "../tx-builder/mode-detection";
import { proposeSafeTransaction, buildDepositBatchData } from "../safe/proposal";
import { useSafeWallet } from "./useSafeWallet";
import { getSafeAddress } from "../safe/config";
import { useSafeSignerGuard } from "./useFunctionAccessGuard";
import { generateDescription } from "../tx-builder/description";
import { createAuditLog, updateAuditLog } from "../api";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";
import { usePaymentToken } from "./usePaymentToken";
import { formatContractError } from "../tx-builder/decode-revert";

/**
 * useTransactionCard Hook
 * 
 * Manages state and logic for TransactionCard component.
 * Handles both EOA and Safe transaction modes.
 * 
 * Features:
 * - Parameter validation
 * - Gas estimation
 * - Transaction execution (EOA) or proposal (Safe)
 * - Transaction status tracking
 * - Error handling
 * 
 * @param functionDef - Function definition
 * @param transactionMode - Transaction mode ('eoa' or 'safe')
 * @returns Transaction card state and handlers
 */
export function useTransactionCard(
	functionDef: FunctionDefinition,
	transactionMode: TransactionMode = "eoa",
	/** E-7: Pre-computed mode detection so UI and execute use same source. If null, will call detectTransactionMode. */
	modeDetection: ModeDetectionResult | null = null
) {
	const account = useActiveAccount();
	const wallet = useActiveWallet();
	const chain = useActiveWalletChain();
	const queryClient = useQueryClient();
	const { selectedContract } = useSelectedContract();
	const { info: paymentTokenInfo } = usePaymentToken();
	const { safeAddress, isSafeConnected } = useSafeWallet();
	const { sendTransaction, isLoading, error } = useTxBuilder();
	
	// Dynamic: Safe TX Service üzerinden Safe owner kontrolü
	const safeSignerGuard = useSafeSignerGuard();
	const isSafeSignerConnected = safeSignerGuard === true;

	const [params, setParams] = useState<Record<string, any>>({});
	const [errors, setErrors] = useState<Record<string, string>>({});
	const [txHash, setTxHash] = useState<string | null>(null);
	const [localTxStatus, setLocalTxStatus] = useState<
		"idle" | "pending" | "success" | "error"
	>("idle");
	const [auditLogId, setAuditLogId] = useState<string | null>(null);
	const [auditLogStatusSynced, setAuditLogStatusSynced] = useState(false);
	const blockInfoSentRef = useRef(false);

	// Track transaction status - only for EOA transactions
	// Safe transactions don't have on-chain receipts (they're proposals)
	const { status: receiptStatus, error: receiptError, receipt } = useTransactionStatus(
		transactionMode === "safe" && functionDef.requiresSafe ? null : txHash,
	);

	// renounceRole: callerConfirmation = bağlı cüzdan (read-only, otomatik sync)
	useEffect(() => {
		if (functionDef.name === "renounceRole" && account?.address) {
			setParams((prev) => {
				if (prev.callerConfirmation === account.address) return prev;
				return { ...prev, callerConfirmation: account.address };
			});
		}
	}, [functionDef.name, account?.address]);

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

	// Update errors when validation actually changes (using string comparison)
	const errorsKey = useMemo(() => JSON.stringify(validation.errors), [validation.errors]);
	const prevErrorsKeyRef = useRef<string>("");

	useEffect(() => {
		if (errorsKey !== prevErrorsKeyRef.current) {
			prevErrorsKeyRef.current = errorsKey;
			setErrors(validation.errors);
		}
	}, [errorsKey, validation.errors]);

	// Update status based on receipt
	// Note: Safe-required functions don't use receiptStatus here (they are proposals)
	useEffect(() => {
		if (txHash && !functionDef.requiresSafe) {
			// Track receipt status for EOA transactions (and Safe-optional functions)
			if (receiptStatus === "success") {
				setLocalTxStatus("success");
				// Reset form after success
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
		} else if (txHash && functionDef.requiresSafe && localTxStatus === "success") {
			// For Safe-required transactions, reset form after showing success message
			// Keep success message visible for a bit longer (10 seconds) so user can see it
			setTimeout(() => {
				setParams({});
				setLocalTxStatus("idle");
				setTxHash(null);
			}, 10000);
		}
	}, [receiptStatus, txHash, transactionMode, localTxStatus, functionDef.requiresSafe]);

	const handleParamChange = (paramName: string, value: any) => {
		setParams((prev) => ({ ...prev, [paramName]: value }));
		setLocalTxStatus("idle");
		setTxHash(null);
		setAuditLogId(null);
		setAuditLogStatusSynced(false);
	};

	const handleExecute = async (options?: { note?: string }) => {
		if (!account) {
			setErrors({ _general: "Please connect your wallet to execute transactions." });
			return;
		}

		// E-7: Use pre-computed modeDetection when available; otherwise detect (fallback)
		const detection =
			modeDetection ??
			(await import("../tx-builder/mode-detection").then((m) =>
				m.detectTransactionMode(functionDef.name, account.address, {
					resolvedSafeAddress: safeAddress,
					chainId: chain?.id,
				})
			));

		if (!detection || !detection.canExecute) {
			setLocalTxStatus("error");
			const errorMessage = detection?.error || "Cannot execute transaction";
			setErrors({ _general: errorMessage });
			return;
		}

		// Clear previous errors and reset state
		setErrors({});
		setLocalTxStatus("pending");
		setTxHash(null);
		setAuditLogId(null);
		setAuditLogStatusSynced(false);

		try {
			let hash: string;

			// Execute based on detected mode
			if (detection.mode === "safe") {
				// Safe transaction: propose to Safe Transaction Service
				// Works if:
				// 1. Safe wallet is connected directly, OR
				// 2. Safe signer is connected (will propose on behalf of Safe wallet)
				if (!account?.address) {
					throw new Error("Account address not available for Safe transaction");
				}
				
				const configuredSafeAddress = getSafeAddress();
				if (!configuredSafeAddress) {
					throw new Error("Safe address not configured");
				}
				if (!selectedContract?.address) {
					throw new Error("Please select a contract from the navbar");
				}
				
				const safeTxHash = await proposeSafeTransaction(
					selectedContract.address,
					account.address,
					functionDef.name,
					params,
					wallet,
					chain?.id,
					functionDef.name === "deposit" && paymentTokenInfo?.address
						? { paymentTokenForDeposit: paymentTokenInfo.address as `0x${string}` }
						: undefined
				);
				hash = safeTxHash; // Use Safe transaction hash

				// Audit log: Safe proposal
				if (selectedContract.address) {
					const description = generateDescription(functionDef.name, params);
					createAuditLog({
						contractAddress: selectedContract.address,
						contractName: selectedContract.name ?? undefined,
						contractSymbol: selectedContract.symbol ?? undefined,
						functionName: functionDef.name,
						params,
						description,
						note: options?.note ?? "Urgent transaction - detailed explanation could not be added due to urgency",
						mode: "safe",
						safeActionType: "propose",
						safeTxHash,
						fromAddress: account.address,
						status: "pending",
					})
						.then(() => {
							// After audit log is successfully written, trigger widgets
							if (typeof window !== "undefined") {
								window.dispatchEvent(new CustomEvent("audit_log_updated"));
								window.dispatchEvent(new CustomEvent("safe_proposal_created"));
							}
						})
						.catch((e) => {
							console.warn("[useTransactionCard] Failed to create Safe audit log", e);
						});
				}

				// For Safe-required transactions, mark as success immediately after proposal
				// The actual execution will happen later when threshold is met
				// Note: Status will be set after setTxHash based on requiresSafe flag
			} else {
				// EOA transaction: direct execution from signer wallet
				// This works for:
				// - Regular EOA wallets
				// - Safe signers executing non-Safe-required functions
				hash = await sendTransaction(functionDef, params);

				// EOA transaction audit log (pending)
				if (selectedContract?.address) {
					const description = generateDescription(functionDef.name, params);
					createAuditLog({
						contractAddress: selectedContract.address,
						contractName: selectedContract.name ?? undefined,
						contractSymbol: selectedContract.symbol ?? undefined,
						functionName: functionDef.name,
						params,
						description,
						note: options?.note,
						mode: "eoa",
						fromAddress: account.address,
						status: "pending",
						transactionHash: hash,
					})
						.then((res) => {
							if (res?.id) {
								setAuditLogId(res.id);
							}
						})
						.catch((e) => {
							console.warn("[useTransactionCard] Failed to create EOA audit log", e);
						});
					// Trigger immediate refresh for any active useAuditLog hooks
					if (typeof window !== "undefined") {
						window.dispatchEvent(new CustomEvent("audit_log_updated"));
					}
				}

				// For EOA transactions, wait for on-chain confirmation
				setLocalTxStatus("pending");
			}

			setTxHash(hash);
			
			// For Safe-required transactions, mark as success immediately after proposal
			// The actual execution will happen later when threshold is met
			// Only show Safe success messages for functions that require Safe
			if (detection.mode === "safe" && functionDef.requiresSafe) {
				// Safe transaction proposed successfully - show success message immediately
				setLocalTxStatus("success");
			} else {
				// EOA transaction - wait for on-chain confirmation
				setLocalTxStatus("pending");
				// Status will be updated by useTransactionStatus hook for EOA transactions
			}
		} catch (err) {
			setLocalTxStatus("error");
			const errorMessage = formatContractError(err);
			setErrors({ _general: errorMessage });
			console.error("Transaction error:", errorMessage);
		}
	};

	const handleRetry = (note?: string) => {
		// C-4: Retry'da önceki not korunur
		setLocalTxStatus("idle");
		setTxHash(null);
		setErrors({});
		handleExecute({ note });
	};

	const isValid =
		Object.keys(errors).length === 0 &&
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

	// Calculate txStatus: For Safe transactions, use localTxStatus only
	// For EOA transactions, use receiptStatus if available, otherwise localTxStatus
	const txStatus = txHash 
		? (transactionMode === "safe" && functionDef.requiresSafe 
			? localTxStatus 
			: receiptStatus || localTxStatus)
		: localTxStatus;
	
	// Calculate txError: For Safe transactions, use error from hook
	// For EOA transactions, use receiptError if available, otherwise error from hook
	const txError = transactionMode === "safe" && functionDef.requiresSafe
		? error
		: receiptError || error;

	// For Safe propose deposit: batch (approve + deposit) for modal display
	const depositBatch = useMemo(() => {
		if (functionDef.name !== "deposit" || !selectedContract?.address || !paymentTokenInfo?.address) return null;
		const amount = params.amount;
		if (amount === undefined || amount === "") return null;
		try {
			const value = typeof amount === "bigint" ? amount : BigInt(String(amount));
			return buildDepositBatchData(
				selectedContract.address as `0x${string}`,
				paymentTokenInfo.address as `0x${string}`,
				value
			);
		} catch {
			return null;
		}
	}, [functionDef.name, selectedContract?.address, paymentTokenInfo?.address, params.amount]);

	// Sync audit log status with on-chain receipt for EOA transactions
	// I-3: blockNumber ve blockTimestamp receipt'ten alınıp updateAuditLog'a gönderilir
	useEffect(() => {
		if (!txHash || functionDef.requiresSafe || !auditLogId) return;
		// Tam senkronize olduktan sonra çık (status + block bilgisi gönderildi veya block yok)
		if (auditLogStatusSynced && (blockInfoSentRef.current || !receipt)) return;

		if (receiptStatus === "success" || receiptStatus === "error") {
			// E-4: Invalidate contract state cache when tx succeeds
			if (receiptStatus === "success" && selectedContract?.address) {
				queryClient.invalidateQueries({
					queryKey: ["contract-state", selectedContract.address],
				});
			}
			const newStatus = receiptStatus === "success" ? "success" : "fail";
			const updatePayload: Parameters<typeof updateAuditLog>[1] = {
				status: newStatus,
				transactionHash: txHash,
			};
			if (receipt) {
				updatePayload.blockNumber = receipt.blockNumber;
				updatePayload.blockTimestamp = receipt.blockTimestamp > 0n ? receipt.blockTimestamp : undefined;
				blockInfoSentRef.current = true;
			}
			updateAuditLog(auditLogId, updatePayload)
				.catch((e) => {
					console.warn("[useTransactionCard] Failed to update EOA audit log", e);
				})
				.finally(() => {
					setAuditLogStatusSynced(true);
					if (typeof window !== "undefined") {
						window.dispatchEvent(new CustomEvent("audit_log_updated"));
					}
				});
		}
	}, [
		auditLogId,
		auditLogStatusSynced,
		queryClient,
		receipt,
		receiptStatus,
		selectedContract?.address,
		transactionMode,
		txHash,
	]);

	return {
		// State
		params,
		errors,
		txHash,
		txStatus,
		txError,
		isValid,
		isLoading,
		/** When deposit + Safe: { to, data } for MultiSend (approve + deposit) for modal display */
		depositBatch,

		// Actions
		handleParamChange,
		handleExecute,
		handleRetry,
	};
}
