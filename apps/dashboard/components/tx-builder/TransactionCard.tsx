"use client";

import { useState, useMemo } from "react";
import type { FunctionDefinition } from "@/lib/tx-builder/types";
import { ContractStateDisplay } from "./ContractStateDisplay";
import { SafeTransactionModal } from "./SafeTransactionModal";
import { EOATransactionModal } from "./EOATransactionModal";
import { BatchTransactionModal } from "./BatchTransactionModal";
import { TransactionCardHeader } from "./TransactionCardHeader";
import { SingleModeSection } from "./SingleModeSection";
import { BatchModeSection } from "./BatchModeSection";
import { GuardDisplay } from "./GuardDisplay";
import {
	useTransactionCard,
	useWalletMintCapacity,
	useTokenDetails,
	useFunctionAccessGuard,
	useSafeMetadata,
	useArtSenseContractList,
} from "@/lib/hooks";
import { useSafeSignerGuard } from "@/lib/hooks/useFunctionAccessGuard";
import { useContractState } from "@/lib/hooks/useContractState";
import { useBatchMode } from "@/lib/hooks/useBatchMode";
import { useErc20Metadata } from "@/lib/hooks/useErc20Metadata";
import { useSafeWallet } from "@/lib/hooks/useSafeWallet";
import { useTransactionMode } from "@/lib/hooks/useTransactionMode";
import { SAFE_CONFIG, getSafeAddress } from "@/lib/safe/config";
import { useActiveAccount, useActiveWalletChain } from "thirdweb/react";
import { encodeTransaction, prepareTransactionParams } from "@/lib/tx-builder/encoding";
import { getExplorerTxUrl } from "@/lib/config/explorer";
import { getSafeAppUrl } from "@/lib/safe/config";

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
				"rounded-[10px] border-2 border-l-green-500 border-t-green-500 border-r-rose-700 border-b-rose-700 bg-neutral-100 dark:bg-neutral-900 hover:shadow-md transition-all duration-200",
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
		inner: "rounded-[10px] border-2 border-neutral-500 dark:border-neutral-500 bg-neutral-100 dark:bg-neutral-900 hover:shadow-md transition-all duration-200",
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

	const account = useActiveAccount();
	const chain = useActiveWalletChain();
	const { isSafeConnected, safeAddress } = useSafeWallet();
	const { list: contractList } = useArtSenseContractList();
	const requiresSafe = functionDef.requiresSafe ?? false;
	const { data: safeMetadata } = useSafeMetadata(safeAddress, {
		enabled: requiresSafe,
		chainId: chain?.id,
	});

	const batch = useBatchMode({ functionDef, requiresSafe });
	const {
		batchMode,
		buildBatchParamRows,
		isBatchValid,
		anyBatchRowHardBlocked,
		isBatchLoading,
		batchTxBuilderError,
		batchTxStatus,
		batchTxHash,
		batchSafeTxHash,
		batchError,
		onBatchModeToggle,
		handleExecuteBatch,
		setBatchError,
	} = batch;

	// E-7: Single source for mode - async detection, UI and execute use same result
	const { mode: transactionMode, modeDetection, isResolving: isModeResolving } = useTransactionMode(functionDef);

	// AccessControl-based guard (OPERATOR_ROLE / DEFAULT_ADMIN_ROLE)
	const accessGuard = useFunctionAccessGuard(functionDef, transactionMode);

	// Dynamic Safe signer guard: Safe TX Service owner listesinden kontrol
	const safeSignerAllowed = useSafeSignerGuard();
	const isSafeSignerConnected = safeSignerAllowed === true;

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
			// modeDetection.canExecute zaten dinamik signer kontrolünü içeriyor;
			// isSafeSignerConnected / isSafeConnected'tan önce hazırlanır → timing flash yok.
			if (modeDetection !== null) return modeDetection.canExecute;
			return isSafeSignerConnected || isSafeConnected;
		}
		// Other functions: always executable (role guard already applied above)
		return true;
	}, [requiresSafe, isSafeSignerConnected, isSafeConnected, hasPendingSafeProposal, isSafeProposalLoading, isModeResolving, accessGuard.status, modeDetection, safeSignerAllowed]);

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
			uiHardBlockMessages: hardBlockMessages,
			uiHardBlock: hardBlock,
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

	const supportsBatchMode = functionDef.supportsBatchMode ?? false;
	const isMultiContract = (functionDef.batchModeType ?? "multi-row") === "multi-contract";

	const borderClasses = getCardBorderClass(functionDef, batchMode);

	return (
		<div className={borderClasses.wrapper}>
			<div className={`${borderClasses.inner} ${collapsed ? "p-2" : "p-3"}`}>
				<TransactionCardHeader
					functionDef={functionDef}
					collapsed={collapsed}
					onToggle={() => setCollapsed(!collapsed)}
				/>

				{!collapsed && (
					<div className="mt-2">
						{/* Batch mode toggle + batch UI */}
						<BatchModeSection
							functionDef={functionDef}
							supportsBatchMode={supportsBatchMode}
							batchMode={batchMode}
							onBatchModeToggle={onBatchModeToggle}
							isMultiContract={isMultiContract}
							contractList={contractList}
							batchRows={batch.batchRows}
							onBatchRowChange={batch.handleBatchRowChange}
							onBatchRowGuardChange={batch.handleBatchRowGuardChange}
							onRemoveBatchRow={batch.handleRemoveBatchRow}
							onAddBatchRow={batch.handleAddBatchRow}
							csvFileInputRef={batch.csvFileInputRef}
							onCsvImport={batch.handleCsvImport}
							canImportCsv={batch.canImportCsv}
							csvImportError={batch.csvImportError}
							batchError={batch.batchError}
							batchTxBuilderError={batchTxBuilderError}
							batchTxStatus={batchTxStatus}
							batchTxHash={batchTxHash}
							requiresSafe={requiresSafe}
							chainId={chain?.id}
							account={account}
						/>

						{/* Single mode: parameters */}
						{!batchMode && <SingleModeSection
							functionDef={functionDef}
							params={params}
							errors={errors}
							onParamChange={handleParamChange}
							account={account}
						/>}

						{/* Contract State Display */}
						<ContractStateDisplay functionDef={functionDef} />

						{/* Derived UI warnings & hard blocks */}
						<GuardDisplay
							uiHardBlockMessages={uiHardBlockMessages}
							uiWarnings={uiWarnings}
						/>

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
								: "bg-neutral-100 text-neutral-500 cursor-not-allowed dark:bg-neutral-900 dark:text-neutral-400"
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
								Waiting for {(safeMetadata?.threshold ?? SAFE_CONFIG.THRESHOLD) - 1} more signature(s) before execution.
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
					batchModeType={isMultiContract ? "multi-contract" : "multi-row"}
					contractList={isMultiContract ? contractList : undefined}
					isSafeFlow={isMultiContract && requiresSafe}
					onConfirm={async (note) => {
						try {
							await handleExecuteBatch(note);
							setShowBatchModal(false);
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
