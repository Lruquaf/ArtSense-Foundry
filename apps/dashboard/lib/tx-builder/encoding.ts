import { encodeFunctionData } from "viem";
import { prepareTransaction, getContract, prepareContractCall } from "thirdweb";
import { ArtSenseV3ABI } from "@fragmented-art/contracts";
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
			abi: ArtSenseV3ABI,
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

/**
 * Build an array of PreparedTransaction for batch execution (EIP-7702 / smart wallet).
 * Each element of paramRows is one call's params (e.g. one row in batch mode).
 */
export function buildBatchPreparedTransactions(
	client: Parameters<typeof prepareTransaction>[0]["client"],
	chain: Parameters<typeof prepareTransaction>[0]["chain"],
	contractAddress: `0x${string}`,
	functionName: OwnerFunction,
	paramRows: Record<string, any>[]
): ReturnType<typeof prepareTransaction>[] {
	const functionDef = FUNCTION_DEFINITIONS[functionName];
	if (!functionDef) {
		throw new Error(`Unknown function: ${functionName}`);
	}

	return paramRows.map((paramValues) => {
		const params = prepareTransactionParams(functionName, paramValues);
		const data = encodeTransaction(functionName, params);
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
 * Build EIP-5792 compatible calls (PreparedSendCall) for useSendAndConfirmCalls.
 * Uses getContract + prepareContractCall so wallet_sendCalls accepts them.
 */
export function buildBatchCallsForEIP5792(
	client: Parameters<typeof getContract>[0]["client"],
	chain: Parameters<typeof getContract>[0]["chain"],
	contractAddress: `0x${string}`,
	functionName: OwnerFunction,
	paramRows: Record<string, any>[]
): ReturnType<typeof prepareContractCall>[] {
	const functionDef = FUNCTION_DEFINITIONS[functionName];
	if (!functionDef) {
		throw new Error(`Unknown function: ${functionName}`);
	}

	const contract = getContract({
		client,
		chain,
		address: contractAddress,
		abi: ArtSenseV3ABI,
	});

	return paramRows.map((paramValues) => {
		const params = prepareTransactionParams(functionName, paramValues);
		return prepareContractCall({
			contract,
			method: functionName,
			params,
		});
	});
}

/**
 * Build an array of PreparedTransaction for multi-contract batch execution.
 * Same calldata (function + params) is sent to each contract address.
 * Used for role batch mode (grantRole, revokeRole, renounceRole across all known contracts).
 */
export function buildMultiContractBatchTransactions(
	client: Parameters<typeof prepareTransaction>[0]["client"],
	chain: Parameters<typeof prepareTransaction>[0]["chain"],
	contractAddresses: readonly `0x${string}`[],
	functionName: OwnerFunction,
	paramValues: Record<string, any>
): ReturnType<typeof prepareTransaction>[] {
	const functionDef = FUNCTION_DEFINITIONS[functionName];
	if (!functionDef) {
		throw new Error(`Unknown function: ${functionName}`);
	}

	const params = prepareTransactionParams(functionName, paramValues);
	const data = encodeTransaction(functionName, params);

	return contractAddresses.map((to) =>
		prepareTransaction({
			client,
			chain,
			to,
			data: data as `0x${string}`,
			value: 0n,
		})
	);
}

/**
 * Build EIP-5792 compatible calls for multi-contract batch.
 * Same function call to each contract address.
 */
export function buildMultiContractBatchCallsForEIP5792(
	client: Parameters<typeof getContract>[0]["client"],
	chain: Parameters<typeof getContract>[0]["chain"],
	contractAddresses: readonly `0x${string}`[],
	functionName: OwnerFunction,
	paramValues: Record<string, any>
): ReturnType<typeof prepareContractCall>[] {
	const functionDef = FUNCTION_DEFINITIONS[functionName];
	if (!functionDef) {
		throw new Error(`Unknown function: ${functionName}`);
	}

	const params = prepareTransactionParams(functionName, paramValues);

	return contractAddresses.map((address) => {
		const contract = getContract({
			client,
			chain,
			address,
			abi: ArtSenseV3ABI,
		});
		return prepareContractCall({
			contract,
			method: functionName,
			params,
		});
	});
}
