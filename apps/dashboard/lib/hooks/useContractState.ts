"use client";

import { useQuery } from "@tanstack/react-query";
import { useActiveWalletChain } from "thirdweb/react";
import { readContract } from "thirdweb";
import { getArtSenseV3Contract, getErc20Contract } from "@fragmented-art/contracts";
import { getClient, getAlchemyApiKey } from "../web3";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";
import { isRateLimitError, mapWithConcurrency, toError, withRetry } from "@/lib/rpc/retry";

export type ContractStateValue = bigint | number | boolean | string | string[] | null;

export interface ContractState {
	[key: string]: ContractStateValue;
}

/** Query key factory for contract state — enables targeted invalidation */
export function contractStateQueryKey(
	contractAddress: string | undefined,
	chainId: number | undefined,
	readChecks: string[]
): readonly [string, string, number | undefined, string] {
	const checksKey = [...readChecks].sort().join(",");
	return ["contract-state", contractAddress ?? "none", chainId ?? 0, checksKey] as const;
}

async function fetchContractState(
	contractAddress: string,
	readChecks: string[]
): Promise<ContractState> {
	const client = getClient();
	const alchemyKey = getAlchemyApiKey();

	const contract = getArtSenseV3Contract({
		client,
		alchemyApiKey: alchemyKey,
		address: contractAddress as `0x${string}`,
	});

	const safeRead = async <T>(fn: () => Promise<T>): Promise<T> => {
		return withRetry(fn, { retries: 3, retryOn: isRateLimitError });
	};

	const results = await mapWithConcurrency(readChecks, 3, async (check) => {
		let value: ContractStateValue = null;
		try {
			switch (check) {
				case "saleEnabled":
					value = await safeRead(() =>
						readContract({
							contract,
							method: "function saleEnabled() view returns (bool)",
							params: [],
						})
					);
					break;
				case "dueDate":
					value = await safeRead(() =>
						readContract({
							contract,
							method: "function dueDate() view returns (uint256)",
							params: [],
						})
					);
					break;
				case "publicMinted":
					value = await safeRead(() =>
						readContract({
							contract,
							method: "function publicMinted() view returns (uint256)",
							params: [],
						})
					);
					break;
				case "reservedMinted":
					value = await safeRead(() =>
						readContract({
							contract,
							method: "function reservedMinted() view returns (uint256)",
							params: [],
						})
					);
					break;
				case "PUBLIC_SUPPLY":
					value = await safeRead(() =>
						readContract({
							contract,
							method: "function PUBLIC_SUPPLY() view returns (uint256)",
							params: [],
						})
					);
					break;
				case "RESERVE_SUPPLY":
					value = await safeRead(() =>
						readContract({
							contract,
							method: "function RESERVE_SUPPLY() view returns (uint256)",
							params: [],
						})
					);
					break;
				case "maxPerWallet":
					value = await safeRead(() =>
						readContract({
							contract,
							method: "function maxPerWallet() view returns (uint256)",
							params: [],
						})
					);
					break;
				case "refundFeeBps":
					value = await safeRead(() =>
						readContract({
							contract,
							method: "function refundFeeBps() view returns (uint96)",
							params: [],
						})
					);
					break;
				case "auctionProceedsPerToken":
					value = await safeRead(() =>
						readContract({
							contract,
							method: "function auctionProceedsPerToken() view returns (uint256)",
							params: [],
						})
					);
					break;
				case "paused":
					value = await safeRead(() =>
						readContract({
							contract,
							method: "function paused() view returns (bool)",
							params: [],
						})
					);
					break;
				case "paymentToken":
					value = await safeRead(() =>
						readContract({
							contract,
							method: "function paymentToken() view returns (address)",
							params: [],
						})
					);
					break;
				case "preSaleQuantity":
					value = await safeRead(() =>
						readContract({
							contract,
							method: "function preSaleQuantity() view returns (uint256)",
							params: [],
						})
					);
					break;
				case "openSaleQuantity":
					value = await safeRead(() =>
						readContract({
							contract,
							method: "function openSaleQuantity() view returns (uint256)",
							params: [],
						})
					);
					break;
				case "preSalePrice":
					value = await safeRead(() =>
						readContract({
							contract,
							method: "function preSalePrice() view returns (uint256)",
							params: [],
						})
					);
					break;
				case "openSalePrice":
					value = await safeRead(() =>
						readContract({
							contract,
							method: "function openSalePrice() view returns (uint256)",
							params: [],
						})
					);
					break;
				case "contractPaymentTokenBalance": {
					const tokenAddress = await safeRead(() =>
						readContract({
							contract,
							method: "function paymentToken() view returns (address)",
							params: [],
						})
					);
					if (
						typeof tokenAddress === "string" &&
						tokenAddress !== "0x0000000000000000000000000000000000000000"
					) {
						const tokenContract = getErc20Contract({
							client,
							alchemyApiKey: getAlchemyApiKey(),
							token: tokenAddress as `0x${string}`,
						});
						value = await safeRead(() =>
							readContract({
								contract: tokenContract,
								method: "balanceOf",
								params: [contractAddress as `0x${string}`],
							})
						);
					} else {
						value = null;
					}
					break;
				}
				case "excludedWallets": {
					const list = await safeRead(() =>
						readContract({
							contract,
							method: "function getWalletLimitExcludedAddresses() view returns (address[])",
							params: [],
						})
					);
					value = Array.isArray(list) ? list : [];
					break;
				}
				default:
					value = null;
			}
		} catch (err) {
			// Rate limit ise toplam sorguyu fail ederek React Query retry kullanalim.
			if (isRateLimitError(err)) {
				throw toError(err);
			}
			value = null;
		}

		return { key: check, value };
	});

	const newState: ContractState = {};
	for (const { key, value } of results) {
		newState[key] = value;
	}

	return newState;
}

/** Stable empty array to avoid new reference on each render */
const EMPTY_READ_CHECKS: string[] = [];

/**
 * Hook to read contract state values based on readChecks array.
 * Uses React Query for caching — overlapping readChecks across cards share the same RPC response.
 */
export function useContractState(readChecks?: string[]) {
	const chain = useActiveWalletChain();
	const { selectedContract } = useSelectedContract();

	const checks = readChecks && readChecks.length > 0 ? readChecks : EMPTY_READ_CHECKS;
	const contractAddress = selectedContract?.address;
	const chainId = chain?.id;

	const enabled = checks.length > 0 && !!contractAddress && !!chainId;

	const query = useQuery<ContractState, Error>({
		queryKey: contractStateQueryKey(contractAddress, chainId, checks),
		enabled,
		queryFn: async () => {
			if (!contractAddress) {
				throw new Error("Please select a contract from the navbar");
			}
			return fetchContractState(contractAddress, checks);
		},
		staleTime: 15_000, // 15s — contract state changes infrequently
		gcTime: 60_000, // 1 min cache retention
		refetchOnWindowFocus: true, // Refresh when user returns to tab
		refetchInterval: 60_000, // Reduce RPC burst / rate limit pressure
		retry: 2,
		retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 10_000),
	});

	if (!enabled) {
		return {
			state: {} as ContractState,
			isLoading: false,
			error: null,
			refetch: () => {},
		};
	}

	return {
		state: query.data ?? ({} as ContractState),
		isLoading: query.isLoading,
		error: query.error?.message ?? null,
		refetch: query.refetch,
	};
}
