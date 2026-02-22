// ENV VAR KULLANMAZ - LatestDeployment.json tek kaynak
import { getContractAddress as getContractAddressFromFile } from "./get-contract-address.js";

export function getContractAddress(): `0x${string}` {
	return getContractAddressFromFile();
}

export function getContractAddressString(): string {
	return getContractAddressFromFile();
}

export function getRpcUrl(): string {
	const key = process.env.ALCHEMY_API_KEY;
	if (!key) {
		throw new Error("ALCHEMY_API_KEY is required for historical events");
	}
	return `https://eth-sepolia.g.alchemy.com/v2/${key}`;
}
