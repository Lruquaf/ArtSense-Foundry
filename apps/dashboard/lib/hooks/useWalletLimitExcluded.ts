"use client";

import { useQuery } from "@tanstack/react-query";
import { createViemPublicClient } from "@/lib/utils/multicall";
import { getAlchemyApiKey } from "@/lib/web3";
import { ArtSenseV3ABI } from "@fragmented-art/contracts";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";

function isEthAddress(s: string): boolean {
	return /^0x[a-fA-F0-9]{40}$/.test(s.trim());
}

/**
 * Tek bir adres için walletLimitExcludedAddresses(addr) okur.
 * Adres geçerli değilse veya boşsa query çalışmaz.
 */
export function useWalletLimitExcluded(address: string | null) {
	const { selectedContract } = useSelectedContract();
	const contractAddress = selectedContract?.address;
	const alchemyKey = getAlchemyApiKey();
	const normalized = address?.trim() || null;
	const enabled =
		!!contractAddress &&
		!!normalized &&
		isEthAddress(normalized);

	const rpcUrl = `https://eth-sepolia.g.alchemy.com/v2/${alchemyKey}`;

	return useQuery<boolean, Error>({
		queryKey: ["walletLimitExcluded", contractAddress, normalized],
		queryFn: async (): Promise<boolean> => {
			const publicClient = createViemPublicClient(rpcUrl);
			const result = await publicClient.readContract({
				address: contractAddress!,
				abi: ArtSenseV3ABI,
				functionName: "walletLimitExcludedAddresses",
				args: [normalized as `0x${string}`],
			});
			return result as boolean;
		},
		enabled,
		staleTime: 30_000,
		retry: 1,
	});
}

/**
 * Birden fazla adres için walletLimitExcludedAddresses okur (multicall).
 * Adres listesi boşsa query çalışmaz.
 */
export function useWalletLimitExcludedBatch(addresses: string[]) {
	const { selectedContract } = useSelectedContract();
	const contractAddress = selectedContract?.address;
	const alchemyKey = getAlchemyApiKey();
	const normalized = addresses
		.map((a) => a.trim())
		.filter((a) => isEthAddress(a));
	const enabled =
		!!contractAddress && normalized.length > 0;

	const rpcUrl = `https://eth-sepolia.g.alchemy.com/v2/${alchemyKey}`;

	return useQuery<{ address: string; isExcluded: boolean }[], Error>({
		queryKey: ["walletLimitExcludedBatch", contractAddress, normalized.join(",")],
		queryFn: async (): Promise<{ address: string; isExcluded: boolean }[]> => {
			const publicClient = createViemPublicClient(rpcUrl);
			const contracts = normalized.map((addr) => ({
				address: contractAddress!,
				abi: ArtSenseV3ABI,
				functionName: "walletLimitExcludedAddresses" as const,
				args: [addr as `0x${string}`] as const,
			}));
			const results = await publicClient.multicall({
				contracts,
				allowFailure: false,
			});
			return normalized.map((addr, i) => ({
				address: addr,
				isExcluded: results[i] as boolean,
			}));
		},
		enabled,
		staleTime: 30_000,
		retry: 1,
	});
}
