"use client";

import { useQuery } from "@tanstack/react-query";
import { getSafeMetadata } from "../safe/owners-cache";
import { getSafeAddress } from "../safe/config";

const SAFE_METADATA_QUERY_KEY = "safeMetadata";

interface UseSafeMetadataOptions {
	/** When false, query is disabled (no fetch). Default true. */
	enabled?: boolean;
	/**
	 * Bağlı cüzdan zinciri — TX Service path (sep/eth) için.
	 * Üst bileşen `useActiveWalletChain()` ile iletir; burada hook kullanmıyoruz (döngüsel import / provider sırası riski).
	 */
	chainId?: number;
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
	const chainId = options?.chainId;

	return useQuery({
		queryKey: [SAFE_METADATA_QUERY_KEY, address ?? "", chainId ?? "no-chain"],
		queryFn: () => getSafeMetadata(address!, chainId),
		enabled: enabled && !!address && /^0x[0-9a-fA-F]{40}$/.test(address),
		staleTime: 60_000,
	});
}
