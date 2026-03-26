"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchSystemStatus, type SystemStatus } from "@/lib/api";

/**
 * Hook to fetch and monitor system health status
 * Refetches every 30 seconds
 * Only runs on client-side (not during SSR)
 */
export function useSystemStatus() {
	return useQuery<SystemStatus>({
		queryKey: ["systemStatus"],
		queryFn: fetchSystemStatus,
		enabled: typeof window !== "undefined", // Only run on client-side
		refetchInterval: 60000, // 60 seconds
		staleTime: 30000, // 30 seconds
		refetchOnWindowFocus: false,
		refetchOnReconnect: true,
		// Worker başlamamış/crashed iken retry ile konsol spam'i önle
		retry: 1,
		retryDelay: 10000, // 10 saniye bekle (worker build/start için zaman tanı)
		throwOnError: false,
	});
}
