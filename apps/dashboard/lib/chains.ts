import { defineChain } from "thirdweb";
import { getRpcUrl } from "@/lib/config/network";

/**
 * Sepolia chain tanımı (merkezi RPC URL ile).
 * thirdweb v5'te defineChain ile custom rpc verilebilir.
 */
export const sepoliaAlchemy = defineChain({
	id: 11155111,
	rpc: getRpcUrl(11155111),
	nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
	name: "Sepolia",
});
