import { encodeFunctionData, type Abi } from "viem";
import { getArtSenseV1ABI } from "@fragmented-art/contracts";
import type { V1OwnerFunction } from "./v1-types";
import { V1_FUNCTION_DEFINITIONS } from "./v1-functions";
import { convertParamValue } from "./utils";
import { getV1Network } from "@/lib/config/v1-network";

function getV1Abi(): Abi {
	const abi = getArtSenseV1ABI(getV1Network());
	if (!abi || !abi.length) {
		throw new Error("ArtSenseV1 ABI is not configured in ArtSenseV1Deployment.json");
	}
	return abi as Abi;
}

/**
 * Encode a V1 function call to calldata hex using the V1 ABI.
 */
export function encodeV1Transaction(functionName: V1OwnerFunction, params: unknown[]): string {
	const abi = getV1Abi();
	const data = encodeFunctionData({
		abi,
		functionName,
		args: params,
	});
	return data;
}

/**
 * Convert raw param values map to ordered args array using V1FunctionDefinition.
 */
export function prepareV1TransactionParams(
	functionName: V1OwnerFunction,
	paramValues: Record<string, unknown>
): unknown[] {
	const functionDef = V1_FUNCTION_DEFINITIONS[functionName];
	if (!functionDef) {
		throw new Error(`Unknown V1 function: ${functionName}`);
	}
	if (!functionDef.params.length) {
		return [];
	}
	return functionDef.params.map((param) =>
		convertParamValue(paramValues[param.name], param.type, param.name)
	);
}
