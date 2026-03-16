import type { OwnerFunction } from "./types";

function shortenAddress(address: string): string {
	if (!address) return "";
	if (address.length < 10) return address;
	return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

export function generateDescription(
	functionName: OwnerFunction | string,
	params?: Record<string, unknown>
): string {
	if (!params || Object.keys(params).length === 0) {
		return String(functionName);
	}

	// For factory createArtSense, only show name and symbol
	if (functionName === "createArtSense") {
		const name = params.name != null ? String(params.name) : null;
		const symbol = params.symbol != null ? String(params.symbol) : null;
		if (name && symbol) {
			return `createArtSense(${name}, ${symbol})`;
		}
		if (name) {
			return `createArtSense(${name})`;
		}
		return "createArtSense";
	}

	const paramValues = Object.values(params)
		.map((v) => {
			if (typeof v === "string" && v.startsWith("0x") && v.length === 42) {
				return shortenAddress(v);
			}
			return String(v);
		})
		.join(", ");

	return `${String(functionName)}(${paramValues})`;
}

/**
 * Description for batch operations (e.g. "purchaseForWeb2User (batch × 3)").
 */
export function generateBatchDescription(
	functionName: OwnerFunction | string,
	paramRows: Record<string, unknown>[]
): string {
	const n = paramRows?.length ?? 0;
	return n > 0 ? `${String(functionName)} (batch × ${n})` : String(functionName);
}

/**
 * Description for role batch (multi-contract) operations.
 * e.g. "grantRole (batch × 5 contracts)"
 */
export function generateRoleBatchDescription(
	functionName: OwnerFunction | string,
	contractCount: number
): string {
	return contractCount > 0
		? `${String(functionName)} (batch × ${contractCount} contracts)`
		: String(functionName);
}

