import type {
	FunctionDefinition,
	FunctionCategory,
	OwnerFunction,
} from "./types";
import type { ValidationResult } from "./types";
import { validateEvmAddress } from "@/lib/validation";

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
				validation: (value: string): ValidationResult => validateEvmAddress(value),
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
		supportsBatchMode: true,
		params: [
			{
				name: "to",
				type: "address",
				description: "Address to receive the NFTs",
				placeholder: "0x...",
				validation: (value: string): ValidationResult => validateEvmAddress(value),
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
		supportsBatchMode: true,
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
		supportsBatchMode: true,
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
				validation: (value: string): ValidationResult => validateEvmAddress(value),
			},
			{
				name: "amount",
				type: "uint256",
				description: "Amount to withdraw",
				placeholder: "0",
				tokenAmount: true,
			},
		],
		readChecks: ["contractPaymentTokenBalance"],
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
				description: "Amount to deposit",
				placeholder: "0",
				tokenAmount: true,
			},
		],
		readChecks: ["contractPaymentTokenBalance"],
		requiresApproval: true,
		requiresSafe: true, // Safe-only: Critical treasury operation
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
	addWalletLimitExcludedWallet: {
		name: "addWalletLimitExcludedWallet",
		category: "configuration",
		description: "Add a wallet to the excluded list (bypass maxPerWallet limit)",
		params: [
			{
				name: "wallet",
				type: "address",
				description: "Wallet address to exclude from limit",
				placeholder: "0x...",
				validation: (value: string): ValidationResult => validateEvmAddress(value),
			},
		],
		readChecks: ["excludedWallets"],
	},
	removeWalletLimitExcludedWallet: {
		name: "removeWalletLimitExcludedWallet",
		category: "configuration",
		description: "Remove a wallet from the excluded list (re-enable maxPerWallet limit)",
		params: [
			{
				name: "wallet",
				type: "address",
				description: "Wallet address to remove from exclusion",
				placeholder: "0x...",
				validation: (value: string): ValidationResult => validateEvmAddress(value),
			},
		],
		readChecks: ["excludedWallets"],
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
				validation: (value: string): ValidationResult => validateEvmAddress(value),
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
				description: "Pre-sale price",
				placeholder: "0",
				tokenAmount: true,
			},
			{
				name: "p2",
				type: "uint256",
				description: "Open-sale price",
				placeholder: "0",
				tokenAmount: true,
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
				validation: (value: unknown): ValidationResult => {
					const trimmed =
						value == null ? "" : String(value).trim();
					if (!trimmed) return { valid: false, error: "Required field" };
					if (!/^[0-9]+$/.test(trimmed)) {
						return { valid: false, error: "Enter a positive integer" };
					}
					const num = Number(trimmed);
					if (!Number.isFinite(num) || num < 0 || num >= 10_000) {
						return {
							valid: false,
							error: "Must be between 0 and 9999 (basis points)",
						};
					}
					return { valid: true };
				},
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
				description: "Proceeds amount per token",
				placeholder: "0",
				tokenAmount: true,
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
		readChecks: ["paused"],
	},
	unpause: {
		name: "unpause",
		category: "emergency",
		description: "Unpause contract (resume operations)",
		params: [],
		readChecks: ["paused"],
		requiresSafe: true, // Safe-only: Critical operational control
	},
	grantRole: {
		name: "grantRole",
		category: "access-control",
		description: "Grant a role to an account (AccessControl)",
		params: [
			{
				name: "role",
				type: "bytes32",
				description: "Role adı (keccak256 ile bytes32'e dönüştürülür, örn. OPERATOR_ROLE)",
				placeholder: "OPERATOR_ROLE",
			},
			{
				name: "account",
				type: "address",
				description: "Account address to grant the role to",
				placeholder: "0x...",
				validation: (value: string): ValidationResult => validateEvmAddress(value),
			},
		],
		requiresSafe: true, // Safe-only: Critical access control
		supportsBatchMode: true,
		batchModeType: "multi-contract",
	},
	revokeRole: {
		name: "revokeRole",
		category: "access-control",
		description: "Revoke a role from an account (AccessControl)",
		params: [
			{
				name: "role",
				type: "bytes32",
				description: "Role adı (keccak256 ile bytes32'e dönüştürülür, örn. OPERATOR_ROLE)",
				placeholder: "OPERATOR_ROLE",
			},
			{
				name: "account",
				type: "address",
				description: "Account address to revoke the role from",
				placeholder: "0x...",
				validation: (value: string): ValidationResult => validateEvmAddress(value),
			},
		],
		requiresSafe: true, // Safe-only: Critical access control
		supportsBatchMode: true,
		batchModeType: "multi-contract",
	},
	renounceRole: {
		name: "renounceRole",
		category: "access-control",
		description: "Renounce a role from the caller's account (AccessControl)",
		params: [
			{
				name: "role",
				type: "bytes32",
				description: "Role adı (keccak256 ile bytes32'e dönüştürülür, örn. OPERATOR_ROLE)",
				placeholder: "OPERATOR_ROLE",
			},
			{
				name: "callerConfirmation",
				type: "address",
				description: "Address of the account renouncing the role (must be msg.sender)",
				placeholder: "0x...",
				validation: (value: string): ValidationResult => validateEvmAddress(value),
			},
		],
		supportsBatchMode: true,
		batchModeType: "multi-contract",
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
	"access-control": {
		title: "Access Control",
		icon: "🔐",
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
		"access-control",
	];
}
