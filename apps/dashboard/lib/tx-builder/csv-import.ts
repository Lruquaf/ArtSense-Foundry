/**
 * CSV import utilities for batch mode transaction functions.
 * Supports purchaseForWeb2User, refundForWeb2User, payProceeds.
 */

import { isAddress } from "viem";
import type { OwnerFunction } from "./types";
import { toBoolean } from "./utils";

export interface CsvImportConfig {
	/** CSV column names (case-insensitive) mapped to function param names */
	columns: Record<string, string>;
	/** Required columns for validation */
	required: string[];
}

function normalizeHeader(h: string): string {
	return h.trim().toLowerCase();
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

function parseBoolean(value: string): boolean {
	if (!value || value.trim() === "") return true; // default
	return toBoolean(value);
}

const CSV_CONFIG: Record<string, CsvImportConfig> = {
	purchaseForWeb2User: {
		columns: { address: "to", quantity: "quantity" },
		required: ["address", "quantity"],
	},
	refundForWeb2User: {
		columns: { tokenid: "tokenId" },
		required: ["tokenid"],
	},
	payProceeds: {
		columns: { tokenid: "tokenId", isonchain: "isOnchain" },
		required: ["tokenid"],
	},
};

export function getCsvImportConfig(functionName: OwnerFunction): CsvImportConfig | null {
	return CSV_CONFIG[functionName] ?? null;
}

export function supportsCsvImport(functionName: OwnerFunction): boolean {
	return getCsvImportConfig(functionName) !== null;
}

export interface CsvImportResult {
	rows: Record<string, any>[];
	errors: string[];
}

/**
 * Parse CSV text and return rows for the given function.
 * - purchaseForWeb2User: CSV columns "address", "quantity" -> { to, quantity }
 * - refundForWeb2User: CSV column "tokenId" -> { tokenId }
 * - payProceeds: CSV columns "tokenId", "isOnchain" -> { tokenId, isOnchain }
 */
export function parseCsvForFunction(
	csvText: string,
	functionName: OwnerFunction
): CsvImportResult {
	const config = getCsvImportConfig(functionName);
	if (!config) {
		return { rows: [], errors: [`CSV import desteklenmiyor: ${functionName}`] };
	}

	const errors: string[] = [];
	const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
	if (lines.length < 2) {
		return { rows: [], errors: ["CSV en az bir başlık satırı ve bir veri satırı içermeli"] };
	}

	const headerLine = lines[0];
	const headers = parseCsvLine(headerLine);
	const headerMap = new Map<string, number>();
	for (let i = 0; i < headers.length; i++) {
		const norm = normalizeHeader(headers[i]);
		headerMap.set(norm, i);
	}

	// Check required columns
	for (const req of config.required) {
		if (!headerMap.has(req)) {
			errors.push(`Eksik sütun: "${req}" (CSV başlıkları: ${headers.join(", ")})`);
		}
	}
	if (errors.length > 0) {
		return { rows: [], errors };
	}

	const rows: Record<string, any>[] = [];
	for (let lineIdx = 1; lineIdx < lines.length; lineIdx++) {
		const line = lines[lineIdx];
		const values = parseCsvLine(line);
		const row: Record<string, any> = {};

		for (const [csvCol, paramName] of Object.entries(config.columns)) {
			const idx = headerMap.get(normalizeHeader(csvCol));
			if (idx === undefined) continue;
			const raw = values[idx] ?? "";
			const trimmed = raw.trim();

			if (paramName === "to") {
				if (!trimmed) continue;
				if (!isAddress(trimmed)) {
					errors.push(`Satır ${lineIdx + 1}: Geçersiz address "${trimmed}"`);
					continue;
				}
				row[paramName] = trimmed;
			} else if (paramName === "quantity" || paramName === "tokenId") {
				if (!trimmed) continue;
				const num = BigInt(trimmed);
				if (num < 0n) {
					errors.push(`Satır ${lineIdx + 1}: Negatif değer olmamalı`);
					continue;
				}
				row[paramName] = trimmed;
			} else if (paramName === "isOnchain") {
				row[paramName] = parseBoolean(trimmed);
			}
		}

		// Skip empty rows
		if (Object.keys(row).length === 0) continue;

		// For functions with required params, ensure we have them
		if (functionName === "purchaseForWeb2User" && (!row.to || row.quantity === undefined)) {
			errors.push(`Satır ${lineIdx + 1}: address ve quantity zorunludur`);
			continue;
		}
		if (functionName === "refundForWeb2User" && !row.tokenId) {
			errors.push(`Satır ${lineIdx + 1}: tokenId zorunludur`);
			continue;
		}
		if (functionName === "payProceeds") {
			if (!row.tokenId) {
				errors.push(`Satır ${lineIdx + 1}: tokenId zorunludur`);
				continue;
			}
			if (row.isOnchain === undefined) {
				row.isOnchain = true; // default
			}
		}

		rows.push(row);
	}

	return { rows, errors };
}

export function getCsvExample(functionName: OwnerFunction): string {
	switch (functionName) {
		case "purchaseForWeb2User":
			return "address,quantity\n0x1234567890123456789012345678901234567890,1\n0xabcdefabcdefabcdefabcdefabcdefabcdefabcd,2";
		case "refundForWeb2User":
			return "tokenId\n123\n456";
		case "payProceeds":
			return "tokenId,isOnchain\n123,true\n456,false";
		default:
			return "";
	}
}
