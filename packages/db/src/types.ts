// Event types (DB model uyumlu)
export type EventType =
	| "Transfer" // ERC721 Transfer event (tokenId bilgisi için önemli)
	| "Purchased"
	| "Minted"
	| "Refunded"
	| "BoughtRefunded"
	| "ProceedsPaid"
	| "Withdraw"
	| "Deposit"
	| "OwnerMinted"
	| "ContractURIUpdated"
	| "SaleEnabledUpdated"
	| "MaxPerWalletUpdated"
	| "PaymentTokenUpdated"
	| "SaleQuantitiesUpdated"
	| "SalePricesUpdated"
	| "RefundParamsUpdated"
	| "DueDateUpdated"
	| "AuctionProceedsPerTokenUpdated"
	| "OwnershipTransferred"
	| "WalletLimitExclusionUpdated"
	| "RoleGranted"
	| "RoleRevoked"
	| "RoleAdminChanged";

export interface ParsedEvent {
	id: string;
	type: EventType;
	contractAddress: string;
	transactionHash: string;
	blockNumber: number;
	blockTimestamp: number;
	logIndex: number;
	args: Record<string, unknown>;
}
