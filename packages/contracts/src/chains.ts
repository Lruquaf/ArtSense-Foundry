// packages/contracts/src/chains.ts
import { defineChain, type Chain } from "thirdweb";
import { getAlchemyRpcUrl, type AlchemyNetwork } from "./rpc.js";
import { CHAIN_IDS } from "./explorer.js";

/**
 * Alchemy RPC ile chain üretir.
 * @param network - sepolia veya mainnet
 * @param alchemyApiKey - Alchemy API key
 */
export function getAlchemyChain(
	network: AlchemyNetwork,
	alchemyApiKey: string,
): Chain {
	const chainId = CHAIN_IDS[network];
	const rpc = getAlchemyRpcUrl(network, alchemyApiKey);
	const name = network === "mainnet" ? "Ethereum" : "Sepolia";
	return defineChain({
		id: chainId,
		name,
		rpc,
		nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
	});
}

/**
 * Alchemy RPC ile Sepolia chain üretir.
 * @deprecated getAlchemyChain("sepolia", apiKey) kullanın.
 */
export function getSepoliaAlchemyChain(alchemyApiKey: string): Chain {
	return getAlchemyChain("sepolia", alchemyApiKey);
}
