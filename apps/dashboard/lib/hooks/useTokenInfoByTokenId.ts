"use client";

import { useQuery } from "@tanstack/react-query";
import { createViemPublicClient } from "@/lib/utils/multicall";
import { getAlchemyApiKey, getContractAddress } from "@/lib/web3";
import { ArtSenseV2ABI } from "@fragmented-art/contracts";

export interface TokenInfoResult {
	salePrice: bigint;
	proceedStatus: boolean;
}

/**
 * Belirli bir tokenId için kontrattan tokenInfo(tokenId) okur.
 * tokenId geçerli sayı değilse query çalışmaz.
 */
export function useTokenInfoByTokenId(tokenId: string | null) {
	const contractAddress = getContractAddress();
	const alchemyKey = getAlchemyApiKey();
	const parsed = tokenId !== null && tokenId !== "" ? parseInt(tokenId, 10) : NaN;
	const validId = Number.isInteger(parsed) && parsed >= 0 ? BigInt(parsed) : null;
	const enabled = !!contractAddress && validId !== null;

	const rpcUrl = `https://eth-sepolia.g.alchemy.com/v2/${alchemyKey}`;

	return useQuery<TokenInfoResult, Error>({
		queryKey: ["tokenInfoByTokenId", contractAddress, String(validId)],
		queryFn: async (): Promise<TokenInfoResult> => {
			const publicClient = createViemPublicClient(rpcUrl);
			const result = await publicClient.readContract({
				address: contractAddress!,
				abi: ArtSenseV2ABI,
				functionName: "tokenInfo",
				args: [validId!],
			}) as [bigint, boolean];
			return {
				salePrice: result[0],
				proceedStatus: result[1],
			};
		},
		enabled,
		staleTime: 30_000,
		retry: 1,
	});
}
