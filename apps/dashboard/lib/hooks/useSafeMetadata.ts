"use client";

import { useQuery } from "@tanstack/react-query";
import { getSafeMetadataWithCache } from "./useFunctionAccessGuard";
import { getSafeAddress } from "../safe/config";

const SAFE_METADATA_QUERY_KEY = "safeMetadata";

interface UseSafeMetadataOptions {
	/** When false, query is disabled (no fetch). Default true. */
	enabled?: boolean;
}

/**
 * K-2: Safe metadata (owners + threshold) from API.
 * Threshold API'den okunur; başarısızsa SAFE_CONFIG.THRESHOLD (env) fallback.
 */
export function useSafeMetadata(
	safeAddress?: string | null,
	options?: UseSafeMetadataOptions
) {
	const address = safeAddress ?? getSafeAddress();
	const enabled = options?.enabled ?? true;

	return useQuery({
		queryKey: [SAFE_METADATA_QUERY_KEY, address ?? ""],
		queryFn: () => getSafeMetadataWithCache(address!),
		enabled: enabled && !!address && /^0x[0-9a-fA-F]{40}$/.test(address),
		staleTime: 60_000,
	});
}
