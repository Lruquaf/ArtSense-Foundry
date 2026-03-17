"use client";

import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import type { FunctionDefinition } from "@/lib/tx-builder/types";
import { ParameterInput } from "./ParameterInput";
import { BatchRow } from "./BatchRow";
import { ContractStateDisplay } from "./ContractStateDisplay";
import { SafeTransactionModal } from "./SafeTransactionModal";
import { EOATransactionModal } from "./EOATransactionModal";
import { useTransactionCard, useTransactionStatus, useWalletMintCapacity, useTokenDetails, useFunctionAccessGuard } from "@/lib/hooks";
import { useSafeSignerGuard } from "@/lib/hooks/useFunctionAccessGuard";
import { useContractState } from "@/lib/hooks/useContractState";
import { useErc20Metadata } from "@/lib/hooks/useErc20Metadata";
import { useBatchTxBuilder } from "@/lib/hooks/useBatchTxBuilder";
import { useSafeWallet } from "@/lib/hooks/useSafeWallet";
import { useTransactionMode } from "@/lib/hooks/useTransactionMode";
import { isSafeSigner, SAFE_CONFIG, getSafeAddress } from "@/lib/safe/config";
import { useActiveAccount, useActiveWallet, useActiveWalletChain } from "thirdweb/react";
import { encodeTransaction, prepareTransactionParams } from "@/lib/tx-builder/encoding";
import { getParamTypeLabel } from "@/lib/tx-builder/utils";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";
import { useArtSenseContractList } from "@/lib/hooks/useArtSenseContractList";
import { proposeSafeBatchTransaction } from "@/lib/safe/proposal";
import { generateRoleBatchDescription } from "@/lib/tx-builder/description";
import { validateParams } from "@/lib/tx-builder/validation";
import { generateBatchDescription } from "@/lib/tx-builder/description";
import { createAuditLog, updateAuditLog } from "@/lib/api";
import { BatchTransactionModal } from "./BatchTransactionModal";
import { supportsCsvImport, parseCsvForFunction } from "@/lib/tx-builder/csv-import";
import { formatContractError } from "@/lib/tx-builder/decode-revert";
import { getExplorerTxUrl } from "@/lib/config/explorer";
import { SAFE_APP_BASE, getSafeAppUrl } from "@/lib/safe/config";

/**
 * TransactionCard Component Props
 */
interface TransactionCardProps {
	/** Function definition for the transaction */
	functionDef: FunctionDefinition;
	/** Whether the card should be collapsed by default */
	defaultCollapsed?: boolean;
	/** Whether there is already a pending Safe proposal for this contract */
	hasPendingSafeProposal?: boolean;
	/** Whether Safe proposal list is still loading (blocks Safe-required actions until known) */
	isSafeProposalLoading?: boolean;
}

/**
 * Returns border/background classes for the transaction card based on function and batch mode.
 * - renounceRole: bordo (rose)
 * - grantRole/revokeRole: yeşil–bordo iki renkli çerçeve (sol/üst yeşil, sağ/alt bordo)
 * - requiresSafe: yeşil
 * - supportsBatchMode: sarı (multi-row batch)
 * - default: neutral
 */
function getCardBorderClass(
	functionDef: FunctionDefinition,
	batchMode: boolean
): { wrapper: string; inner: string } {
	const isRenounce = functionDef.name === "renounceRole";
	const isGrantOrRevoke = functionDef.name === "grantRole" || functionDef.name === "revokeRole";

	if (isRenounce) {
		return {
			wrapper: "rounded-xl p-[2px]",
			inner: "rounded-[10px] border-2 border-rose-700 bg-rose-50/30 dark:bg-rose-950/20 dark:border-rose-700 hover:shadow-md transition-all duration-200",
		};
	}
	// grant/revoke: yeşil–bordo iki renkli çerçeve (standart border-2, diğer kartlarla uyumlu)
	if (isGrantOrRevoke) {
		return {
			wrapper: "rounded-xl p-[2px]",
			inner:
				"rounded-[10px] border-2 border-l-green-500 border-t-green-500 border-r-rose-700 border-b-rose-700 bg-white dark:bg-neutral-950 hover:shadow-md transition-all duration-200",
		};
	}
	if (functionDef.requiresSafe) {
		return {
			wrapper: "rounded-xl p-[2px]",
			inner: "rounded-[10px] border-2 border-green-500 bg-green-50/50 dark:bg-green-950/20 dark:border-green-500 hover:shadow-md transition-all duration-200",
		};
	}
	if (functionDef.supportsBatchMode) {
		return {
			wrapper: "rounded-xl p-[2px]",
			inner: "rounded-[10px] border-2 border-yellow-400 bg-yellow-50/30 dark:bg-yellow-950/10 dark:border-yellow-500 hover:shadow-md transition-all duration-200",
		};
	}
	return {
		wrapper: "rounded-xl p-[2px]",
		inner: "rounded-[10px] border-2 border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 hover:shadow-md transition-all duration-200",
	};
}

