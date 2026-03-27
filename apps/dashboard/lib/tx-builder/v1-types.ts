import type { FunctionParam } from "./types";

export type V1OwnerFunction =
	| "mintForWeb2User"
	| "ownerMint"
	| "refundForWeb2User"
	| "setAuctionPaymentStatus"
	| "setAuctionFullySettled"
	| "setMaxPerWallet"
	| "setTokenURIs"
	| "setContractURI"
	| "transferOwnership"
	| "acceptOwnership"
	| "renounceOwnership";

export type V1FunctionCategory =
	| "nft-operations"
	| "configuration"
	| "access-control";

export interface V1FunctionDefinition {
	name: V1OwnerFunction;
	category: V1FunctionCategory;
	description: string;
	params: FunctionParam[];
	/** V1 ArtSenseV1Status keys to display in the card as context */
	statusKeys?: string[];
	/**
	 * Extra risk level shown as a visual warning on the card.
	 * "warning" = reversible but risky
	 * "danger"  = irreversible / catastrophic if wrong
	 */
	dangerLevel?: "warning" | "danger";
	/**
	 * If true, the V1 transaction card shows a "Batch mode" toggle.
	 * In batch mode, multiple rows can be submitted in one EIP-5792 batch call.
	 */
	supportsBatchMode?: boolean;
}
