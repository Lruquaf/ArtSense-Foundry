"use client";

import { useQuery } from "@tanstack/react-query";
import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import {
	getArtSenseFactoryAddress,
	type HexAddress,
} from "@fragmented-art/contracts";
import { getAlchemyApiKey } from "@/lib/web3";

export interface ArtSenseContractItem {
	artsense: HexAddress;
	name: string;
	symbol: string;
	deployedAt: number;
}

const STORAGE_KEY = "selectedContractAddress";

const FACTORY_ABI = [
	{
		type: "function",
		name: "getAllArtSense",
		stateMutability: "view",
		inputs: [],
		outputs: [
			{
				type: "tuple[]",
				components: [
					{ name: "artsense", type: "address" },
					{ name: "name", type: "string" },
					{ name: "symbol", type: "string" },
					{ name: "deployedAt", type: "uint64" },
				],
			},
		],
	},
] as const;

function getFactoryAddress(): HexAddress | null {
	const envAddr = process.env.NEXT_PUBLIC_ART_SENSE_FACTORY_ADDRESS as
		| HexAddress
		| undefined;
	if (envAddr) return envAddr;
	return getArtSenseFactoryAddress("sepolia");
}

function getRpcUrl(): string {
	const key = getAlchemyApiKey();
	return `https://eth-sepolia.g.alchemy.com/v2/${key}`;
}

async function fetchArtSenseList(): Promise<ArtSenseContractItem[]> {
	const factoryAddress = getFactoryAddress();
	if (!factoryAddress) {
		throw new Error("ArtSenseFactory address not configured");
	}
	const client = createPublicClient({
		chain: sepolia,
		transport: http(getRpcUrl()),
	});
	const raw = await client.readContract({
		address: factoryAddress,
		abi: FACTORY_ABI,
		functionName: "getAllArtSense",
	});
	if (!Array.isArray(raw)) return [];
	const list: ArtSenseContractItem[] = raw.map((row) => ({
		artsense: row.artsense as HexAddress,
		name: row.name,
		symbol: row.symbol,
		deployedAt: Number(row.deployedAt),
	}));
	// Son deploy en sonda (index); deployedAt'a göre de sıralayabiliriz — son = en yeni
	list.sort((a, b) => a.deployedAt - b.deployedAt);
	return list;
}

/**
 * Factory'den tüm ArtSense kontrat listesini döner.
 * Varsayılan seçim için "son" (en yeni) kullanılır.
 */
export function useArtSenseContractList() {
	const query = useQuery({
		queryKey: ["artsense-contract-list"],
		queryFn: fetchArtSenseList,
		staleTime: 60_000,
	});
	const list = query.data ?? [];
	const lastContract = list.length > 0 ? list[list.length - 1] : null;
	return {
		list,
		lastContract,
		isLoading: query.isLoading,
		error: query.error,
		refetch: query.refetch,
	};
}

export { STORAGE_KEY as SELECTED_CONTRACT_STORAGE_KEY };
