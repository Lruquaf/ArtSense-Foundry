"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchEventStats, type EventStatsResponse } from "@/lib/api";

export interface UseEventStatsParams {
	fromDate?: string;
	toDate?: string;
	type?: string;
	address?: string;
}

/**
 * Hook to fetch event stats from Stats API
 */
export function useEventStats(params?: UseEventStatsParams) {
	return useQuery<EventStatsResponse>({
		queryKey: ["eventStats", params?.fromDate, params?.toDate, params?.type, params?.address],
		queryFn: () => fetchEventStats(params),
		enabled: typeof window !== "undefined",
		staleTime: 30000, // 30 seconds
		refetchInterval: 60000, // 1 minute
		retry: 1,
		throwOnError: false,
	});
}
