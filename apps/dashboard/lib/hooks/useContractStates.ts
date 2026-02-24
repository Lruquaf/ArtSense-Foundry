"use client";

import { useQuery } from "@tanstack/react-query";
import { getErc20Contract, ERC20_MIN_ABI } from "@fragmented-art/contracts";
import { getClient, getAlchemyApiKey } from "@/lib/web3";
import {
	createViemPublicClient,
	batchReadContractStates,
	batchReadErc20States,
} from "@/lib/utils/multicall";
import type { HexAddress } from "@fragmented-art/contracts";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";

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
	refundedTokens: bigint[]; // Refunded token ID array

	// ERC20 states (optional, paymentToken varsa dolu)
	tokenSymbol?: string;
	tokenDecimals?: number;
	treasuryBalance?: bigint;
}

/**
 * Tüm ArtSenseV3 contract state'lerini multicall ile okur
 * Tek bir RPC çağrısı ile tüm state'leri döndürür
 * @param address - Opsiyonel; verilmezse context'teki seçili kontrat kullanılır
 */
export function useContractStates(address?: HexAddress) {
	const { selectedContract } = useSelectedContract();
	const contractAddress = address ?? selectedContract?.address;

	const client = getClient();
	const alchemyKey = getAlchemyApiKey();

	// RPC URL oluştur (Alchemy)
	const rpcUrl = `https://eth-sepolia.g.alchemy.com/v2/${alchemyKey}`;

	return useQuery<ContractStates, Error>({
		queryKey: ["contract", "states", contractAddress ?? "none"],
		enabled: !!contractAddress,
		queryFn: async (): Promise<ContractStates> => {
			if (!contractAddress) throw new Error("Contract address is required");
			const publicClient = createViemPublicClient(rpcUrl);

			// Tüm ArtSenseV3 state'lerini okumak için çağrı listesi
			const calls = [
				{ method: "saleEnabled", params: [] },
				{ method: "paused", params: [] },
				{ method: "dueDate", params: [] },
				{ method: "publicMinted", params: [] },
				{ method: "reservedMinted", params: [] },
				{ method: "totalSupply", params: [] },
				{ method: "MAX_SUPPLY", params: [] },
				{ method: "PUBLIC_SUPPLY", params: [] },
				{ method: "RESERVE_SUPPLY", params: [] },
				{ method: "preSalePrice", params: [] },
				{ method: "openSalePrice", params: [] },
				{ method: "preSaleQuantity", params: [] },
				{ method: "openSaleQuantity", params: [] },
				{ method: "maxPerWallet", params: [] },
				{ method: "refundFeeBps", params: [] },
				{ method: "auctionProceedsPerToken", params: [] },
				{ method: "paymentToken", params: [] },
				{ method: "getRefundedTokens", params: [] },
			];

			// Multicall ile tüm state'leri tek seferde oku
			const results = await batchReadContractStates(
				publicClient,
				contractAddress,
				calls
			);

			// Sonuçları parse et
			const [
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
			] = results as [
				boolean,
				boolean,
				bigint,
				bigint,
				bigint,
				bigint,
				bigint,
				bigint,
				bigint,
				bigint,
				bigint,
				bigint,
				bigint,
				bigint,
				bigint,
				bigint,
				HexAddress,
				bigint[],
			];

			// ERC20 token bilgilerini oku (eğer paymentToken varsa)
			let tokenSymbol: string | undefined;
			let tokenDecimals: number | undefined;
			let treasuryBalance: bigint | undefined;

			if (paymentToken && paymentToken !== "0x0000000000000000000000000000000000000000") {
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
					// ERC20 okuma başarısız olsa bile devam et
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
				refundedTokens: refundedTokens || [],
				tokenSymbol,
				tokenDecimals,
				treasuryBalance,
			};
		},
		staleTime: 10000, // 10 saniye cache
		refetchInterval: 30000, // 30 saniyede bir otomatik refresh
		retry: 3,
		retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 30000), // Exponential backoff
		refetchOnWindowFocus: true, // Window focus'da otomatik refetch
		refetchOnReconnect: true, // Network reconnect'te otomatik refetch
	});
}
