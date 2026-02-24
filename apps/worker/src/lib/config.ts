// ENV VAR KULLANMAZ - LatestDeployment.json tek kaynak
import { getContractAddress as getContractAddressFromFile } from "./get-contract-address.js";
import { getArtSenseFactoryAddress } from "@fragmented-art/contracts";
import { getKnownContracts } from "@fragmented-art/db";

/**
 * @deprecated Artık kullanılmamalı. Multi-address desteği için getKnownContractAddresses() kullanın.
 * Fallback olarak bırakılmıştır.
 */
export function getContractAddress(): `0x${string}` {
	return getContractAddressFromFile();
}

/**
 * @deprecated Artık kullanılmamalı. Multi-address desteği için getKnownContractAddresses() kullanın.
 */
export function getContractAddressString(): string {
	return getContractAddressFromFile();
}

/**
 * Tüm bilinen ArtSense kontrat adreslerini döner.
 * DB'den getKnownContracts() ile alınır.
 */
export async function getKnownContractAddresses(): Promise<`0x${string}`[]> {
	const contracts = await getKnownContracts();
	return contracts.map((c) => c as `0x${string}`);
}

/**
 * Factory kontrat adresini döner.
 * LatestDeployment.json'dan getArtSenseFactoryAddress("sepolia") ile alınır.
 * @returns Factory adresi veya null (yapılandırılmamışsa)
 */
export function getFactoryAddress(): `0x${string}` | null {
	const envAddr = process.env.ART_SENSE_FACTORY_ADDRESS;
	if (envAddr) {
		return envAddr as `0x${string}`;
	}
	return getArtSenseFactoryAddress("sepolia");
}

export function getRpcUrl(): string {
	const key = process.env.ALCHEMY_API_KEY;
	if (!key) {
		throw new Error("ALCHEMY_API_KEY is required for historical events");
	}
	return `https://eth-sepolia.g.alchemy.com/v2/${key}`;
}
