"use client";

import { useQuery } from "@tanstack/react-query";
import type { HexAddress } from "@fragmented-art/contracts";
import { createViemPublicClient, batchReadContractStates } from "@/lib/utils/multicall";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";
import { getDefaultNetwork } from "@/lib/config/network";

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
	const network = getDefaultNetwork();
	const rpcUrl = network.rpcUrl;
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
			const calls = [{ method: "getTokenDetails", params: [normalizedTokenId] }];
			const results = await batchReadContractStates(publicClient, contractAddress, calls);

			const [salePrice, proceedStatus, tokenURI, owner] = results[0] as [
				bigint,
				boolean,
				string,
				HexAddress,
			];

			return {
				owner,
				tokenURI,
				tokenInfo: {
					salePrice,
					proceedStatus,
				},
			};
		},
	});
}
