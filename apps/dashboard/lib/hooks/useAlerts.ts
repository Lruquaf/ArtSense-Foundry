"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchAlerts, type AlertsResponse } from "@/lib/api";

export interface UseAlertsParams {
	severity?: string;
	type?: string;
	from?: string;
	to?: string;
	limit?: number;
	offset?: number;
}

/**
 * Hook to fetch alerts from worker API
 */
export function useAlerts(params?: UseAlertsParams) {
	return useQuery<AlertsResponse>({
		queryKey: ["alerts", params?.severity, params?.type, params?.from, params?.to, params?.limit, params?.offset],
		queryFn: () => fetchAlerts(params),
		enabled: typeof window !== "undefined",
		staleTime: 10000, // 10 seconds
		refetchInterval: 30000, // 30 seconds
		retry: 2,
		retryDelay: 1000,
		throwOnError: false,
	});
}
