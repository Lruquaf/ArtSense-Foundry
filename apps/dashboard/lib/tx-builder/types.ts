export type OwnerFunction =
	| "ownerMint"
	| "purchaseForWeb2User"
	| "refundForWeb2User"
	| "payProceeds"
	| "withdraw"
	| "deposit"
	| "setSaleEnabled"
	| "setMaxPerWallet"
	| "setWalletLimitExcludedWallet"
	| "setPaymentToken"
	| "setSaleQuantities"
	| "setSalePrices"
	| "setRefundParams"
	| "setDueDate"
	| "setAuctionProceeds"
	| "setBaseContractURI"
	| "setTokenURIs"
	| "pause"
	| "unpause";

export type FunctionCategory =
	| "nft-operations"
	| "treasury"
	| "configuration"
	| "emergency";

export interface FunctionParam {
	name: string;
	type: "address" | "uint256" | "uint96" | "bool" | "string";
	description?: string;
	placeholder?: string;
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
}

export interface TransactionPreview {
	to: string;
	data: string;
	gasEstimate: bigint | null;
	value: bigint;
}

export type TxStatus = "idle" | "pending" | "success" | "error";

export interface TransactionHistoryItem {
	id: string;
	functionName: OwnerFunction;
	hash: string;
	status: TxStatus;
	timestamp: number;
	params?: Record<string, any>;
}
