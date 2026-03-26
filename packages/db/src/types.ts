// Event types (DB model uyumlu)
export type EventType =
	// ─── ArtSenseV3 events ───────────────────────────────────────────────────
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
	| "ArtSenseCreated" // Factory: yeni kontrat deploy
	// ─── ArtSenseV1 events ───────────────────────────────────────────────────
	| "Web2UserMinted"              // Kullanıcıya token dağıtıldı
	| "Web2UserRefunded"            // Token iade alındı
	| "AuctionFullySettledUpdated"  // Müzayede tamamlandı bayrağı değişti
	| "AuctionPaymentStatusUpdated" // Cüzdan ödeme durumu güncellendi
	| "BatchMetadataUpdate"         // EIP-4906: toplu metadata güncelleme
	| "OwnershipTransferStarted"    // Ownable2Step: devir başlatıldı
	| "ConsecutiveTransfer";        // ERC721A: toplu mint için optimize transfer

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
