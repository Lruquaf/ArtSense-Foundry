"use client";

import { useQuery } from "@tanstack/react-query";
import type { HexAddress } from "@fragmented-art/contracts";
import { ERC20_MIN_ABI } from "@fragmented-art/contracts";
import { getAlchemyApiKey } from "@/lib/web3";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";
import {
	createViemPublicClient,
	batchReadContractStates,
	batchReadErc20States,
} from "@/lib/utils/multicall";

/**
 * Tüm contract state'lerini içeren interface
 */
export interface ContractStates {
	// Basic states
	saleEnabled: boolean;
	paused: boolean;
	dueDate: bigint;

	// Supply states
	publicMinted: bigint;
	reservedMinted: bigint;
	totalSupply: bigint;
	MAX_SUPPLY: bigint;
	PUBLIC_SUPPLY: bigint;
	RESERVE_SUPPLY: bigint;

	// Price states
	preSalePrice: bigint;
	openSalePrice: bigint;
	preSaleQuantity: bigint;
	openSaleQuantity: bigint;

	// Other states
	maxPerWallet: bigint;
	refundFeeBps: bigint;
	auctionProceedsPerToken: bigint;
	paymentToken: HexAddress;
	refundedTokens: bigint[];

	// ERC20 states (optional, paymentToken varsa dolu)
	tokenSymbol?: string;
	tokenDecimals?: number;
	treasuryBalance?: bigint;

	// NEW: excluded wallets
	excludedWallets: HexAddress[];

	// NEW: tokenInfo(tokenId) (optional)
	tokenInfo?: {
		salePrice: bigint;
		proceedStatus: boolean;
	};
}

export type UseContractStatesOptions = {
	/**
	 * Opsiyonel; verilmezse context'teki seçili kontrat kullanılır
	 */
	address?: HexAddress;

	/**
	 * tokenInfo(tokenId) okumak istersen ver.
	 * - string: "12" gibi
	 * - bigint: 12n gibi
	 * - null/undefined: okunmaz
	 */
	tokenId?: string | bigint | null;
};

/**
 * Tüm ArtSenseV3 contract state'lerini multicall ile okur.
 * Opsiyonel olarak tokenInfo(tokenId) alanını da aynı query içinde getirir.
 * Excluded wallet listesi her zaman dahil edilir.
 */
