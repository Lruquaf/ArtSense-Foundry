/**
 * Recursively convert BigInt to string for JSON serialization.
 */
export function serializeEventArgs(args: Record<string, unknown>): Record<string, unknown> {
	const serialized: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(args)) {
		if (typeof value === "bigint") {
			serialized[key] = value.toString();
		} else if (Array.isArray(value)) {
			serialized[key] = value.map((item) =>
				typeof item === "bigint" ? item.toString() : item,
			);
		} else if (value !== null && typeof value === "object") {
			serialized[key] = serializeEventArgs(value as Record<string, unknown>);
		} else {
			serialized[key] = value;
		}
	}
	return serialized;
}
