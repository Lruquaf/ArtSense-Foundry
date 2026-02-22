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

/**
 * Parse ArtSenseV3 calldata to get function name and decoded params
 */
export function parseArtSenseCalldata(data: string): {
	functionName: OwnerFunction | null;
	params: Record<string, unknown>;
} {
	if (!data || data === "0x") {
		return { functionName: null, params: {} };
	}

	try {
		const decoded = decodeFunctionData({
			abi: ArtSenseV3ABI,
			data: data as `0x${string}`,
		});

		const functionName = decoded.functionName as OwnerFunction;

		// Validate it's an owner function
		if (!(functionName in FUNCTION_DEFINITIONS)) {
			return { functionName: null, params: {} };
		}

		// Build params object from args
		const functionDef = FUNCTION_DEFINITIONS[functionName];
		const params: Record<string, unknown> = {};

		if (decoded.args && functionDef.params) {
			functionDef.params.forEach((param, index) => {
				const value = decoded.args[index];
				if (value !== undefined) {
					params[param.name] = value;
				}
			});
		}

		return { functionName, params };
	} catch {
		return { functionName: null, params: {} };
	}
}
