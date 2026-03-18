import { defineChain } from "thirdweb";
import { getRpcUrl, getNetworkByChainId } from "@/lib/config/network";
import { SAFE_CONFIG } from "@/lib/safe/config";

/**
 * Uygulama chain tanımı — config'den (NEXT_PUBLIC_SAFE_CHAIN_ID / NEXT_PUBLIC_CHAIN_ID).
 * Hardcoded 11155111 / "Sepolia" yerine merkezi config kullanır.
 */
export const appChain = defineChain({
	id: SAFE_CONFIG.CHAIN_ID,
	rpc: getRpcUrl(SAFE_CONFIG.CHAIN_ID),
	nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
	name: getNetworkByChainId(SAFE_CONFIG.CHAIN_ID).label,
});

/** @deprecated appChain kullanın */
export const sepoliaAlchemy = appChain;
