/**
 * CSV import utilities for V1 batch mode transaction functions.
 * Supports mintForWeb2User, refundForWeb2User, setAuctionPaymentStatus.
 */

import { isAddress } from "viem";
import type { V1OwnerFunction } from "./v1-types";

interface V1CsvImportConfig {
	/** CSV column names (lowercase) mapped to function param names */
	columns: Record<string, string>;
	/** Required columns (lowercase) for validation */
	required: string[];
}

const V1_CSV_CONFIG: Partial<Record<V1OwnerFunction, V1CsvImportConfig>> = {
	mintForWeb2User: {
		columns: { address: "to", quantity: "quantity" },
		required: ["address", "quantity"],
	},
	refundForWeb2User: {
		columns: { user: "user", tokenid: "tokenId" },
		required: ["user", "tokenid"],
	},
	setAuctionPaymentStatus: {
		columns: { tokenowner: "tokenOwner" },
		required: ["tokenowner"],
	},
};

export function supportsV1CsvImport(functionName: V1OwnerFunction): boolean {
	return functionName in V1_CSV_CONFIG;
}

export interface V1CsvImportResult {
	rows: Record<string, unknown>[];
	errors: string[];
}

function parseCsvLine(line: string): string[] {
	const result: string[] = [];
	let current = "";
	let inQuotes = false;
	for (let i = 0; i < line.length; i++) {
		const c = line[i];
		if (c === '"') {
			inQuotes = !inQuotes;
		} else if (inQuotes) {
			current += c;
		} else if (c === ",") {
			result.push(current.trim());
			current = "";
		} else {
			current += c;
		}
	}
	result.push(current.trim());
	return result;
}

export function parseV1CsvForFunction(
	csvText: string,
	functionName: V1OwnerFunction,
): V1CsvImportResult {
	const config = V1_CSV_CONFIG[functionName];
	if (!config) {
		return { rows: [], errors: [`CSV import not supported for: ${functionName}`] };
	}

	const errors: string[] = [];
	const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
	if (lines.length < 2) {
		return {
			rows: [],
			errors: ["CSV must contain at least one header row and one data row"],
		};
	}

	const rawHeaders = parseCsvLine(lines[0]);
	const headers = rawHeaders.map((h) => h.trim().toLowerCase());
	const headerMap = new Map<string, number>(headers.map((h, i) => [h, i]));

	for (const req of config.required) {
		if (!headerMap.has(req)) {
			errors.push(`Missing column: "${req}" (CSV headers: ${rawHeaders.join(", ")})`);
		}
	}
	if (errors.length > 0) return { rows: [], errors };

	const rows: Record<string, unknown>[] = [];
	for (let lineIdx = 1; lineIdx < lines.length; lineIdx++) {
		const values = parseCsvLine(lines[lineIdx]);
		const row: Record<string, unknown> = {};

		for (const [csvCol, paramName] of Object.entries(config.columns)) {
			const idx = headerMap.get(csvCol);
			if (idx === undefined) continue;
			const raw = (values[idx] ?? "").trim();
			if (!raw) continue;

			if (paramName === "to" || paramName === "user" || paramName === "tokenOwner") {
				if (!isAddress(raw)) {
					errors.push(`Row ${lineIdx + 1}: Invalid address "${raw}"`);
					continue;
				}
				row[paramName] = raw;
			} else if (paramName === "quantity" || paramName === "tokenId") {
				try {
					const num = BigInt(raw);
					if (num < 0n) {
						errors.push(`Row ${lineIdx + 1}: Value must not be negative`);
						continue;
					}
					row[paramName] = raw;
				} catch {
					errors.push(`Row ${lineIdx + 1}: Invalid number "${raw}"`);
					continue;
				}
			}
		}

		if (Object.keys(row).length === 0) continue;
		rows.push(row);
	}

	return { rows, errors };
}

export function getV1CsvFormat(functionName: V1OwnerFunction): string {
	switch (functionName) {
		case "mintForWeb2User":
			return "address, quantity";
		case "refundForWeb2User":
			return "user, tokenId";
		case "setAuctionPaymentStatus":
			return "tokenOwner";
		default:
			return "";
	}
}
