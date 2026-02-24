"use client";

import { useQuery } from "@tanstack/react-query";
import { createViemPublicClient } from "@/lib/utils/multicall";
import { getAlchemyApiKey } from "@/lib/web3";
import { ArtSenseV3ABI } from "@fragmented-art/contracts";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";

/**
 * Contract'tan tüm excluded wallet adreslerini okur.
 * getWalletLimitExcludedAddresses() fonksiyonunu çağırır.
 */
export function useExcludedWallets() {
	const { selectedContract } = useSelectedContract();
	const contractAddress = selectedContract?.address;
	const alchemyKey = getAlchemyApiKey();
	const enabled = !!contractAddress && !!alchemyKey;

	const rpcUrl = `https://eth-sepolia.g.alchemy.com/v2/${alchemyKey}`;

	return useQuery<`0x${string}`[], Error>({
		queryKey: ["excludedWallets", contractAddress],
		queryFn: async (): Promise<`0x${string}`[]> => {
			const publicClient = createViemPublicClient(rpcUrl);
			const result = await publicClient.readContract({
				address: contractAddress!,
				abi: ArtSenseV3ABI,
				functionName: "getWalletLimitExcludedAddresses",
				args: [],
			});
			return result as `0x${string}`[];
		},
		enabled,
		staleTime: 30_000, // 30 saniye cache
		refetchInterval: 60_000, // 60 saniyede bir otomatik refresh
		retry: 3,
		retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 30000),
		refetchOnWindowFocus: true,
		refetchOnReconnect: true,
	});
}
