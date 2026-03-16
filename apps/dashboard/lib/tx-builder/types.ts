export type OwnerFunction =
	| "ownerMint"
	| "purchaseForWeb2User"
	| "refundForWeb2User"
	| "payProceeds"
	| "withdraw"
	| "deposit"
	| "setSaleEnabled"
	| "setMaxPerWallet"
	| "addWalletLimitExcludedWallet"
	| "removeWalletLimitExcludedWallet"
	| "setPaymentToken"
	| "setSaleQuantities"
	| "setSalePrices"
	| "setRefundParams"
	| "setDueDate"
	| "setAuctionProceeds"
	| "setBaseContractURI"
	| "setTokenURIs"
	| "pause"
	| "unpause"
	| "grantRole"
	| "revokeRole"
	| "renounceRole";

export type FunctionCategory =
	| "nft-operations"
	| "treasury"
	| "configuration"
	| "emergency"
	| "access-control";

export interface FunctionParam {
	name: string;
	type: "address" | "uint256" | "uint96" | "bool" | "string" | "bytes32";
	description?: string;
	placeholder?: string;
	/** If true, input is shown as float (human-readable) and converted with decimals for encoding */
	tokenAmount?: boolean;
	validation?: (value: any) => ValidationResult;
}

export interface ValidationResult {
	valid: boolean;
	error?: string;
}

export interface FunctionDefinition {
	name: OwnerFunction;
	category: FunctionCategory;
	description: string;
	params: FunctionParam[];
	requiresApproval?: boolean;
	readChecks?: string[];
	/**
	 * If true, this function requires Safe multisig (Safe-only).
	 * If false, this function can be executed by both operator (EOA) and Safe.
	 */
	requiresSafe?: boolean;
	/**
	 * If true, the transaction card shows a "Batch mode" toggle.
	 * In batch mode, multiple rows can be submitted in one go (EIP-7702 / smart wallet batch).
	 */
	supportsBatchMode?: boolean;
	/**
	 * Batch mode type. "multi-row" = multiple param rows to same contract (default).
	 * "multi-contract" = same params applied to all known contracts (role batch).
	 */
	batchModeType?: "multi-row" | "multi-contract";
}

export interface TransactionPreview {
	to: string;
	data: string;
	gasEstimate: bigint | null;
	value: bigint;
}

export type TxStatus = "idle" | "pending" | "success" | "error";

export type TransactionMode = "eoa" | "safe";

export interface TransactionHistoryItem {
	id: string;
	functionName: OwnerFunction;
	hash: string; // Transaction hash (EOA: on-chain hash, Safe: safeTxHash)
	status: TxStatus;
	timestamp: number;
	params?: Record<string, any>;
	mode?: TransactionMode;
	safeTxHash?: string; // Safe transaction hash (if Safe mode)
	executedTxHash?: string; // On-chain transaction hash after Safe execution
	from?: string; // Wallet address that initiated the transaction
}
