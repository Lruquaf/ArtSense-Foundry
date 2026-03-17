/**
 * Merkezi block explorer (Etherscan) URL yardımcıları.
 *
 * Chain ID'ye göre doğru explorer base URL'ini döndürür.
 * NEXT_PUBLIC_ETHERSCAN_BASE env ile tüm zincirler için override edilebilir.
 */

import { getNetworkByChainId, getDefaultNetwork } from "./network";

const DEFAULT_CHAIN_ID =
	typeof process.env.NEXT_PUBLIC_CHAIN_ID !== "undefined"
		? Number(process.env.NEXT_PUBLIC_CHAIN_ID)
		: undefined;

/**
 * Explorer base URL'ini döndürür.
 * - NEXT_PUBLIC_ETHERSCAN_BASE set ise onu kullanır (tüm zincirler için override)
 * - chainId verilirse o zincire ait explorer URL'i döner
 * - chainId verilmezse varsayılan ağ (Sepolia veya NEXT_PUBLIC_CHAIN_ID) kullanılır
 */
export function getExplorerBaseUrl(chainId?: number | null): string {
	if (typeof window !== "undefined" && process.env.NEXT_PUBLIC_ETHERSCAN_BASE) {
		return process.env.NEXT_PUBLIC_ETHERSCAN_BASE.replace(/\/$/, "");
	}
	const network = chainId != null
		? getNetworkByChainId(chainId)
		: (DEFAULT_CHAIN_ID != null ? getNetworkByChainId(DEFAULT_CHAIN_ID) : getDefaultNetwork());
	return network.etherscanBaseUrl.replace(/\/$/, "");
}

/**
 * Transaction hash için explorer URL'i.
 */
export function getExplorerTxUrl(
	chainId: number | null | undefined,
	txHash: string
): string {
	const base = getExplorerBaseUrl(chainId ?? undefined);
	return `${base}/tx/${txHash}`;
}

/**
 * Adres için explorer URL'i.
 */
export function getExplorerAddressUrl(
	chainId: number | null | undefined,
	address: string
): string {
	const base = getExplorerBaseUrl(chainId ?? undefined);
	return `${base}/address/${address}`;
}
