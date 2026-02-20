import { createPublicClient, http, type Abi, type PublicClient } from "viem";
import { sepolia } from "viem/chains";
import { ArtSenseV3ABI } from "@fragmented-art/contracts";
import type { HexAddress } from "@fragmented-art/contracts";

/**
 * Viem publicClient oluşturur (multicall için)
 */
export function createViemPublicClient(rpcUrl: string): PublicClient {
	return createPublicClient({
		chain: sepolia,
		transport: http(rpcUrl),
		batch: {
			multicall: true, // Otomatik multicall batching
		},
	});
}

/**
 * Contract state okuma çağrıları için tip tanımı
 */
export interface ContractReadCall {
	method: string;
	params?: readonly unknown[];
}

/**
 * ArtSenseV3 contract'ının tüm state'lerini multicall ile okur
 * Tek bir RPC çağrısı ile tüm state'leri döndürür
 */
export async function batchReadContractStates(
	publicClient: PublicClient,
	contractAddress: HexAddress,
	calls: ContractReadCall[]
): Promise<unknown[]> {
	const contracts = calls.map((call) => ({
		address: contractAddress,
		abi: ArtSenseV3ABI,
		functionName: call.method,
		args: call.params || [],
	}));

	const results = await publicClient.multicall({
		contracts,
		allowFailure: false, // Tüm çağrılar başarılı olmalı
	});

	return results;
}

/**
 * ERC20 contract state'lerini multicall ile okur
 */
export async function batchReadErc20States(
	publicClient: PublicClient,
	tokenAddress: HexAddress,
	contractAddress: HexAddress,
	erc20Abi: readonly unknown[]
): Promise<{
	symbol: string;
	decimals: number;
	balance: bigint;
}> {
	const contracts = [
		{
			address: tokenAddress,
			abi: erc20Abi as Abi,
			functionName: "symbol",
			args: [] as const,
		},
		{
			address: tokenAddress,
			abi: erc20Abi as Abi,
			functionName: "decimals",
			args: [] as const,
		},
		{
			address: tokenAddress,
			abi: erc20Abi as Abi,
			functionName: "balanceOf",
			args: [contractAddress] as const,
		},
	];

	const [symbol, decimals, balance] = await publicClient.multicall({
		contracts,
		allowFailure: false,
	});

	return {
		symbol: symbol as string,
		decimals: decimals as number,
		balance: balance as bigint,
	};
}
