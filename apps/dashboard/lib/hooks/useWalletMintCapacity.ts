"use client";

import { useQuery } from "@tanstack/react-query";
import { readContract } from "thirdweb";
import { getArtSenseV3Contract } from "@fragmented-art/contracts";
import type { HexAddress } from "@fragmented-art/contracts";
import { getClient, getAlchemyApiKey } from "@/lib/web3";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";

export interface WalletMintCapacityResult {
	isLoading: boolean;
	error: string | null;
	maxPerWallet: bigint | null;
	currentBalance: bigint | null;
	remaining: bigint | null;
}

export function useWalletMintCapacity(toAddress?: string | null): WalletMintCapacityResult {
	const { selectedContract } = useSelectedContract();
	const contractAddress = selectedContract?.address as HexAddress | undefined;

	const enabled =
		!!contractAddress &&
		!!toAddress &&
		/^0x[a-fA-F0-9]{40}$/.test(toAddress);

	const query = useQuery<WalletMintCapacityResult, Error>({
		queryKey: ["wallet-mint-capacity", contractAddress ?? "none", toAddress ?? "none"],
		enabled,
		queryFn: async (): Promise<WalletMintCapacityResult> => {
			if (!enabled || !contractAddress || !toAddress) {
				return {
					isLoading: false,
					error: null,
					maxPerWallet: null,
					currentBalance: null,
					remaining: null,
				};
			}

			const client = getClient();
			const alchemyKey = getAlchemyApiKey();

			const contract = getArtSenseV3Contract({
				client,
				alchemyApiKey: alchemyKey,
				address: contractAddress,
			});

			const [maxPerWallet, balance] = await Promise.all([
				readContract({
					contract,
					method: "function maxPerWallet() view returns (uint256)",
					params: [],
				}),
				readContract({
					contract,
					method: "function balanceOf(address owner) view returns (uint256)",
					params: [toAddress],
				}),
			]);

			const max = BigInt(maxPerWallet as bigint);
			const bal = BigInt(balance as bigint);
			const remaining = max > bal ? max - bal : 0n;

			return {
				isLoading: false,
				error: null,
				maxPerWallet: max,
				currentBalance: bal,
				remaining,
			};
		},
		staleTime: 10_000,
		refetchInterval: 30_000,
		retry: 2,
	});

	if (!enabled) {
		return {
			isLoading: false,
			error: null,
			maxPerWallet: null,
			currentBalance: null,
			remaining: null,
		};
	}

	if (query.isLoading) {
		return {
			isLoading: true,
			error: null,
			maxPerWallet: null,
			currentBalance: null,
			remaining: null,
		};
	}

	if (query.error) {
		return {
			isLoading: false,
			error: query.error.message,
			maxPerWallet: null,
			currentBalance: null,
			remaining: null,
		};
	}

	return query.data ?? {
		isLoading: false,
		error: null,
		maxPerWallet: null,
		currentBalance: null,
		remaining: null,
	};
}

