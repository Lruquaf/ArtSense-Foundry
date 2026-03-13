// Event types (DB model uyumlu)
export type EventType =
	| "Transfer" // ERC721 Transfer event (tokenId bilgisi için önemli)
	| "Purchased"
	| "Refunded"
	| "ProceedsPaid"
	| "Withdraw"
	| "Deposit"
	| "OwnerMinted"
	| "TokenURIsUpdated"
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
	| "RoleAdminChanged"
	| "ArtSenseCreated"; // Factory: yeni kontrat deploy

/** V3 event grouping metadata – DB'de groupPrimaryId, parentEventId, groupOrder olarak saklanır */
export interface EventGroupMetadata {
	groupPrimaryId: string;
	parentEventId: string | null;
	groupOrder: number;
}

export interface ParsedEvent {
	id: string;
	type: EventType;
	contractAddress: string;
	transactionHash: string;
	/** Tx executor (EOA veya Safe) – lowercase */
	fromAddress?: string;
	blockNumber: number;
	blockTimestamp: number;
	logIndex: number;
	args: Record<string, unknown>;
	/** Grouping metadata – primary event id (null = eski event, runtime fallback) */
	groupPrimaryId?: string | null;
	/** Parent event id – child için primary */
	parentEventId?: string | null;
	/** Tx içindeki group sırası */
	groupOrder?: number | null;
}
