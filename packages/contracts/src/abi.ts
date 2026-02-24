// packages/contracts/src/abi.ts
/**
 * ArtSenseV3 ve ArtSenseFactory ABI'lerini LatestDeployment.json'dan alır.
 * Tek kaynak olarak LatestDeployment.json kullanılır.
 */
import {
	getArtSenseV3ABI,
	getArtSenseFactoryABI,
	type NetworkName,
} from "./deployment.js";

/**
 * ArtSenseV3 ABI'sini döner (sepolia network için).
 * @deprecated Use getArtSenseV3ABI() directly for better flexibility
 */
export const ArtSenseV3ABI = getArtSenseV3ABI("sepolia") as any;

/**
 * Network'e göre ArtSenseV3 ABI'sini döner.
 */
export function getArtSenseV3ABIForNetwork(network: NetworkName = "sepolia"): any {
	const abi = getArtSenseV3ABI(network);
	if (!abi) {
		throw new Error(`ArtSenseV3 ABI not found for network: ${network}`);
	}
	return abi;
}

/**
 * ArtSenseFactory ABI'sini döner (sepolia network için).
 * Factory webhook'ta ArtSenseCreated event'ini decode etmek için kullanılır.
 */
export const ArtSenseFactoryABI = getArtSenseFactoryABI("sepolia") as any;

/**
 * Network'e göre ArtSenseFactory ABI'sini döner.
 * decodeEventLog({ abi: getArtSenseFactoryABIForNetwork("sepolia"), ... }) ile kullanılabilir.
 */
export function getArtSenseFactoryABIForNetwork(network: NetworkName = "sepolia"): any {
	const abi = getArtSenseFactoryABI(network);
	if (!abi) {
		throw new Error(`ArtSenseFactory ABI not found for network: ${network}`);
	}
	return abi;
}

// Backward compatibility - V2 referanslarını V3'e yönlendir
export const ArtSenseV2ABI = ArtSenseV3ABI;
