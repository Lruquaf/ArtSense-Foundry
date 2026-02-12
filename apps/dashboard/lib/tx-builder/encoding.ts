import { encodeFunctionData } from "viem";
import { ArtSenseV2ABI } from "@fragmented-art/contracts";
import type { OwnerFunction, FunctionDefinition } from "./types";
import { FUNCTION_DEFINITIONS } from "./functions";
import { convertParamValue } from "./utils";

export function encodeTransaction(
	functionName: OwnerFunction,
	params: any[]
): string {
	try {
		// For functions with no parameters, pass empty array
		const args = Array.isArray(params) ? params : [];
		
		const data = encodeFunctionData({
			abi: ArtSenseV2ABI,
			functionName,
			args,
		});
		return data;
	} catch (error) {
		throw new Error(
			`Failed to encode transaction: ${error instanceof Error ? error.message : String(error)}`
		);
	}
}

/**
 * Prepare transaction parameters from param values using FunctionDefinition
 * This is a generic approach that works for all functions without manual switch-case
 */
export function prepareTransactionParams(
	functionName: OwnerFunction,
	paramValues: Record<string, any>
): any[] {
	if (!functionName) {
		throw new Error("Function name is required");
	}

	// Get function definition
	const functionDef = FUNCTION_DEFINITIONS[functionName];
	if (!functionDef) {
		throw new Error(`Unknown function: ${functionName}`);
	}

	// If function has no parameters, return empty array
	if (!functionDef.params || functionDef.params.length === 0) {
		return [];
	}

	try {
		// Convert each parameter value to the correct type based on FunctionDefinition
		const params = functionDef.params.map((param) => {
			const value = paramValues[param.name];
			return convertParamValue(value, param.type, param.name);
		});

		return params;
	} catch (error) {
		// Re-throw with more context
		if (error instanceof Error) {
			throw error;
		}
		throw new Error(`Failed to prepare transaction parameters: ${String(error)}`);
	}
}
