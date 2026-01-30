import { defineChain } from "thirdweb";

/**
 * Alchemy RPC ile Sepolia chain tanımı.
 * thirdweb v5'te defineChain ile custom rpc verilebilir.  :contentReference[oaicite:4]{index=4}
 */
export const sepoliaAlchemy = defineChain({
	id: 11155111,
	rpc: `https://eth-sepolia.g.alchemy.com/v2/${process.env.NEXT_PUBLIC_ALCHEMY_API_KEY}`,
	nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
	name: "Sepolia",
});
