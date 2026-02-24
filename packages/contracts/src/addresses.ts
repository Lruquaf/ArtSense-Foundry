// packages/contracts/src/addresses.ts
/**
 * Contract adreslerini LatestDeployment.json'dan alır.
 * Faz 5: Dashboard kontrat listesi için Factory kullanır; bu adresler sadece
 * getArtSenseV3Contract fallback ve worker gap-backfill için kullanılır.
 */
import { getArtSenseV3Address, getChainId, type NetworkName } from "./deployment.js";

/**
 * ArtSenseV3 Sepolia adresini LatestDeployment.json'dan alır.
 * @deprecated Faz 5: Dashboard artık Factory'den liste alır; sadece fallback/gap-backfill için.
 */
export const ARTSENSE_V3_SEPOLIA_ADDRESS: `0x${string}` =
	(getArtSenseV3Address("sepolia") ??
		"0x4c3cc71fe77dbbf26f653be449f1e51ddd0f3ef0") as `0x${string}`;

/**
 * Sepolia chain ID'yi LatestDeployment.json'dan alır.
 */
export const SEPOLIA_CHAIN_ID: number = getChainId("sepolia") ?? 11155111;

// Backward compatibility - V2 referanslarını V3'e yönlendir
export const ARTSENSE_V2_SEPOLIA_ADDRESS = ARTSENSE_V3_SEPOLIA_ADDRESS;

/**
 * Network'e göre ArtSenseV3 adresini döner.
 * @deprecated Faz 5: Mümkünse opts.address ile getArtSenseV3Contract çağırın.
 */
export function getArtSenseV3AddressForNetwork(
	network: NetworkName = "sepolia",
): `0x${string}` {
	const address = getArtSenseV3Address(network);
	if (!address) {
		throw new Error(`ArtSenseV3 address not found for network: ${network}`);
	}
	return address;
}
