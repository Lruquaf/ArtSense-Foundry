/**
 * Utility functions for transaction parameter conversion
 */

/**
 * Helper to convert boolean values (handles boolean, string "true"/"false")
 */
export function toBoolean(value: any): boolean {
	if (typeof value === "boolean") {
		return value;
	}
	if (typeof value === "string") {
		const lower = value.toLowerCase().trim();
		return lower === "true" || lower === "1";
	}
	return false;
}

/**
 * Helper to safely convert to BigInt
 */
export function toBigInt(value: any, paramName: string): bigint {
	if (value === undefined || value === null || value === "") {
		throw new Error(`Parameter ${paramName} is required`);
	}
	try {
		return BigInt(value);
	} catch (error) {
		throw new Error(`Invalid number format for ${paramName}: ${value}`);
	}
}

/**
 * Helper to safely get address
 */
export function toAddress(value: any, paramName: string): `0x${string}` {
	if (!value || (typeof value === "string" && value.trim() === "")) {
		throw new Error(`Parameter ${paramName} is required`);
	}
	return value as `0x${string}`;
}

/**
 * Helper to convert bytes32 (role) string to bytes32 format
 * Accepts hex string (with or without 0x prefix) and ensures it's 66 chars (0x + 64 hex chars)
 */
export function toBytes32(value: any, paramName: string): `0x${string}` {
	if (!value || (typeof value === "string" && value.trim() === "")) {
		throw new Error(`Parameter ${paramName} is required`);
	}
	const str = String(value).trim();
	// If it starts with 0x, use as is (but validate length)
	if (str.startsWith("0x")) {
		if (str.length !== 66) {
			throw new Error(`Parameter ${paramName} must be 66 characters (0x + 64 hex chars), got ${str.length}`);
		}
		return str as `0x${string}`;
	}
	// If no 0x prefix, add it
	if (str.length === 64) {
		return `0x${str}` as `0x${string}`;
	}
	throw new Error(`Parameter ${paramName} must be 64 hex characters (with or without 0x prefix)`);
}

/**
 * Convert a parameter value to the correct type based on its type definition
 */
export function convertParamValue(
	value: any,
	paramType: "address" | "uint256" | "uint96" | "bool" | "string" | "bytes32",
	paramName: string
): any {
	switch (paramType) {
		case "address":
			return toAddress(value, paramName);
		case "uint256":
		case "uint96":
			return toBigInt(value, paramName);
		case "bool":
			return toBoolean(value);
		case "string":
			if (!value || (typeof value === "string" && value.trim() === "")) {
				throw new Error(`Parameter ${paramName} is required`);
			}
			return String(value);
		case "bytes32":
			return toBytes32(value, paramName);
		default:
			throw new Error(`Unknown parameter type: ${paramType}`);
	}
}
