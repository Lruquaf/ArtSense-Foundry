import { isAddress } from "viem";
import type { ValidationResult, FunctionParam } from "./types";

export function validateAddress(value: string): ValidationResult {
	if (!value || value.trim() === "") {
		return { valid: false, error: "Address is required" };
	}

	if (!isAddress(value)) {
		return { valid: false, error: "Invalid address format" };
	}

	if (value.toLowerCase() === "0x0000000000000000000000000000000000000000") {
		return { valid: false, error: "Zero address not allowed" };
	}

	return { valid: true };
}

export function validateUint256(value: string): ValidationResult {
	if (!value || value.trim() === "") {
		return { valid: false, error: "Value is required" };
	}

	try {
		const num = BigInt(value);
		if (num < 0n) {
			return { valid: false, error: "Value must be non-negative" };
		}
		return { valid: true };
	} catch {
		return { valid: false, error: "Invalid number format" };
	}
}

export function validateUint96(value: string): ValidationResult {
	const uint256Result = validateUint256(value);
	if (!uint256Result.valid) {
		return uint256Result;
	}

	try {
		const num = BigInt(value);
		// uint96 max value: 2^96 - 1
		const maxUint96 = BigInt("79228162514264337593543950335");
		if (num > maxUint96) {
			return {
				valid: false,
				error: "Value exceeds uint96 maximum (79228162514264337593543950335)",
			};
		}
		return { valid: true };
	} catch {
		return { valid: false, error: "Invalid number format" };
	}
}

export function validateBool(value: boolean | string): ValidationResult {
	if (typeof value === "boolean") {
		return { valid: true };
	}
	if (typeof value === "string") {
		const lower = value.toLowerCase();
		if (lower === "true" || lower === "false") {
			return { valid: true };
		}
	}
	return { valid: false, error: "Value must be true or false" };
}

export function validateString(value: string): ValidationResult {
	if (!value || value.trim() === "") {
		return { valid: false, error: "String is required" };
	}
	return { valid: true };
}

export function validateBytes32(value: string): ValidationResult {
	if (!value || value.trim() === "") {
		return { valid: false, error: "Role name is required (e.g. OPERATOR_ROLE)" };
	}
	// String input: any non-empty string is valid (will be hashed via keccak256)
	// Hex input: 0x + 64 hex chars also accepted
	const trimmed = value.trim();
	if (trimmed.startsWith("0x") && !/^0x[0-9a-fA-F]{64}$/.test(trimmed)) {
		return {
			valid: false,
			error: "Invalid hex: must be 0x followed by 64 hex characters",
		};
	}
	return { valid: true };
}

export function validateDueDate(value: string): ValidationResult {
	const uint256Result = validateUint256(value);
	if (!uint256Result.valid) {
		return uint256Result;
	}

	try {
		// D-2: BigInt kullan — Number 2^53’ten büyük timestamp’lerde precision kaybeder
		const timestamp = BigInt(value);
		const now = BigInt(Math.floor(Date.now() / 1000));
		if (timestamp <= now) {
			return { valid: false, error: "Due date must be in the future" };
		}
		return { valid: true };
	} catch {
		return { valid: false, error: "Invalid timestamp format" };
	}
}

export function validateRefundFeeBps(value: string): ValidationResult {
	const uint96Result = validateUint96(value);
	if (!uint96Result.valid) {
		return uint96Result;
	}

	try {
		const num = BigInt(value);
		const BPS_DENOM = 10000n;
		if (num >= BPS_DENOM) {
			return {
				valid: false,
				error: "Refund fee must be less than 10000 (100%)",
			};
		}
		return { valid: true };
	} catch {
		return { valid: false, error: "Invalid number format" };
	}
}

export function validateParam(
	param: FunctionParam,
	value: any
): ValidationResult {
	// Custom validation function takes precedence
	if (param.validation) {
		return param.validation(value);
	}

	// Type-based validation
	switch (param.type) {
		case "address":
			return validateAddress(String(value));
		case "uint256":
			return validateUint256(String(value));
		case "uint96":
			return validateUint96(String(value));
		case "bool":
			return validateBool(value);
		case "string":
			return validateString(String(value));
		case "bytes32":
			return validateBytes32(String(value));
		default:
			return { valid: false, error: `Unknown parameter type: ${param.type}` };
	}
}

export function validateParams(
	params: FunctionParam[],
	values: Record<string, any>
): { valid: boolean; errors: Record<string, string> } {
	const errors: Record<string, string> = {};

	// Handle empty params array or undefined/null params
	if (!params || !Array.isArray(params) || params.length === 0) {
		return {
			valid: true,
			errors: {},
		};
	}

	for (const param of params) {
		const value = values[param.name];
		const result = validateParam(param, value);

		if (!result.valid) {
			errors[param.name] = result.error || "Invalid value";
		}
	}

	return {
		valid: Object.keys(errors).length === 0,
		errors,
	};
}
