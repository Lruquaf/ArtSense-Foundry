import type {
	FunctionDefinition,
	FunctionCategory,
	OwnerFunction,
} from "./types";

export const FUNCTION_DEFINITIONS: Record<OwnerFunction, FunctionDefinition> = {
	ownerMint: {
		name: "ownerMint",
		category: "nft-operations",
		description: "Mint NFTs from reserve supply",
		params: [
			{
				name: "to",
				type: "address",
				description: "Address to receive the minted NFTs",
				placeholder: "0x...",
			},
			{
				name: "quantity",
				type: "uint256",
				description: "Number of NFTs to mint",
				placeholder: "10",
			},
		],
		readChecks: ["reservedMinted", "RESERVE_SUPPLY"],
	},
	purchaseForWeb2User: {
		name: "purchaseForWeb2User",
		category: "nft-operations",
		description: "Purchase NFTs for Web2 users (off-chain payment)",
		params: [
			{
				name: "to",
				type: "address",
				description: "Address to receive the NFTs",
				placeholder: "0x...",
			},
			{
				name: "quantity",
				type: "uint256",
				description: "Number of NFTs to purchase",
				placeholder: "5",
			},
		],
		readChecks: ["saleEnabled", "dueDate", "publicMinted", "PUBLIC_SUPPLY"],
	},
	refundForWeb2User: {
		name: "refundForWeb2User",
		category: "nft-operations",
		description: "Process refund for Web2 users (off-chain payment)",
		params: [
			{
				name: "tokenId",
				type: "uint256",
				description: "Token ID to refund",
				placeholder: "123",
			},
		],
		readChecks: ["dueDate"],
	},
	payProceeds: {
		name: "payProceeds",
		category: "nft-operations",
		description: "Pay final proceeds for a token",
		params: [
			{
				name: "tokenId",
				type: "uint256",
				description: "Token ID to pay proceeds for",
				placeholder: "456",
			},
			{
				name: "isOnchain",
				type: "bool",
				description: "Whether to pay on-chain or mark as off-chain paid",
			},
		],
		readChecks: ["dueDate", "auctionProceedsPerToken"],
	},
	withdraw: {
		name: "withdraw",
		category: "treasury",
		description: "Withdraw payment tokens from contract",
		params: [
			{
				name: "to",
				type: "address",
				description: "Address to receive the tokens",
				placeholder: "0x...",
			},
			{
				name: "amount",
				type: "uint256",
				description: "Amount to withdraw (in payment token decimals)",
				placeholder: "1000000",
			},
		],
		readChecks: ["dueDate"],
		requiresSafe: true, // Safe-only: Critical financial operation
	},
	deposit: {
		name: "deposit",
		category: "treasury",
		description: "Deposit payment tokens to contract",
		params: [
			{
				name: "amount",
				type: "uint256",
				description: "Amount to deposit (in payment token decimals)",
				placeholder: "500000",
			},
		],
		requiresApproval: true,
	},
	setSaleEnabled: {
		name: "setSaleEnabled",
		category: "configuration",
		description: "Enable or disable public sale",
		params: [
			{
				name: "isEnabled",
				type: "bool",
				description: "Enable (true) or disable (false) the public sale",
				placeholder: "true/false",
			},
		],
		readChecks: ["saleEnabled"],
	},
	setMaxPerWallet: {
		name: "setMaxPerWallet",
		category: "configuration",
		description: "Set maximum NFTs per wallet",
		params: [
			{
				name: "newLimit",
				type: "uint256",
				description: "New maximum NFTs per wallet",
				placeholder: "5",
			},
		],
		readChecks: ["maxPerWallet"],
	},
	setWalletLimitExcludedWallet: {
		name: "setWalletLimitExcludedWallet",
		category: "configuration",
		description: "Exclude or include a wallet from the limit",
		params: [
			{
				name: "wallet",
				type: "address",
				description: "Wallet address to modify",
				placeholder: "0x...",
			},
			{
				name: "isExcluded",
				type: "bool",
				description: "Whether to exclude from limit",
			},
		],
	},
	setPaymentToken: {
		name: "setPaymentToken",
		category: "configuration",
		description: "Update the payment token address",
		params: [
			{
				name: "newToken",
				type: "address",
				description: "New payment token address",
				placeholder: "0x...",
			},
		],
		readChecks: ["paymentToken"],
		requiresSafe: true, // Safe-only: Critical configuration
	},
	setSaleQuantities: {
		name: "setSaleQuantities",
		category: "configuration",
		description: "Update pre-sale and open-sale quantities",
		params: [
			{
				name: "q1",
				type: "uint256",
				description: "Pre-sale quantity",
				placeholder: "1000",
			},
			{
				name: "q2",
				type: "uint256",
				description: "Open-sale quantity",
				placeholder: "9000",
			},
		],
		readChecks: ["preSaleQuantity", "openSaleQuantity", "PUBLIC_SUPPLY"],
	},
	setSalePrices: {
		name: "setSalePrices",
		category: "configuration",
		description: "Update pre-sale and open-sale prices",
		params: [
			{
				name: "p1",
				type: "uint256",
				description: "Pre-sale price (in payment token decimals)",
				placeholder: "100000",
			},
			{
				name: "p2",
				type: "uint256",
				description: "Open-sale price (in payment token decimals)",
				placeholder: "150000",
			},
		],
		readChecks: ["preSalePrice", "openSalePrice"],
	},
	setRefundParams: {
		name: "setRefundParams",
		category: "configuration",
		description: "Update refund fee (basis points)",
		params: [
			{
				name: "refundFeeBps",
				type: "uint96",
				description: "Refund fee in basis points (max 9999 = 99.99%)",
				placeholder: "500",
			},
		],
		readChecks: ["refundFeeBps"],
	},
	setDueDate: {
		name: "setDueDate",
		category: "configuration",
		description: "Update the due date (refund deadline)",
		params: [
			{
				name: "dueDate",
				type: "uint256",
				description: "New due date (Unix timestamp)",
				placeholder: "1735689600",
			},
		],
		readChecks: ["dueDate"],
		requiresSafe: true, // Safe-only: Critical timing operation
	},
	setAuctionProceeds: {
		name: "setAuctionProceeds",
		category: "configuration",
		description: "Set proceeds amount per token",
		params: [
			{
				name: "amount",
				type: "uint256",
				description: "Proceeds amount per token (in payment token decimals)",
				placeholder: "200000",
			},
		],
		readChecks: ["auctionProceedsPerToken"],
		requiresSafe: true, // Safe-only: Critical financial operation
	},
	setBaseContractURI: {
		name: "setBaseContractURI",
		category: "configuration",
		description: "Update contract-level metadata URI",
		params: [
			{
				name: "newContractURI",
				type: "string",
				description: "New contract URI",
				placeholder: "https://...",
			},
		],
	},
	setTokenURIs: {
		name: "setTokenURIs",
		category: "configuration",
		description: "Update base and final token URIs",
		params: [
			{
				name: "newBaseTokenURI",
				type: "string",
				description: "Base token URI (before proceeds)",
				placeholder: "https://...",
			},
			{
				name: "newFinalTokenURI",
				type: "string",
				description: "Final token URI (after proceeds)",
				placeholder: "https://...",
			},
		],
	},
	pause: {
		name: "pause",
		category: "emergency",
		description: "Pause contract (emergency stop)",
		params: [],
		requiresSafe: true, // Safe-only: Critical operational control
	},
	unpause: {
		name: "unpause",
		category: "emergency",
		description: "Unpause contract (resume operations)",
		params: [],
		requiresSafe: true, // Safe-only: Critical operational control
	},
};

export const CATEGORY_CONFIG: Record<
	FunctionCategory,
	{ title: string; icon: string }
> = {
	"nft-operations": {
		title: "NFT Operations",
		icon: "🎨",
	},
	treasury: {
		title: "Treasury Operations",
		icon: "🏦",
	},
	configuration: {
		title: "Configuration Updates",
		icon: "⚙️",
	},
	emergency: {
		title: "Emergency Controls",
		icon: "🚨",
	},
};

export function getFunctionsByCategory(
	category: FunctionCategory
): FunctionDefinition[] {
	return Object.values(FUNCTION_DEFINITIONS).filter(
		(fn) => fn.category === category
	);
}

export function getAllCategories(): FunctionCategory[] {
	return [
		"nft-operations",
		"treasury",
		"configuration",
		"emergency",
	];
}
