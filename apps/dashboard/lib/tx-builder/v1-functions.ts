import { validateEvmAddress } from "@/lib/validation";
import type { ValidationResult } from "./types";
import type { V1OwnerFunction, V1FunctionCategory, V1FunctionDefinition } from "./v1-types";

export const V1_FUNCTION_DEFINITIONS: Record<V1OwnerFunction, V1FunctionDefinition> = {
	mintForWeb2User: {
		name: "mintForWeb2User",
		category: "nft-operations",
		description: "Distribute tokens to a verified Web2 buyer (reuses refunded tokens first, then mints new ones)",
		supportsBatchMode: true,
		params: [
			{
				name: "to",
				type: "address",
				description: "Recipient wallet address",
				placeholder: "0x...",
				validation: (v: string): ValidationResult => validateEvmAddress(v),
			},
			{
				name: "quantity",
				type: "uint256",
				description: "Number of tokens to distribute",
				placeholder: "1",
			},
		],
		statusKeys: ["publicMinted", "publicSupply", "publicRemaining", "refundedCount", "maxPerWallet"],
	},
	ownerMint: {
		name: "ownerMint",
		category: "nft-operations",
		description: "Mint tokens from the reserve supply to a specified address",
		params: [
			{
				name: "to",
				type: "address",
				description: "Address to receive the minted tokens",
				placeholder: "0x...",
				validation: (v: string): ValidationResult => validateEvmAddress(v),
			},
			{
				name: "quantity",
				type: "uint256",
				description: "Number of tokens to mint from reserve",
				placeholder: "1",
			},
		],
		statusKeys: ["reservedMinted", "reserveSupply", "reserveRemaining"],
	},
	refundForWeb2User: {
		name: "refundForWeb2User",
		category: "nft-operations",
		description: "Take a token back from a Web2 buyer (off-chain refund, token is held in contract for reuse)",
		supportsBatchMode: true,
		params: [
			{
				name: "user",
				type: "address",
				description: "Address of the user being refunded",
				placeholder: "0x...",
				validation: (v: string): ValidationResult => validateEvmAddress(v),
			},
			{
				name: "tokenId",
				type: "uint256",
				description: "Token ID to take back",
				placeholder: "0",
			},
		],
		statusKeys: ["refundedCount", "publicMinted"],
	},
	setAuctionPaymentStatus: {
		name: "setAuctionPaymentStatus",
		category: "nft-operations",
		description: "Record that auction proceeds have been paid for a wallet (snapshot of current balance)",
		supportsBatchMode: true,
		params: [
			{
				name: "tokenOwner",
				type: "address",
				description: "Wallet address whose payment status to update",
				placeholder: "0x...",
				validation: (v: string): ValidationResult => validateEvmAddress(v),
			},
		],
		statusKeys: ["auctionFullySettled"],
	},
	setAuctionFullySettled: {
		name: "setAuctionFullySettled",
		category: "configuration",
		description: "Set the global auction-fully-settled flag. When true: all tokens use settled URI and BatchMetadataUpdate is emitted",
		params: [
			{
				name: "newValue",
				type: "bool",
				description: "New settlement status (true = fully settled, false = not yet settled)",
				placeholder: "true / false",
			},
		],
		statusKeys: ["auctionFullySettled"],
		dangerLevel: "warning",
	},
	setMaxPerWallet: {
		name: "setMaxPerWallet",
		category: "configuration",
		description: "Update the maximum number of tokens a single wallet can hold",
		params: [
			{
				name: "newLimit",
				type: "uint256",
				description: "New per-wallet token limit",
				placeholder: "5",
			},
		],
		statusKeys: ["maxPerWallet"],
	},
	setTokenURIs: {
		name: "setTokenURIs",
		category: "configuration",
		description: "Update the pre-settlement and post-settlement base token URIs (triggers BatchMetadataUpdate)",
		params: [
			{
				name: "newUnsettled",
				type: "string",
				description: "Base URI used before auction is fully settled",
				placeholder: "https://api.example.com/metadata/unsettled/",
			},
			{
				name: "newSettled",
				type: "string",
				description: "Base URI used after auction is fully settled",
				placeholder: "https://api.example.com/metadata/settled/",
			},
		],
		statusKeys: ["baseTokenURIUnsettled", "baseTokenURISettled", "auctionFullySettled"],
	},
	setContractURI: {
		name: "setContractURI",
		category: "configuration",
		description: "Update the contract-level metadata URI (e.g. OpenSea contract metadata)",
		params: [
			{
				name: "newContractURI",
				type: "string",
				description: "New contract URI",
				placeholder: "https://api.example.com/contract-metadata.json",
			},
		],
		statusKeys: ["baseContractURI"],
	},
	transferOwnership: {
		name: "transferOwnership",
		category: "access-control",
		description: "Initiate a two-step ownership transfer (new owner must call acceptOwnership to complete)",
		params: [
			{
				name: "newOwner",
				type: "address",
				description: "Address of the proposed new owner",
				placeholder: "0x...",
				validation: (v: string): ValidationResult => validateEvmAddress(v),
			},
		],
		statusKeys: ["owner", "pendingOwner"],
		dangerLevel: "warning",
	},
	acceptOwnership: {
		name: "acceptOwnership",
		category: "access-control",
		description: "Accept a pending ownership transfer (must be called by the pending owner address)",
		params: [],
		statusKeys: ["owner", "pendingOwner"],
	},
	renounceOwnership: {
		name: "renounceOwnership",
		category: "access-control",
		description: "Permanently renounce ownership of the contract — this action is IRREVERSIBLE",
		params: [],
		statusKeys: ["owner"],
		dangerLevel: "danger",
	},
};

export const V1_CATEGORY_CONFIG: Record<
	V1FunctionCategory,
	{ title: string; icon: string }
> = {
	"nft-operations": { title: "NFT Operations", icon: "🎨" },
	configuration: { title: "Configuration", icon: "⚙️" },
	"access-control": { title: "Access Control", icon: "🔐" },
};

export function getV1FunctionsByCategory(
	category: V1FunctionCategory
): V1FunctionDefinition[] {
	return Object.values(V1_FUNCTION_DEFINITIONS).filter(
		(fn) => fn.category === category
	);
}

export function getAllV1Categories(): V1FunctionCategory[] {
	return ["nft-operations", "configuration", "access-control"];
}
