// packages/contracts/src/chains.ts
import { defineChain } from "thirdweb";
import { SEPOLIA_CHAIN_ID } from "./addresses.js";
/**
 * Alchemy RPC ile Sepolia chain üretir.
 * defineChain custom rpc destekler. :contentReference[oaicite:4]{index=4}
 */
export function getSepoliaAlchemyChain(alchemyApiKey) {
    return defineChain({
        id: SEPOLIA_CHAIN_ID,
        name: "Sepolia",
        rpc: `https://eth-sepolia.g.alchemy.com/v2/${alchemyApiKey}`,
        nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    });
}
