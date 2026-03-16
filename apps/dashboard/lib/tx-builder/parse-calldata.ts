/**
 * Parse calldata to extract function name and params
 *
 * Used to decode Safe Transaction Service transaction data
 * for display in the UI.
 */

import { decodeFunctionData } from "viem";
import { ArtSenseV3ABI } from "@fragmented-art/contracts";
import type { OwnerFunction } from "./types";
import { FUNCTION_DEFINITIONS } from "./functions";
import { getFactoryAbi } from "@/lib/contracts";

/**
 * Parse ArtSenseV3 calldata to get function name and decoded params.
 * Falls back to factory ABI decoding for createArtSense proposals.
 */
export function parseArtSenseCalldata(data: string): {
	functionName: OwnerFunction | string | null;
	params: Record<string, unknown>;
} {
	if (!data || data === "0x") {
		return { functionName: null, params: {} };
	}

	// Try ArtSenseV3 ABI first
	try {
		const decoded = decodeFunctionData({
			abi: ArtSenseV3ABI,
			data: data as `0x${string}`,
		});

		const functionName = decoded.functionName as OwnerFunction;

		// Validate it's a known owner function
		if (!(functionName in FUNCTION_DEFINITIONS)) {
			return { functionName: null, params: {} };
		}

		// Build params object from args
		const functionDef = FUNCTION_DEFINITIONS[functionName];
		const params: Record<string, unknown> = {};

		if (decoded.args && functionDef.params) {
			functionDef.params.forEach((param, index) => {
				const value = (decoded.args as unknown[])[index];
				if (value !== undefined) {
					params[param.name] = value;
				}
			});
		}

		return { functionName, params };
	} catch {
		// Not an ArtSenseV3 function — fall through to factory ABI
	}

	// Try factory ABI (createArtSense)
	try {
		const factoryAbi = getFactoryAbi();
		const decoded = decodeFunctionData({
			abi: factoryAbi,
			data: data as `0x${string}`,
		});

		if (decoded.functionName === "createArtSense") {
			// args[0] is the InitParams struct
			const initParams = (decoded.args as unknown[])[0] as Record<string, unknown> | undefined;
			const params: Record<string, unknown> = {};

			if (initParams && typeof initParams === "object") {
				// Extract key fields for display (name + symbol first for the description)
				const fieldOrder = [
					"name", "symbol", "baseTokenURI", "finalTokenURI",
					"multisigAdmin", "operators",
					"paymentToken", "maxSupply", "reserveSupply", "publicSupply",
					"dueDate", "refundFeeBps", "maxPerWallet",
					"preSaleQty", "openSaleQty", "preSalePrice", "openSalePrice",
				];
				for (const key of fieldOrder) {
					if (key in initParams) {
						params[key] = initParams[key];
					}
				}
			}

			return { functionName: "createArtSense", params };
		}
	} catch {
		// Factory ABI not available or decode failed
	}

	return { functionName: null, params: {} };
}

/** Safe MultiSend ABI - sadece multiSend fonksiyonu */
const MULTISEND_ABI = [
	{
		inputs: [{ name: "transactions", type: "bytes" }],
		name: "multiSend",
		type: "function",
	},
] as const;

export interface DecodedMultiSendTx {
	to: string;
	value: string;
	data: string;
}

/**
 * Decode Safe MultiSend calldata to extract inner transactions.
 * Format: op(1) + to(20) + value(32) + dataLen(32) + data(dataLen) per tx.
 */
export function decodeMultiSendTransactions(data: string): DecodedMultiSendTx[] {
	if (!data || data === "0x" || data.length < 10) return [];

	try {
		const decoded = decodeFunctionData({
			abi: MULTISEND_ABI,
			data: data as `0x${string}`,
		});
		if (decoded.functionName !== "multiSend") return [];

		const transactionsBytes = (decoded.args as [string])[0];
		if (!transactionsBytes || typeof transactionsBytes !== "string") return [];

		const hex = transactionsBytes.startsWith("0x") ? transactionsBytes : `0x${transactionsBytes}`;
		const result: DecodedMultiSendTx[] = [];
		let offset = 2; // skip 0x

		while (offset < hex.length) {
			if (offset + 2 + 40 + 64 + 64 > hex.length) break; // min: op(2) + to(40) + value(64) + dataLen(64) hex chars
			const op = parseInt(hex.slice(offset, offset + 2), 16);
			offset += 2;
			const to = `0x${hex.slice(offset, offset + 40)}`;
			offset += 40;
			const valueHex = hex.slice(offset, offset + 64);
			offset += 64;
			const dataLenHex = hex.slice(offset, offset + 64);
			offset += 64;
			const dataLen = parseInt(dataLenHex, 16);
			const dataHex = hex.slice(offset, offset + dataLen * 2);
			offset += dataLen * 2;

			const value = BigInt(`0x${valueHex}`).toString();
			const innerData = dataHex ? `0x${dataHex}` : "0x";
			result.push({ to, value, data: innerData });
		}
		return result;
	} catch {
		return [];
	}
}