export function useContractStates(options?: UseContractStatesOptions) {
	const { selectedContract } = useSelectedContract();

	const contractAddress = options?.address ?? selectedContract?.address;
	const alchemyKey = getAlchemyApiKey();
	const rpcUrl = `https://eth-sepolia.g.alchemy.com/v2/${alchemyKey}`;

	// tokenId normalize (string/bigint -> bigint | null)
	const normalizedTokenId: bigint | null =
		typeof options?.tokenId === "bigint"
			? options.tokenId
			: typeof options?.tokenId === "string" &&
			  options.tokenId.trim() !== ""
			? (() => {
					const n = Number.parseInt(options.tokenId, 10);
					return Number.isInteger(n) && n >= 0 ? BigInt(n) : null;
			  })()
			: null;

	const includeTokenInfo = normalizedTokenId !== null;

	return useQuery<ContractStates, Error>({
		queryKey: [
			"contract",
			"states",
			contractAddress ?? "none",
			{
				tokenId: includeTokenInfo
					? normalizedTokenId!.toString()
					: null,
			},
		],
		enabled: !!contractAddress && !!alchemyKey,
		queryFn: async (): Promise<ContractStates> => {
			if (!contractAddress)
				throw new Error("Contract address is required");
			if (!alchemyKey) throw new Error("Alchemy API key is required");

			const publicClient = createViemPublicClient(rpcUrl);

			const calls: { method: string; params: any[] }[] = [
				// Basic
				{ method: "saleEnabled", params: [] },
				{ method: "paused", params: [] },
				{ method: "dueDate", params: [] },

				// Supply
				{ method: "publicMinted", params: [] },
				{ method: "reservedMinted", params: [] },
				{ method: "totalSupply", params: [] },
				{ method: "MAX_SUPPLY", params: [] },
				{ method: "PUBLIC_SUPPLY", params: [] },
				{ method: "RESERVE_SUPPLY", params: [] },

				// Price
				{ method: "preSalePrice", params: [] },
				{ method: "openSalePrice", params: [] },
				{ method: "preSaleQuantity", params: [] },
				{ method: "openSaleQuantity", params: [] },

				// Other
				{ method: "maxPerWallet", params: [] },
				{ method: "refundFeeBps", params: [] },
				{ method: "auctionProceedsPerToken", params: [] },
				{ method: "paymentToken", params: [] },
				{ method: "getRefundedTokens", params: [] },

				// Excluded wallets (her zaman alınır)
				{
					method: "getWalletLimitExcludedAddresses",
					params: [],
				},

				// Optional: tokenInfo(tokenId)
				...(includeTokenInfo
					? [{ method: "tokenInfo", params: [normalizedTokenId] }]
					: []),
			];

			const results = await batchReadContractStates(
				publicClient,
				contractAddress,
				calls
			);

			// Parse with moving index (opsiyoneller yüzünden en güvenlisi)
			let i = 0;

			const saleEnabled = results[i++] as boolean;
			const paused = results[i++] as boolean;
			const dueDate = results[i++] as bigint;

			const publicMinted = results[i++] as bigint;
			const reservedMinted = results[i++] as bigint;
			const totalSupply = results[i++] as bigint;
			const MAX_SUPPLY = results[i++] as bigint;
			const PUBLIC_SUPPLY = results[i++] as bigint;
			const RESERVE_SUPPLY = results[i++] as bigint;

			const preSalePrice = results[i++] as bigint;
			const openSalePrice = results[i++] as bigint;
			const preSaleQuantity = results[i++] as bigint;
			const openSaleQuantity = results[i++] as bigint;

			const maxPerWallet = results[i++] as bigint;
			const refundFeeBps = results[i++] as bigint;
			const auctionProceedsPerToken = results[i++] as bigint;

			const paymentToken = results[i++] as HexAddress;
			const refundedTokens = ((results[i++] as bigint[]) ??
				[]) as bigint[];

			const excludedWallets = ((results[i++] as HexAddress[]) ?? []) as HexAddress[];

			const tokenInfoRaw = includeTokenInfo
				? (results[i++] as [bigint, boolean])
				: undefined;

			const tokenInfo = tokenInfoRaw
				? { salePrice: tokenInfoRaw[0], proceedStatus: tokenInfoRaw[1] }
				: undefined;

			// ERC20 token bilgileri (paymentToken varsa)
			let tokenSymbol: string | undefined;
			let tokenDecimals: number | undefined;
			let treasuryBalance: bigint | undefined;

			if (
				paymentToken &&
				paymentToken !== "0x0000000000000000000000000000000000000000"
			) {
				try {
					const erc20States = await batchReadErc20States(
						publicClient,
						paymentToken,
						contractAddress,
						ERC20_MIN_ABI
					);
					tokenSymbol = erc20States.symbol;
					tokenDecimals = erc20States.decimals;
					treasuryBalance = erc20States.balance;
				} catch (error) {
					console.warn("Failed to read ERC20 states:", error);
				}
			}

			return {
				saleEnabled,
				paused,
				dueDate,
				publicMinted,
				reservedMinted,
				totalSupply,
				MAX_SUPPLY,
				PUBLIC_SUPPLY,
				RESERVE_SUPPLY,
				preSalePrice,
				openSalePrice,
				preSaleQuantity,
				openSaleQuantity,
				maxPerWallet,
				refundFeeBps,
				auctionProceedsPerToken,
				paymentToken,
				refundedTokens,
				tokenSymbol,
				tokenDecimals,
				treasuryBalance,
				excludedWallets,
				tokenInfo,
			};
		},
		staleTime: 10_000, // 10s cache
		refetchInterval: 30_000, // 30s auto refresh
		retry: 3,
		retryDelay: (attemptIndex) =>
			Math.min(1000 * 2 ** attemptIndex, 30_000),
		refetchOnWindowFocus: true,
		refetchOnReconnect: true,
	});
}