function shortenAddress(address: string): string {
	if (!address) return "";
	if (address.length < 10) return address;
	return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

/**
 * TransactionCard Component
 * 
 * Displays a transaction card for executing owner functions on the ArtSenseV3 contract.
 * Supports both EOA (Externally Owned Account) and Safe multisig transaction modes.
 * 
 * Features:
 * - Automatic mode detection (EOA vs Safe)
 * - Visual differentiation for Safe-only functions (green border + badge)
 * - Parameter input validation
 * - Transaction execution with proper error handling
 * 
 * @param functionDef - Function definition containing name, params, and metadata
 * @param defaultCollapsed - Whether the card should start collapsed
 */
export function TransactionCard({
	functionDef,
	defaultCollapsed = false,
	hasPendingSafeProposal = false,
	isSafeProposalLoading = false,
}: TransactionCardProps) {
	const [collapsed, setCollapsed] = useState(defaultCollapsed);
	const [showProposeModal, setShowProposeModal] = useState(false);
	const [showEOAModal, setShowEOAModal] = useState(false);
	const [showBatchModal, setShowBatchModal] = useState(false);
	const [pendingNote, setPendingNote] = useState<string | undefined>();
	const [batchMode, setBatchMode] = useState(false);
	const [batchRows, setBatchRows] = useState<Record<string, any>[]>([{}]);
	const [batchTxHash, setBatchTxHash] = useState<string | null>(null);
	const [batchTxStatus, setBatchTxStatus] = useState<"idle" | "pending" | "success" | "error">("idle");
	const [batchError, setBatchError] = useState<string | null>(null);
	const [batchAuditLogId, setBatchAuditLogId] = useState<string | null>(null);
	const [batchSafeTxHash, setBatchSafeTxHash] = useState<string | null>(null);
	const [csvImportError, setCsvImportError] = useState<string | null>(null);
	const [batchRowGuards, setBatchRowGuards] = useState<
		Record<number, { hardBlocked: boolean }>
	>({});
	const csvFileInputRef = useRef<HTMLInputElement>(null);
	const batchAuditLogSyncedRef = useRef(false);
	const account = useActiveAccount();
	const wallet = useActiveWallet();
	const chain = useActiveWalletChain();
	const { isSafeConnected, safeAddress } = useSafeWallet();
	const { list: contractList } = useArtSenseContractList();
	const { sendBatchTransaction, isLoading: isBatchLoading, error: batchTxBuilderError } = useBatchTxBuilder();
	const { status: batchReceiptStatus } = useTransactionStatus(batchTxHash);
	const { selectedContract } = useSelectedContract();

	// Determine if function requires Safe
	const requiresSafe = functionDef.requiresSafe ?? false;
	
	// Check if connected address is a Safe signer
	const isSafeSignerConnected = useMemo(() => {
		return account?.address ? isSafeSigner(account.address) : false;
	}, [account?.address]);

	// E-7: Single source for mode - async detection, UI and execute use same result
	const { mode: transactionMode, modeDetection, isResolving: isModeResolving } = useTransactionMode(functionDef);

	// AccessControl-based guard (OPERATOR_ROLE / DEFAULT_ADMIN_ROLE)
	const accessGuard = useFunctionAccessGuard(functionDef, transactionMode);

	// Safe signer guard: Safe owner listinde misin?
	const safeSignerAllowed = useSafeSignerGuard();

	// Check if transaction can be executed (mode + role guard)
	const canExecute = useMemo(() => {
		// Hard block when access guard explicitly forbids or config is broken
		if (accessGuard.status === "forbidden" || accessGuard.status === "misconfigured") {
			return false;
		}

		// Safe-required fonksiyonlarda, bağlı cüzdan Safe signer değilse execute etme
		if (requiresSafe && safeSignerAllowed === false) {
			return false;
		}

		// E-7: Block until mode is resolved (async Safe detection)
		if (isModeResolving) return false;

		if (requiresSafe) {
			// Safe-required functions: block until proposal state is known
			if (isSafeProposalLoading) return false;
			if (hasPendingSafeProposal) return false;
			return isSafeSignerConnected || isSafeConnected;
		}
		// Other functions: always executable (role guard already applied above)
		return true;
	}, [requiresSafe, isSafeSignerConnected, isSafeConnected, hasPendingSafeProposal, isSafeProposalLoading, isModeResolving, accessGuard.status, safeSignerAllowed]);

	// Use custom hook for all state and logic
	const {
		params,
		errors,
		txHash,
		txStatus,
		txError,
		isValid,
		isLoading,
		depositBatch,
		handleParamChange,
		handleExecute,
		handleRetry,
	} = useTransactionCard(functionDef, transactionMode, modeDetection);

	// Read on-chain state for additional UI guards/warnings based on readChecks
	const { state: contractState } = useContractState(functionDef.readChecks);

	// For setPaymentToken: pre-validate new token decimals via ERC20 metadata
	const newPaymentTokenAddress =
		functionDef.name === "setPaymentToken"
			? (params.newToken as string | undefined)
			: undefined;
	const {
		decimals: newPaymentTokenDecimals,
		error: newPaymentTokenError,
		isLoading: isLoadingNewPaymentToken,
	} = useErc20Metadata(newPaymentTokenAddress);

	// Wallet mint capacity for purchaseForWeb2User (per-wallet maxPerWallet guard)
	const purchaseToAddress =
		functionDef.name === "purchaseForWeb2User"
			? (params.to as string | undefined)
			: undefined;
	const {
		remaining: walletRemainingCapacity,
		maxPerWallet,
		currentBalance: walletCurrentBalance,
		error: walletCapacityError,
	} = useWalletMintCapacity(purchaseToAddress);

	// TokenDetails for single-mode refundForWeb2User / payProceeds (token-level guards)
	const singleTokenId =
		!batchMode &&
		(functionDef.name === "refundForWeb2User" ||
			functionDef.name === "payProceeds")
			? params.tokenId
			: undefined;
	const {
		data: singleTokenDetails,
		error: singleTokenDetailsError,
	} = useTokenDetails(singleTokenId);

	// Derive per-function UI warnings & hard-blocks from params + contractState
	// L-1: Ayrı diziler — uyarılar amber, hard block mesajları kırmızı
	const { uiWarnings, uiHardBlockMessages, uiHardBlock } = useMemo(() => {
		const softWarnings: string[] = [];
		const hardBlockMessages: string[] = [];
		let hardBlock = false;

		const nowSec = Math.floor(Date.now() / 1000);

		const getBigInt = (v: any): bigint | null => {
			if (v === undefined || v === null || v === "") return null;
			try {
				return typeof v === "bigint" ? v : BigInt(String(v));
			} catch {
				return null;
			}
		};

		const getStateBigInt = (key: string): bigint | null => {
			const v = (contractState as any)?.[key];
			if (typeof v === "bigint") return v;
			if (typeof v === "number") return BigInt(v);
			if (typeof v === "string") {
				try {
					return BigInt(v);
				} catch {
					return null;
				}
			}
			return null;
		};

		const getStateBool = (key: string): boolean | null => {
			const v = (contractState as any)?.[key];
			return typeof v === "boolean" ? v : null;
		};

		const push = (msg: string, isHard: boolean) => {
			if (isHard) {
				hardBlockMessages.push(msg);
				hardBlock = true;
			} else {
				softWarnings.push(msg);
			}
		};

		switch (functionDef.name) {
			case "ownerMint": {
				const qty = getBigInt(params.quantity);
				const reservedMinted = getStateBigInt("reservedMinted");
				const reserveSupply = getStateBigInt("RESERVE_SUPPLY");

				if (qty !== null && qty === 0n) {
					push("Quantity must be greater than zero.", true);
				}

				if (qty !== null && reservedMinted !== null && reserveSupply !== null) {
					const remaining = reserveSupply - reservedMinted;
					if (qty > remaining) {
						push(
							`Quantity exceeds remaining reserve supply (${remaining.toString()}).`,
							true,
						);
					}
				}
				break;
			}

			case "purchaseForWeb2User": {
				const qty = getBigInt(params.quantity);
				const publicMinted = getStateBigInt("publicMinted");
				const publicSupply = getStateBigInt("PUBLIC_SUPPLY");
				const dueDate = getStateBigInt("dueDate");

				if (qty !== null && qty === 0n) {
					push("Quantity must be greater than zero.", true);
				}

				// Approximate supply guard: publicMinted + qty <= PUBLIC_SUPPLY
				if (qty !== null && publicMinted !== null && publicSupply !== null) {
					const remaining = publicSupply - publicMinted;
					if (qty > remaining) {
						push(
							`Requested quantity exceeds remaining public supply (${remaining.toString()}).`,
							true,
						);
					}
				}

				// Due date passed → sale/refund period over
				if (dueDate !== null && BigInt(nowSec) > dueDate) {
					push("Sale and refund period has ended (dueDate passed).", true);
				}

				// Wallet maxPerWallet guard using per-wallet capacity hook
				if (qty !== null && purchaseToAddress) {
					if (walletCapacityError) {
						push(
							`Failed to read wallet mint capacity for ${purchaseToAddress}: ${walletCapacityError}`,
							false,
						);
					} else if (
						walletRemainingCapacity !== null &&
						walletRemainingCapacity >= 0n &&
						maxPerWallet !== null
					) {
						if (walletRemainingCapacity === 0n) {
							push(
								`This wallet already reached maxPerWallet (${maxPerWallet.toString()}).`,
								true,
							);
						} else if (qty > walletRemainingCapacity) {
							push(
								`Requested quantity exceeds this wallet's remaining capacity (${walletRemainingCapacity.toString()} of maxPerWallet ${maxPerWallet.toString()}).`,
								true,
							);
						}
					}
				}
				break;
			}

			case "setSaleQuantities": {
				const q1 = getBigInt(params.q1);
				const q2 = getBigInt(params.q2);
				const publicSupply = getStateBigInt("PUBLIC_SUPPLY");

				if (q1 !== null && q2 !== null && publicSupply !== null) {
					if (q1 + q2 !== publicSupply) {
						push(
							"preSaleQty (q1) + openSaleQty (q2) must equal PUBLIC_SUPPLY.",
							true,
						);
					}
				}
				break;
			}

			case "setSalePrices": {
				const p1 = getBigInt(params.p1);
				const p2 = getBigInt(params.p2);
				if (p1 !== null && p2 !== null && p2 < p1) {
					push(
						"Open-sale price (p2) is lower than pre-sale price (p1); please confirm this pricing is intended.",
						false,
					);
				}
				break;
			}

			case "setMaxPerWallet": {
				const v = getBigInt(params.newLimit);
				if (v !== null && v === 0n) {
					push(
						"Setting maxPerWallet to 0 will effectively prevent new mints.",
						false,
					);
				}
				break;
			}

			case "refundForWeb2User": {
				const dueDate = getStateBigInt("dueDate");
				if (dueDate !== null && BigInt(nowSec) > dueDate) {
					push("Refund period has ended (dueDate passed).", true);
				}

				// Token-level guard via getTokenDetails: salePrice must be non-zero (refundable)
				if (singleTokenId !== undefined && singleTokenId !== null) {
					if (singleTokenDetailsError) {
						push(
							`Failed to read token details for refund: ${singleTokenDetailsError}`,
							false,
						);
					} else if (singleTokenDetails) {
						if (singleTokenDetails.tokenInfo.salePrice === 0n) {
							push(
								"Token has no recorded salePrice; it is not refundable.",
								true,
							);
						}
					}
				}
				break;
			}

			case "payProceeds": {
				const dueDate = getStateBigInt("dueDate");
				const proceedsPerToken = getStateBigInt("auctionProceedsPerToken");
				const balance = getStateBigInt("contractPaymentTokenBalance");

				if (dueDate !== null && BigInt(nowSec) <= dueDate) {
					push(
						"Proceeds are not available yet. dueDate must be in the past.",
						true,
					);
				}

				if (proceedsPerToken !== null && proceedsPerToken === 0n) {
					push(
						"Proceeds per token is not set. Please call setAuctionProceeds first.",
						true,
					);
				}

				const isOnchainParam = params.isOnchain;
				const isOnchain =
					typeof isOnchainParam === "boolean"
						? isOnchainParam
						: String(isOnchainParam).toLowerCase() === "true";

				if (
					isOnchain &&
					proceedsPerToken !== null &&
					balance !== null &&
					proceedsPerToken > balance
				) {
					push(
						`Contract paymentToken balance (${balance.toString()}) is lower than auctionProceedsPerToken (${proceedsPerToken.toString()}). On-chain payment will revert.`,
						true,
					);
				}

				// Token-level guard via getTokenDetails: proceedStatus must be false
				if (singleTokenId !== undefined && singleTokenId !== null) {
					if (singleTokenDetailsError) {
						push(
							`Failed to read token details for proceeds: ${singleTokenDetailsError}`,
							false,
						);
					} else if (singleTokenDetails) {
						if (singleTokenDetails.tokenInfo.proceedStatus) {
							push(
								"Proceeds have already been paid for this token (proceedStatus == true).",
								true,
							);
						}
					}
				}
				break;
			}

			case "setDueDate": {
				const currentDueDate = getStateBigInt("dueDate");
				const newDue = getBigInt(params.dueDate);

				if (newDue !== null) {
					const now = BigInt(nowSec);
					if (newDue <= now) {
						push("New dueDate must be in the future.", true);
					}
					if (currentDueDate !== null && newDue < currentDueDate) {
						push(
							"New dueDate is earlier than current one. Changing it backwards may impact ongoing sale/refund flows.",
							false,
						);
					}
				}
				break;
			}

			case "withdraw": {
				const amount = getBigInt(params.amount);
				const balance = getStateBigInt("contractPaymentTokenBalance");

				if (amount !== null && amount === 0n) {
					push("Amount must be greater than zero.", true);
				}

				if (
					amount !== null &&
					balance !== null &&
					amount > balance &&
					balance >= 0n
				) {
					push(
						`Amount exceeds contract paymentToken balance (${balance.toString()}).`,
						true,
					);
				}
				break;
			}

			case "deposit": {
				const amount = getBigInt(params.amount);
				if (amount !== null && amount === 0n) {
					push("Amount must be greater than zero.", true);
				}
				break;
			}

			case "addWalletLimitExcludedWallet": {
				const wallet = params.wallet as string | undefined;
				const list = (contractState as any)?.excludedWallets as string[] | undefined;
				if (wallet && Array.isArray(list)) {
					const exists = list.some(
						(w) => w.toLowerCase() === wallet.toLowerCase(),
					);
					if (exists) {
						push("Wallet is already in the excluded list.", true);
					}
				}
				break;
			}

			case "setPaymentToken": {
				if (newPaymentTokenAddress && newPaymentTokenError) {
					push(
						`Could not read token metadata: ${newPaymentTokenError}`,
						true,
					);
				}

				if (newPaymentTokenAddress && newPaymentTokenDecimals !== undefined) {
					if (newPaymentTokenDecimals !== 6) {
						push(
							`New payment token must have 6 decimals, but reported decimals = ${newPaymentTokenDecimals}.`,
							true,
						);
					}
				}
				break;
			}

			case "setBaseContractURI": {
				const uri = (params.newContractURI as string | undefined)?.trim();
				if (uri && !uri.startsWith("ipfs://") && !uri.startsWith("https://")) {
					push(
						"Contract URI does not start with ipfs:// or https://; please verify the format.",
						false,
					);
				}
				break;
			}

			case "setTokenURIs": {
				const base = (params.newBaseTokenURI as string | undefined)?.trim();
				const fin = (params.newFinalTokenURI as string | undefined)?.trim();
				if (base && !base.startsWith("ipfs://") && !base.startsWith("https://")) {
					push(
						"Base token URI does not start with ipfs:// or https://; please verify the format.",
						false,
					);
				}
				if (fin && !fin.startsWith("ipfs://") && !fin.startsWith("https://")) {
					push(
						"Final token URI does not start with ipfs:// or https://; please verify the format.",
						false,
					);
				}
				break;
			}

			case "removeWalletLimitExcludedWallet": {
				const wallet = params.wallet as string | undefined;
				const list = (contractState as any)?.excludedWallets as string[] | undefined;
				if (wallet && Array.isArray(list)) {
					const exists = list.some(
						(w) => w.toLowerCase() === wallet.toLowerCase(),
					);
					if (!exists) {
						push("Wallet is not in the excluded list.", true);
					}
				}
				break;
			}

			default:
				break;
		}

		return {
			uiWarnings: softWarnings,
			uiHardBlockMessages,
			uiHardBlock,
		};
	}, [
		functionDef.name,
		functionDef.readChecks,
		params,
		contractState,
		purchaseToAddress,
		walletCapacityError,
		walletRemainingCapacity,
		maxPerWallet,
		singleTokenId,
		singleTokenDetailsError,
		singleTokenDetails,
		newPaymentTokenAddress,
		newPaymentTokenError,
		newPaymentTokenDecimals,
	]);

	// Prepare transaction data for Safe propose modal only (skip encoding in EOA mode)
	const transactionData = useMemo(() => {
		if (transactionMode !== "safe" || !requiresSafe) return "0x";
		if (!isValid || Object.keys(params).length === 0) return "0x";
		try {
			const preparedParams = prepareTransactionParams(functionDef.name, params);
			return encodeTransaction(functionDef.name, preparedParams);
		} catch {
			return "0x";
		}
	}, [transactionMode, requiresSafe, functionDef.name, params, isValid]);

	const supportsBatchMode = functionDef.supportsBatchMode ?? false;
	const batchModeType = functionDef.batchModeType ?? "multi-row";
	const isMultiContract = batchModeType === "multi-contract";
	const isPayProceeds = functionDef.name === "payProceeds";

	const buildBatchParamRows = useCallback((): Record<string, any>[] => {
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
		[batchRowGuards],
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
			// Keep guards aligned with shifted row indices after removal.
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

	const handleBatchRowChange = useCallback((index: number, paramName: string, value: any) => {
		setBatchRows((prev) => {
			const next = [...prev];
			next[index] = { ...next[index], [paramName]: value };
			return next;
		});
		setCsvImportError(null);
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

	const handleExecuteBatch = useCallback(async (note?: string) => {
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
			// Multi-contract + Safe: propose to Safe (grantRole, revokeRole)
			try {
				const contractAddresses = contractList.map((c) => c.artsense as `0x${string}`);
				const hash = await proposeSafeBatchTransaction(
					contractAddresses,
					account.address,
					functionDef.name,
					paramRows[0],
					wallet ?? undefined,
					chain?.id
				);
				createAuditLog({
					contractAddress: contractList[0]?.artsense ?? "",
					contractName: contractList[0]?.name ?? undefined,
					contractSymbol: contractList[0]?.symbol ?? undefined,
					functionName: functionDef.name,
					params: { batch: true, itemCount: contractCount, contracts: contractList.map((c) => c.artsense), ...paramRows[0] } as Record<string, unknown>,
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
							// Audit log ve pending Safe listesi, kayıt gerçekten oluşturulduktan sonra yenilensin
							window.dispatchEvent(new CustomEvent("audit_log_updated"));
							window.dispatchEvent(new CustomEvent("safe_proposal_created"));
						}
					})
					.catch((e) => console.warn("[TransactionCard] Failed to create Safe batch audit log", e));
				setBatchSafeTxHash(hash);
				setBatchTxStatus("success");
				setShowBatchModal(false);
				setBatchRows([{}]);
			} catch (err) {
				setBatchTxStatus("error");
				setBatchError(formatContractError(err));
			}
			return;
		}

		// EOA batch: İşlemi gönder, hemen modalı kapat ve kartı success göster; audit log arka planda.
		const auditPayload = {
			contractAddress: isMultiContract ? (contractList[0]?.artsense ?? "") : selectedContract!.address,
			contractName: isMultiContract ? contractList[0]?.name : selectedContract?.name,
			contractSymbol: isMultiContract ? contractList[0]?.symbol : selectedContract?.symbol,
			functionName: functionDef.name,
			params: { batch: true, itemCount: contractCount, items: isMultiContract ? contractList.map((c) => c.artsense) : paramRows, ...paramRows[0] } as Record<string, unknown>,
			description,
			note,
			mode: "eoa" as const,
			fromAddress: account.address,
			status: "pending" as const,
		};

		try {
			const hash = await sendBatchTransaction(functionDef, paramRows);
			// UX: Close modal immediately and reset form; show card as success (also updated after receipt)
			setBatchTxHash(hash);
			setBatchTxStatus("success");
			setShowBatchModal(false);
			setBatchRows([{}]);
			setBatchError(null);
			// Audit log arka planda; API yanıt vermese bile modal kapalı ve akış tamamlanmış olur
			createAuditLog({ ...auditPayload, transactionHash: hash })
				.then((res) => {
					if (res?.id) setBatchAuditLogId(res.id);
					if (typeof window !== "undefined") {
						window.dispatchEvent(new CustomEvent("audit_log_updated"));
					}
				})
				.catch((e) => {
					console.warn("[TransactionCard] Audit log kaydedilemedi (API erişilemiyor olabilir):", e);
				});
		} catch (err) {
			const errMsg = formatContractError(err);
			console.error("[TransactionCard] handleExecuteBatch error:", err);
			setBatchTxStatus("error");
			setBatchError(errMsg);
			return;
		}
	}, [buildBatchParamRows, functionDef, sendBatchTransaction, selectedContract, account?.address, isMultiContract, requiresSafe, contractList, wallet, chain?.id]);

	// Sync batch tx receipt status: kartı receipt'e göre güncelle; audit log varsa onu da güncelle
	useEffect(() => {
		if (!batchTxHash || (batchReceiptStatus !== "success" && batchReceiptStatus !== "error")) {
			return;
		}
		// Kart durumunu her zaman receipt'e göre güncelle (audit log yoksa bile "Executing batch..." kalmasın)
		setBatchTxStatus(batchReceiptStatus === "success" ? "success" : "error");
		if (!batchAuditLogId) return;
		if (batchAuditLogSyncedRef.current) return;
		batchAuditLogSyncedRef.current = true;
		const newStatus = batchReceiptStatus === "success" ? "success" : "fail";
		updateAuditLog(batchAuditLogId, { status: newStatus })
			.catch((e) => console.warn("[TransactionCard] Failed to update batch audit log", e))
			.finally(() => {
				if (typeof window !== "undefined") {
					window.dispatchEvent(new CustomEvent("audit_log_updated"));
				}
			});
	}, [batchTxHash, batchAuditLogId, batchReceiptStatus]);

	// Batch success sonrası bir süre gösterip idle'a dön (hem Safe hem EOA; tek akış)
	useEffect(() => {
		if (batchTxStatus !== "success" || !batchMode) return;
		const t = setTimeout(() => {
			setBatchTxHash(null);
			setBatchAuditLogId(null);
			setBatchSafeTxHash(null);
			setBatchTxStatus("idle");
			batchAuditLogSyncedRef.current = false;
		}, 8000);
		return () => clearTimeout(t);
	}, [batchTxStatus, batchMode]);

	// Handle execute with modal for Safe transactions
	const handleExecuteWithModal = () => {
		if (supportsBatchMode && batchMode) {
			// Batch mode: batch modal kullan (paramRows batchRows'dan gelir; Safe propose da handleExecuteBatch ile yapılır)
			setShowBatchModal(true);
		} else if (requiresSafe && transactionMode === "safe") {
			// Single mode Safe: propose modal
			setShowProposeModal(true);
		} else {
			// For EOA transactions, open confirmation + note modal first
			setShowEOAModal(true);
		}
	};

	// Handle Safe modal confirm - keep modal open during MetaMask interaction
	const handleModalConfirm = async (note?: string) => {
		try {
			setPendingNote(note);
			// Execute transaction - this will trigger MetaMask popup
			// Modal stays open during this process
			await handleExecute({ note });
			// Close modal after successful execution
			setShowProposeModal(false);
		} catch (error) {
			// Keep modal open on error - error will be shown in modal
			// Error is already captured by handleExecute and set in errors._general
			// Modal will display it via the error prop
			console.error("[TransactionCard] Modal confirm error:", error);
			// Don't close modal so user can see the error
		}
	};

	const borderClasses = getCardBorderClass(functionDef, batchMode);

	return (
		<div className={borderClasses.wrapper}>
			<div className={`${borderClasses.inner} ${collapsed ? "p-2" : "p-3"}`}>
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
				{/* Batch mode toggle - for functions that support it (including Safe-required role batch) */}
				{supportsBatchMode && (
					<div className="mb-3 flex items-center justify-between rounded-lg border border-neutral-200 dark:border-neutral-700 p-2 bg-neutral-50 dark:bg-neutral-900/50">
						<span className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
							Batch mode (EIP-5792 / 7702)
						</span>
						<button
							type="button"
							role="switch"
							aria-checked={batchMode}
							onClick={() => {
								setBatchMode((v) => !v);
								// L-2: Batch mode kapatılıp açılınca satırları sıfırlama — form girişi korunur
								if (!batchMode) {
									// Sadece batch'e ilk geçişte boş satır; zaten veri varsa koru
									setBatchRows((prev) => (prev.length === 0 ? [{}] : prev));
									setCsvImportError(null);
								}
								setBatchTxHash(null);
								setBatchTxStatus("idle");
								setBatchError(null);
								setBatchSafeTxHash(null);
							}}
							className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ${
								batchMode ? "bg-blue-600" : "bg-neutral-300 dark:bg-neutral-600"
							}`}
						>
							<span
								className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition ${
									batchMode ? "translate-x-4" : "translate-x-0.5"
								}`}
							/>
						</button>
					</div>
				)}

				{/* Single mode: parameters */}
				{!batchMode && functionDef.params.length > 0 && (
					<div className="space-y-1.5 mb-2">
						{functionDef.params.map((param) => {
							// renounceRole: callerConfirmation read-only (connected wallet)
							if (functionDef.name === "renounceRole" && param.name === "callerConfirmation") {
								return (
									<div key={param.name}>
										<label className="block text-xs font-medium mb-0.5 text-neutral-700 dark:text-neutral-300">
											{param.name}{" "}
											<span className="text-neutral-500 dark:text-neutral-500">
												(connected wallet)
											</span>
										</label>
										<div className="px-3 py-2 rounded border border-neutral-200 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-800 text-xs font-mono text-neutral-600 dark:text-neutral-400">
											{account?.address ? `${account.address.slice(0, 10)}...${account.address.slice(-8)}` : "Connect wallet"}
										</div>
									</div>
								);
							}
							return (
								<div key={param.name}>
									<label className="block text-xs font-medium mb-0.5 text-neutral-700 dark:text-neutral-300">
										{param.name}{" "}
										<span className="text-neutral-500 dark:text-neutral-500">
											({getParamTypeLabel(param)})
										</span>
									</label>
									<ParameterInput
										param={param}
										value={params[param.name]}
										onChange={(value) => handleParamChange(param.name, value)}
										error={errors[param.name]}
										balancePayerAddress={
											functionDef.name === "deposit" && param.name === "amount"
												? (getSafeAddress() ?? undefined)
												: undefined
										}
									/>
									{param.description && (
										<p className="text-xs text-neutral-500 mt-0.5 dark:text-neutral-500 line-clamp-1">
											{param.description}
										</p>
									)}
								</div>
							);
						})}
					</div>
				)}

				{/* Batch mode: multi-contract (role batch) */}
				{batchMode && supportsBatchMode && isMultiContract && (
					<div className="mb-3 space-y-2">
						<div className="rounded-lg border border-neutral-200 dark:border-neutral-700 p-2 bg-neutral-50 dark:bg-neutral-900/50">
							<p className="text-xs text-neutral-600 dark:text-neutral-400">
								Apply to all known contracts ({contractList.length} contracts)
							</p>
						</div>
						<div className="space-y-2 rounded-lg border border-neutral-200 dark:border-neutral-700 p-2 bg-white dark:bg-neutral-900">
							{functionDef.name === "renounceRole" ? (
								<>
									<div>
										<label className="block text-xs font-medium mb-0.5 text-neutral-700 dark:text-neutral-300">
											role ({getParamTypeLabel(functionDef.params.find((p) => p.name === "role")!)})
										</label>
										<ParameterInput
											param={functionDef.params.find((p) => p.name === "role")!}
											value={batchRows[0]?.role}
											onChange={(value) => handleBatchRowChange(0, "role", value)}
											error={undefined}
										/>
									</div>
									<div>
										<label className="block text-xs font-medium mb-0.5 text-neutral-700 dark:text-neutral-300">
											callerConfirmation (connected wallet)
										</label>
										<div className="px-3 py-2 rounded border border-neutral-200 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-800 text-xs font-mono text-neutral-600 dark:text-neutral-400">
											{account?.address ? `${account.address.slice(0, 10)}...${account.address.slice(-8)}` : "Connect wallet"}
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
											onChange={(value) => handleBatchRowChange(0, "role", value)}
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
											onChange={(value) => handleBatchRowChange(0, "account", value)}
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
						{(batchError || batchTxBuilderError) && (batchTxStatus === "error" || batchTxBuilderError) && (
							<div className="text-xs text-red-600 dark:text-red-400">
								{batchError || batchTxBuilderError}
							</div>
						)}
						{batchTxStatus === "success" && batchTxHash && !requiresSafe && (
							<div className="text-xs text-green-600 dark:text-green-400">
								✅ Batch executed.{" "}
								<a href={getExplorerTxUrl(chain?.id, batchTxHash)} target="_blank" rel="noreferrer" className="underline">
									View tx
								</a>
							</div>
						)}
					</div>
				)}

				{/* Batch mode: multiple rows (multi-row) */}
				{batchMode && supportsBatchMode && !isMultiContract && (
					<div className="mb-3 space-y-2">
						<div className="space-y-2 max-h-48 overflow-y-auto">
							{batchRows.map((row, index) => (
								<div key={index} className="flex gap-2 items-start">
									<BatchRow
										functionDef={functionDef}
										row={row}
										index={index}
										onRowChange={handleBatchRowChange}
										onGuardChange={(i, payload) =>
											setBatchRowGuards((prev) => {
												const prevForIndex = prev[i];
												// Aynı guard değerini tekrar set ederek gereksiz render döngüsü oluşturma
												if (prevForIndex?.hardBlocked === payload.hardBlocked) {
													return prev;
												}
												return {
													...prev,
													[i]: payload,
												};
											})
										}
									/>
									<button
										type="button"
										onClick={() => handleRemoveBatchRow(index)}
										disabled={batchRows.length <= 1}
										className="mt-5 p-1.5 rounded text-neutral-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-40 disabled:cursor-not-allowed"
										aria-label="Remove row"
									>
										<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
									</button>
								</div>
							))}
						</div>
						<div className="flex gap-2">
							<button
								type="button"
								onClick={handleAddBatchRow}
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
										onChange={handleCsvImport}
										className="hidden"
									/>
									<button
										type="button"
										onClick={() => csvFileInputRef.current?.click()}
										className="py-1.5 px-3 text-xs font-medium text-neutral-600 dark:text-neutral-400 border border-neutral-300 dark:border-neutral-600 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-800"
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
								CSV format: {functionDef.name === "purchaseForWeb2User" && "address, quantity"}
								{functionDef.name === "refundForWeb2User" && "tokenId"}
								{functionDef.name === "payProceeds" && "tokenId, isOnchain (true/false)"}
							</p>
						)}
						{(batchError || batchTxBuilderError) && (batchTxStatus === "error" || batchTxBuilderError) && (
							<div className="text-xs text-red-600 dark:text-red-400">
								{batchError || batchTxBuilderError}
							</div>
						)}
						{batchTxStatus === "success" && batchTxHash && (
							<div className="text-xs text-green-600 dark:text-green-400">
								✅ Batch executed.{" "}
								<a href={getExplorerTxUrl(chain?.id, batchTxHash)} target="_blank" rel="noreferrer" className="underline">
									View tx
								</a>
							</div>
						)}
					</div>
				)}

				{/* Contract State Display */}
				<ContractStateDisplay functionDef={functionDef} />

				{/* Derived UI warnings & hard blocks (L-1: uyarılar amber, bloklar kırmızı) */}
				{uiHardBlockMessages.length > 0 && (
					<div className="mb-2 space-y-1 rounded-lg p-2 bg-red-50 border border-red-200 dark:bg-red-900/20 dark:border-red-800">
						{uiHardBlockMessages.map((msg, idx) => (
							<p
								key={`hard-${idx}`}
								className="text-xs text-red-800 dark:text-red-200 font-medium"
							>
								🚫 {msg}
							</p>
						))}
					</div>
				)}
				{uiWarnings.length > 0 && (
					<div className="mb-2 space-y-1">
						{uiWarnings.map((w, idx) => (
							<p
								key={idx}
								className="text-xs text-amber-600 dark:text-amber-400"
							>
								⚠️ {w}
							</p>
						))}
					</div>
				)}

				{/* Warnings */}
				{functionDef.requiresApproval && (
					<div className="mb-2 rounded-lg p-2 bg-yellow-50 border border-yellow-200 text-xs dark:bg-yellow-900/20 dark:border-yellow-800">
						⚠️ Requires ERC20 approval
					</div>
				)}

				{/* Safe Wallet Requirement / Pending Proposal Warning */}
				{requiresSafe &&
					!canExecute &&
					safeSignerAllowed !== false &&
					accessGuard.status !== "misconfigured" && (
					<div className="mb-2 rounded-lg p-2 bg-amber-50 border border-amber-200 text-xs text-amber-800 dark:bg-amber-900/20 dark:border-amber-800 dark:text-amber-200">
						{hasPendingSafeProposal
							? "⚠️ There is already a pending Safe proposal for this contract. Please execute or cancel the existing proposal before creating a new one."
							: "⚠️ Safe wallet connection required. Please connect a Safe signer wallet or the Safe wallet itself to execute this transaction."}
					</div>
				)}

				{/* Role-based access guard (OPERATOR_ROLE / DEFAULT_ADMIN_ROLE) */}
				{!requiresSafe && accessGuard.status === "forbidden" && (
					<div className="mb-2 rounded-lg p-2 bg-red-50 border border-red-200 text-xs text-red-800 dark:bg-red-900/20 dark:border-red-800 dark:text-red-200">
						{accessGuard.reason ??
							"You do not have the required role to call this function."}
					</div>
				)}
				{requiresSafe && accessGuard.status === "misconfigured" && (
					<div className="mb-2 rounded-lg p-2 bg-red-50 border border-red-200 text-xs text-red-800 dark:bg-red-900/20 dark:border-red-800 dark:text-red-200">
						{accessGuard.reason ??
							"Safe configuration does not have the required role for this function. Please check Safe & contract roles."}
					</div>
				)}
				{requiresSafe && safeSignerAllowed === false && (
					<div className="mb-2 rounded-lg p-2 bg-red-50 border border-red-200 text-xs text-red-800 dark:bg-red-900/20 dark:border-red-800 dark:text-red-200">
						This wallet is not in the connected Safe&apos;s owner/signer list. Please connect as a Safe signer.
					</div>
				)}


				{/* Error Display */}
				{(txError || errors._general) && txStatus === "error" && (
					<div className={`mb-2 p-1.5 rounded text-xs ${
						requiresSafe && transactionMode === "safe"
							? "bg-red-50 border border-red-200 text-red-800 dark:bg-red-900/20 dark:border-red-800 dark:text-red-200"
							: "bg-red-50 border border-red-200 text-red-800 dark:bg-red-900/20 dark:border-red-800 dark:text-red-200"
					}`}>
						<div className="flex items-start gap-1.5">
							<span>❌</span>
							<div className="flex-1">
								{requiresSafe && transactionMode === "safe" ? (
									<>
										<div className="font-medium mb-0.5">Safe Transaction Failed</div>
										<div>{txError || errors._general}</div>
										<div className="text-xs mt-1 opacity-75">
											The transaction proposal could not be created. Please check your Safe configuration and try again.
										</div>
									</>
								) : (
									<>
										<div className="font-medium mb-0.5">Transaction Failed</div>
										<div>{txError || errors._general}</div>
									</>
								)}
							</div>
						</div>
					</div>
				)}

				{/* Execute/Retry Button */}
				{txStatus === "error" ? (
					<div className="space-y-2">
						<button
							onClick={() => handleRetry(pendingNote)}
							disabled={isLoading}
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
						onClick={handleExecuteWithModal}
						disabled={
							batchMode
								? !isBatchValid ||
								  isBatchLoading ||
								  batchTxStatus === "pending" ||
								  !canExecute ||
								  anyBatchRowHardBlocked
								: !isValid || isLoading || txStatus === "pending" || !canExecute || uiHardBlock
						}
						className={`w-full py-2 px-3 rounded-lg text-xs font-medium transition-colors ${
							(batchMode ? isBatchValid && !isBatchLoading && batchTxStatus !== "pending" && canExecute : isValid && !isLoading && txStatus !== "pending" && canExecute)
								? requiresSafe && isSafeConnected
									? "bg-green-600 hover:bg-green-700 text-white"
									: "bg-blue-600 hover:bg-blue-700 text-white"
								: "bg-neutral-200 text-neutral-500 cursor-not-allowed dark:bg-neutral-800 dark:text-neutral-400"
						}`}
					>
						{isBatchLoading || (batchMode && batchTxStatus === "pending") ? (
							<span className="flex items-center justify-center gap-1.5">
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
								Executing batch...
							</span>
						) : !batchMode && (isLoading || txStatus === "pending") ? (
							<span className="flex items-center justify-center gap-1.5">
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
								{requiresSafe && transactionMode === "safe" ? "Proposing..." : "Executing..."}
							</span>
						) : batchMode && batchSafeTxHash && requiresSafe && isMultiContract ? (
							<span className="flex items-center justify-center gap-1.5">
								✅ Proposed!
								<span className="text-xs opacity-90">
									(Safe TX:{" "}
									<a
										href={getSafeAppUrl(safeAddress || "", "transaction", `multisig_${safeAddress || ""}_${batchSafeTxHash}`)}
										target="_blank"
										rel="noreferrer"
										className="underline opacity-90 hover:opacity-100"
										onClick={(e) => e.stopPropagation()}
									>
										{shortenAddress(batchSafeTxHash)}
									</a>
									)
								</span>
							</span>
						) : txStatus === "success" ? (
							<span className="flex items-center justify-center gap-1.5">
								✅ {requiresSafe && transactionMode === "safe" ? "Proposed!" : "Success!"}
								{txHash && requiresSafe && transactionMode === "safe" ? (
									<span className="text-xs opacity-90">
										(Safe TX:{" "}
										<a
											href={getSafeAppUrl(safeAddress || "", "transaction", `multisig_${safeAddress || ""}_${txHash}`)}
											target="_blank"
											rel="noreferrer"
											className="underline opacity-90 hover:opacity-100"
											onClick={(e) => e.stopPropagation()}
										>
											{shortenAddress(txHash)}
										</a>
										)
									</span>
								) : txHash ? (
									<a
										href={getExplorerTxUrl(chain?.id, txHash)}
										target="_blank"
										rel="noreferrer"
										className="underline opacity-90 hover:opacity-100"
										onClick={(e) => e.stopPropagation()}
									>
										View
									</a>
								) : null}
							</span>
						) : batchMode && isMultiContract ? (
							requiresSafe ? "Propose Transaction" : `Execute batch (${contractList.length} contracts)`
						) : batchMode ? (
							`Execute batch (${buildBatchParamRows().length} items)`
						) : requiresSafe ? (
							"Propose Transaction"
						) : (
							"Execute"
						)}
					</button>
				)}

				{/* Transaction Hash / Success Message - Safe proposals (single or batch) */}
				{((txHash && txStatus === "success" && requiresSafe && transactionMode === "safe" && !batchMode) ||
					(batchSafeTxHash && batchMode && requiresSafe && isMultiContract)) && (
					<div className="mt-2 rounded-lg border border-green-200 bg-green-50 p-2 text-xs dark:border-green-800 dark:bg-green-950/40">
						<div className="space-y-1">
							<div className="font-medium text-green-800 dark:text-green-200">
								✓ Transaction Proposed Successfully
							</div>
							<div className="text-green-700 dark:text-green-300">
								Waiting for {SAFE_CONFIG.THRESHOLD - 1} more signature(s) before execution.
							</div>
							<div className="flex items-center gap-2 pt-1">
								<span className="text-green-600 dark:text-green-400">Safe TX:</span>
								<a
									href={getSafeAppUrl(safeAddress || "", "home")}
									target="_blank"
									rel="noreferrer"
									className="font-mono text-green-600 underline hover:text-green-800 dark:text-green-400 dark:hover:text-green-200"
								>
									{shortenAddress(batchSafeTxHash ?? txHash ?? "")}
								</a>
							</div>
						</div>
					</div>
				)}
				</div>
			)}

			{/* Safe Transaction Propose Modal */}
			{requiresSafe && transactionMode === "safe" && (
				<SafeTransactionModal
					isOpen={showProposeModal}
					onClose={() => {
						if (!isLoading) {
							setShowProposeModal(false);
						}
					}}
					onConfirm={handleModalConfirm}
					isLoading={isLoading}
					mode="propose"
					currentSigner={account?.address}
					functionDef={functionDef}
					params={params}
					data={transactionData}
					depositBatch={depositBatch ?? undefined}
					error={txError || errors._general}
				/>
			)}

			{/* EOA Transaction Modal */}
			{showEOAModal && (
				<EOATransactionModal
					isOpen={true}
					onClose={() => {
						if (!isLoading) {
							setShowEOAModal(false);
							// pendingNote korunur — Retry'da kullanılır (C-4)
						}
					}}
					functionDef={functionDef}
					params={params}
					isLoading={isLoading}
					error={txError || errors._general}
					onConfirm={async (note) => {
						try {
							setPendingNote(note);
							await handleExecute({ note });
							setShowEOAModal(false);
						} catch (error) {
							// Hata zaten hook tarafından set ediliyor; modal açık kalmaya devam
							console.error("[TransactionCard] EOA modal confirm error:", error);
						}
					}}
				/>
			)}

			{/* Batch confirmation modal (audit log + note) */}
			{showBatchModal && (
				<BatchTransactionModal
					isOpen={true}
					onClose={() => {
						if (!isBatchLoading) {
							setShowBatchModal(false);
							setBatchError(null);
						}
					}}
					functionDef={functionDef}
					paramRows={buildBatchParamRows()}
					isLoading={isBatchLoading}
					error={batchError || batchTxBuilderError}
					batchModeType={batchModeType}
					contractList={isMultiContract ? contractList : undefined}
					isSafeFlow={isMultiContract && requiresSafe}
					onConfirm={async (note) => {
						try {
							await handleExecuteBatch(note);
						} catch (e) {
							console.error("[TransactionCard] Batch confirm error:", e);
						}
					}}
				/>
			)}
			</div>
		</div>
	);
}
