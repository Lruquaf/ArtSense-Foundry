"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";

export interface V1ContractStatus {
	contractAddress: string;
	chainId: number;
	network: string;
	name: string;
	symbol: string;
	maxSupply: string;
	reserveSupply: string;
	publicSupply: string;
	totalMinted: string;
	publicMinted: string;
	reservedMinted: string;
	publicRemaining: string;
	reserveRemaining: string;
	publicFillPercent: number;
	reserveFillPercent: number;
	refundedCount: number;
	refundedTokenIds: string[];
	auctionFullySettled: boolean;
	maxPerWallet: string;
	baseContractURI: string;
	baseTokenURIUnsettled: string;
	baseTokenURISettled: string;
	owner: string;
	pendingOwner: string | null;
	fetchedAt: string;
}

async function fetchV1Status(forceRefresh = false): Promise<V1ContractStatus> {
	const url = `/api/artsense-v1/status${forceRefresh ? "?refresh=true" : ""}`;
	const res = await fetch(url, { cache: "no-store" });
	if (!res.ok) {
		const body = await res.text().catch(() => "");
		throw new Error(`V1 status fetch failed (${res.status}): ${body}`);
	}
	return res.json();
}

export const V1_STATUS_QUERY_KEY = ["v1-contract-status"] as const;

/**
 * Fetches ArtSenseV1 on-chain status from the worker API.
 * The worker caches results for 30 s; here we add a 20 s stale time.
 */
export function useV1ContractStatus() {
	const query = useQuery<V1ContractStatus, Error>({
		queryKey: V1_STATUS_QUERY_KEY,
		queryFn: () => fetchV1Status(false),
		staleTime: 20_000,
		gcTime: 60_000,
		refetchOnWindowFocus: true,
		refetchInterval: 60_000,
		retry: 2,
		retryDelay: (i) => Math.min(1000 * 2 ** i, 10_000),
	});

	return {
		status: query.data ?? null,
		isLoading: query.isLoading,
		error: query.error?.message ?? null,
		refetch: query.refetch,
	};
}

/**
 * Imperatively force-refresh the V1 status and invalidate the React Query cache.
 */
export function useV1StatusRefresh() {
	const queryClient = useQueryClient();
	return async () => {
		await fetchV1Status(true);
		queryClient.invalidateQueries({ queryKey: V1_STATUS_QUERY_KEY });
	};
}
