import { encodeFunctionData, type Abi, type AbiFunction } from "viem";
import { getContract, prepareTransaction } from "thirdweb";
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
 * Build EIP-5792 compatible calls (PreparedTransaction) for useSendAndConfirmCalls.
 * Uses raw calldata encoding via encodeV1Transaction so the V1 ABI is respected.
 * V1 is a single fixed-address contract — no contract selection needed.
 */
export function buildV1BatchCallsForEIP5792(
	client: Parameters<typeof getContract>[0]["client"],
	chain: Parameters<typeof getContract>[0]["chain"],
	contractAddress: `0x${string}`,
	functionName: V1OwnerFunction,
	paramRows: Record<string, unknown>[]
): ReturnType<typeof prepareTransaction>[] {
	const abi = getV1Abi();
	// Verify the function exists in the V1 ABI before encoding
	const abiFn = abi.find(
		(item): item is AbiFunction =>
			(item as AbiFunction).type === "function" && (item as AbiFunction).name === functionName,
	);
	if (!abiFn) throw new Error(`Function ${functionName} not found in ArtSenseV1 ABI`);

	return paramRows.map((paramValues) => {
		const params = prepareV1TransactionParams(functionName, paramValues);
		const data = encodeV1Transaction(functionName, params);
		return prepareTransaction({
			client,
			chain,
			to: contractAddress,
			data: data as `0x${string}`,
			value: 0n,
		});
	});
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
