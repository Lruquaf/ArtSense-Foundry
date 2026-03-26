"use client";

import { useQuery } from "@tanstack/react-query";
import type { HexAddress } from "@fragmented-art/contracts";
import { ERC20_MIN_ABI } from "@fragmented-art/contracts";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";
import {
	createViemPublicClient,
	batchReadContractStates,
	batchReadErc20States,
} from "@/lib/utils/multicall";
import { getDefaultNetwork } from "@/lib/config/network";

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
}

export type UseContractStatesOptions = {
	/**
	 * Optional; if not provided, uses the selected contract from context
	 */
	address?: HexAddress;
};

/**
 * Tüm ArtSenseV3 contract state'lerini multicall ile okur.
 * Excluded wallet listesi her zaman dahil edilir.
 */
export function useContractStates(options?: UseContractStatesOptions) {
	const { selectedContract } = useSelectedContract();

	const contractAddress = options?.address ?? selectedContract?.address;
	// V1 has a different ABI — V3 multicall reads must not fire against a V1 address
	const isV1Selected = !options?.address && selectedContract?.contractType === "v1";
	const network = getDefaultNetwork();
	const rpcUrl = network.rpcUrl;

	return useQuery<ContractStates, Error>({
		queryKey: [
			"contract",
			"states",
			contractAddress ?? "none",
			network.id,
		],
		enabled: !!contractAddress && !isV1Selected,
		queryFn: async (): Promise<ContractStates> => {
			if (!contractAddress)
				throw new Error("Contract address is required");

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
