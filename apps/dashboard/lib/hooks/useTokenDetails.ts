"use client";

import { useQuery } from "@tanstack/react-query";
import type { HexAddress } from "@fragmented-art/contracts";
import { createViemPublicClient, batchReadContractStates } from "@/lib/utils/multicall";
import { getAlchemyApiKey } from "@/lib/web3";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";

type TokenIdInput = string | number | bigint | null;

function normalizeTokenId(tokenId: TokenIdInput): bigint | null {
	if (typeof tokenId === "bigint") return tokenId;
	if (typeof tokenId === "number" && Number.isInteger(tokenId) && tokenId >= 0) return BigInt(tokenId);
	if (typeof tokenId === "string" && tokenId.trim() !== "") {
		const n = Number.parseInt(tokenId, 10);
		return Number.isInteger(n) && n >= 0 ? BigInt(n) : null;
	}
	return null;
}

export interface TokenDetails {
	owner: HexAddress;
	tokenURI: string;
	tokenInfo: {
		salePrice: bigint;
		proceedStatus: boolean;
	};
}

export function useTokenDetails(tokenId: TokenIdInput, opts?: { address?: HexAddress }) {
	const { selectedContract } = useSelectedContract();
	const contractAddress = opts?.address ?? selectedContract?.address;
	const alchemyKey = getAlchemyApiKey();
	const rpcUrl = `https://eth-sepolia.g.alchemy.com/v2/${alchemyKey}`;
	const normalizedTokenId = normalizeTokenId(tokenId);
	const enabled = !!contractAddress && normalizedTokenId !== null;

	return useQuery<TokenDetails, Error>({
		queryKey: [
			"contract",
			"tokenDetails",
			contractAddress ?? "none",
			normalizedTokenId?.toString() ?? "none",
		],
		enabled,
		staleTime: 10_000,
		retry: 2,
		queryFn: async () => {
			if (!contractAddress || normalizedTokenId === null)
				throw new Error("Contract address and tokenId are required");

			const publicClient = createViemPublicClient(rpcUrl);
			const calls = [
				{ method: "tokenInfo", params: [normalizedTokenId] },
				{ method: "ownerOf", params: [normalizedTokenId] },
				{ method: "tokenURI", params: [normalizedTokenId] },
			];
			const results = await batchReadContractStates(publicClient, contractAddress, calls);

			const tokenInfoTuple = results[0] as [bigint, boolean];
			const owner = results[1] as HexAddress;
			const tokenURI = results[2] as string;

			return {
				owner,
				tokenURI,
				tokenInfo: {
					salePrice: tokenInfoTuple[0],
					proceedStatus: tokenInfoTuple[1],
				},
			};
		},
	});
}
