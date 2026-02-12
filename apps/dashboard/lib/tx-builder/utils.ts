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
 * Convert a parameter value to the correct type based on its type definition
 */
export function convertParamValue(
	value: any,
	paramType: "address" | "uint256" | "uint96" | "bool" | "string",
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
		default:
			throw new Error(`Unknown parameter type: ${paramType}`);
	}
}
