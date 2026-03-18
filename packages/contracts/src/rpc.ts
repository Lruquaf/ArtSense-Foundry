/**
 * Merkezi Alchemy RPC URL konfigürasyonu.
 * Worker ve Dashboard tarafından paylaşılır.
 */

export const ALCHEMY_RPC_BASE = "https://eth-{network}.g.alchemy.com/v2" as const;

export type AlchemyNetwork = "sepolia" | "mainnet";

/**
 * Alchemy Ethereum L1 RPC URL'i oluşturur.
 * @param network - sepolia veya mainnet
 * @param apiKey - Alchemy API key
 */
export function getAlchemyRpcUrl(network: AlchemyNetwork, apiKey: string): string {
	return ALCHEMY_RPC_BASE.replace("{network}", network) + `/${apiKey}`;
}
