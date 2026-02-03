import { ARTSENSE_V2_SEPOLIA_ADDRESS } from "@fragmented-art/contracts";

export function getContractAddress(): `0x${string}` | undefined {
	const addr = process.env.CONTRACT_ADDRESS as `0x${string}` | undefined;
	if (addr) return addr;
	return ARTSENSE_V2_SEPOLIA_ADDRESS as `0x${string}`;
}

export function getContractAddressString(): string | undefined {
	return process.env.CONTRACT_ADDRESS ?? undefined;
}

export function getRpcUrl(): string {
	const key = process.env.ALCHEMY_API_KEY;
	if (!key) {
		throw new Error("ALCHEMY_API_KEY is required for historical events");
	}
	return `https://eth-sepolia.g.alchemy.com/v2/${key}`;
}
