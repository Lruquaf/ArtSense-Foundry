import { getAddress, isAddress } from "viem";

export function validateEvmAddress(value: unknown) {
	const str =
		typeof value === "string"
			? value
			: value != null
				? String(value)
				: "";
	const trimmed = str.trim();

	if (!trimmed) {
		return { valid: false, error: "Address is required" };
	}
	if (!isAddress(trimmed)) {
		return { valid: false, error: "Enter a valid EVM address" };
	}
	try {
		// Ensures checksum is correct; throws if invalid
		getAddress(trimmed);
		return { valid: true as const, error: undefined };
	} catch {
		return { valid: false, error: "Invalid checksum address" };
	}
}


