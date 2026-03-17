import { useEffect, useState } from "react";
import { isAddress } from "viem";
import { ERC20_MIN_ABI } from "@fragmented-art/contracts";
import type { HexAddress } from "@fragmented-art/contracts";
import { createViemPublicClient } from "@/lib/utils/multicall";
import { getDefaultNetwork } from "@/lib/config/network";

export interface Erc20Metadata {
	symbol?: string;
	decimals?: number;
	error?: string | null;
	isLoading: boolean;
}

export function useErc20Metadata(tokenAddress?: string | null): Erc20Metadata {
	const [metadata, setMetadata] = useState<Erc20Metadata>({
		symbol: undefined,
		decimals: undefined,
		error: null,
		isLoading: false,
	});

	useEffect(() => {
		if (!tokenAddress || !isAddress(tokenAddress)) {
			setMetadata({
				symbol: undefined,
				decimals: undefined,
				error: tokenAddress ? "Enter a valid EVM address" : null,
				isLoading: false,
			});
			return;
		}

		let cancelled = false;

		const load = async () => {
			setMetadata((prev) => ({ ...prev, isLoading: true, error: null }));
			try {
				const network = getDefaultNetwork();
				const client = createViemPublicClient(network.rpcUrl);

				const [symbol, decimals] = await client.multicall({
					allowFailure: false,
					contracts: [
						{
							address: tokenAddress as HexAddress,
							abi: ERC20_MIN_ABI as any,
							functionName: "symbol",
							args: [],
						},
						{
							address: tokenAddress as HexAddress,
							abi: ERC20_MIN_ABI as any,
							functionName: "decimals",
							args: [],
						},
					],
				});

				if (cancelled) return;

				setMetadata({
					symbol: symbol as string,
					decimals: decimals as number,
					error: null,
					isLoading: false,
				});
			} catch (err) {
				if (cancelled) return;
				const message =
					err instanceof Error ? err.message : "Failed to read token metadata";
				setMetadata({
					symbol: undefined,
					decimals: undefined,
					error: message,
					isLoading: false,
				});
			}
		};

		load();

		return () => {
			cancelled = true;
		};
	}, [tokenAddress]);

	return metadata;
}

