/**
 * Utility functions for transaction parameter conversion
 */

import { keccak256, toHex } from "viem";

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
 * Helper to convert bytes32 (role) string to bytes32 format.
 * Accepts string input (e.g. "OPERATOR_ROLE") and hashes via keccak256 to match Solidity:
 *   bytes32 public constant OPERATOR_ROLE = keccak256("OPERATOR_ROLE");
 * Also accepts raw hex (0x + 64 hex chars) for backward compatibility.
 */
export function toBytes32(value: any, paramName: string): `0x${string}` {
	if (!value || (typeof value === "string" && value.trim() === "")) {
		throw new Error(`Parameter ${paramName} is required`);
	}
	const str = String(value).trim();
	// If valid hex bytes32 (0x + 64 hex chars), use as-is
	if (str.startsWith("0x") && /^0x[0-9a-fA-F]{64}$/.test(str)) {
		return str as `0x${string}`;
	}
	// Otherwise treat as string: keccak256(bytes(str)) to match Solidity
	return keccak256(toHex(str)) as `0x${string}`;
}

/**
 * Display label for param type in UI (bytes32 artık string girişi kabul ediyor)
 */
export function getParamTypeLabel(param: { type: string }): string {
	if (param.type === "bytes32") return "string, örn. OPERATOR_ROLE";
	return param.type;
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
