"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createPublicClient, http } from "viem";
import { mainnet, sepolia } from "viem/chains";
import {
	getArtSenseFactoryAddress,
	getArtSenseV1Address,
	type HexAddress,
} from "@fragmented-art/contracts";
import { getDeploymentNetwork, getV1Network } from "@/lib/config/v1-network";
import { getRpcUrl } from "@/lib/config/network";

export interface ArtSenseContractItem {
	artsense: HexAddress;
	name: string;
	symbol: string;
	deployedAt: number;
	/** "v1" for the fixed ArtSenseV1 contract; "v3" (default) for factory-deployed contracts */
	contractType?: "v3" | "v1";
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
	const envAddr = process.env.NEXT_PUBLIC_ART_SENSE_FACTORY_ADDRESS as HexAddress | undefined;
	if (envAddr) return envAddr;
	return getArtSenseFactoryAddress(getDeploymentNetwork());
}

/**
 * Factory'den getAllArtSense (V3 listesi). Mainnet/Sepolia, SAFE_CONFIG ile hizalı.
 * Adres yoksa veya RPC/okuma hata verirse boş dizi — hata fırlatma (V1 navbar inject edilebilsin).
 */
async function fetchArtSenseList(): Promise<ArtSenseContractItem[]> {
	const net = getDeploymentNetwork();
	const chainId = net === "mainnet" ? 1 : 11155111;
	const chain = net === "mainnet" ? mainnet : sepolia;

	const factoryAddress = getFactoryAddress();
	if (!factoryAddress) {
		return [];
	}
	const client = createPublicClient({
		chain,
		transport: http(getRpcUrl(chainId)),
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
	list.sort((a, b) => b.deployedAt - a.deployedAt);
	return list;
}

/**
 * Fetches known contracts list from Worker API (DB – updated via webhook/sync).
 * BUL-002/BUL-010: BFF proxy üzerinden (/api/worker/known-contracts).
 */
async function fetchKnownContractsFromApi(): Promise<ArtSenseContractItem[] | null> {
	if (typeof window === "undefined") return null;
	try {
		// BFF proxy: cookie'deki JWT otomatik iletilir
		const res = await fetch("/api/worker/known-contracts");
		if (!res.ok) return null;
		const data = await res.json();
		const contracts = data?.contracts ?? [];
		if (!Array.isArray(contracts)) return null;
		const list: ArtSenseContractItem[] = contracts.map(
			(c: {
				artsense: string;
				name?: string;
				symbol?: string;
				deployedAt?: number;
			}) => ({
				artsense: c.artsense as HexAddress,
				name: c.name ?? "",
				symbol: c.symbol ?? "",
				deployedAt: c.deployedAt ?? 0,
			}),
		);
		list.sort((a, b) => b.deployedAt - a.deployedAt);
		return list;
	} catch {
		return null;
	}
}

/**
 * Returns the list of known ArtSense contracts.
 * First fetches from Worker API (known contracts – DB); auto-updated via webhook/sync on new deploys.
 * If API is unreachable or empty, falls back to getAllArtSense from the Factory contract.
 */
/** Are we on Events or Factory tab? These tabs open events/stream; not opened on Actions (to reduce pending). */
function useIsEventsOrFactoryPage(): boolean {
	const pathname = usePathname();
	if (!pathname) return false;
	return pathname === "/events" || pathname.startsWith("/events/") || pathname === "/factory" || pathname.startsWith("/factory/");
}

/** Inject fixed ArtSenseV1 entry at the end of the list (if configured in deployment JSON). */
function appendV1Entry(list: ArtSenseContractItem[]): ArtSenseContractItem[] {
	const v1Address = getArtSenseV1Address(getV1Network());
	if (!v1Address) return list;
	// Don't duplicate if already present (e.g. also in known-contracts)
	if (list.some((c) => c.artsense.toLowerCase() === v1Address.toLowerCase())) return list;
	return [
		...list,
		{
			artsense: v1Address,
			name: "ArtSenseV1",
			symbol: "ASV1",
			deployedAt: 0,
			contractType: "v1" as const,
		},
	];
}

export function useArtSenseContractList() {
	const queryClient = useQueryClient();
	const isEventsOrFactoryPage = useIsEventsOrFactoryPage();
	const query = useQuery({
		queryKey: ["artsense-contract-list"],
		queryFn: async (): Promise<ArtSenseContractItem[]> => {
			const fromApi = await fetchKnownContractsFromApi();
			let base: ArtSenseContractItem[] = [];
			if (fromApi != null && fromApi.length > 0) {
				base = fromApi;
			} else {
				try {
					base = await fetchArtSenseList();
				} catch (e) {
					// known-contracts boş + factory RPC/revert: V1 yine de gösterilsin
					console.warn(
						"[useArtSenseContractList] Factory getAllArtSense fallback failed:",
						e,
					);
					base = [];
				}
			}
			return appendV1Entry(base);
		},
		staleTime: 60_000,
	});
	const list = query.data ?? [];
	// Sorting already puts newest first (b.deployedAt - a.deployedAt)
	const lastContract = list.length > 0 ? list[0] : null;

	const eventSseRef = useRef<EventSource | null>(null);

	// Refresh contract list when ArtSenseCreated event or artsense_created alert is received.
	// alerts/stream uses single connection via AlertsSidebar (useAlertStream); when artsense_created arrives there, global event is fired, we listen here (avoids duplicate connection).
	useEffect(() => {
		if (typeof window === "undefined") return;
		const handler = () => {
			queryClient.invalidateQueries({ queryKey: ["artsense-contract-list"] });
		};
		window.addEventListener("artsense_contract_created", handler);
		return () => window.removeEventListener("artsense_contract_created", handler);
	}, [queryClient]);

	// SSE for Factory ArtSenseCreated events – only on Events and Factory tabs (closed on Actions to avoid pending)
	// BUL-002/BUL-010: BFF proxy üzerinden same-origin EventSource → /api/worker/events/stream
	useEffect(() => {
		if (!isEventsOrFactoryPage || typeof window === "undefined") return;

		const eventSource = new EventSource("/api/worker/events/stream");
		eventSseRef.current = eventSource;

		eventSource.onmessage = (e) => {
			try {
				const data = JSON.parse(e.data);
				if (data.type === "newEvent" && data.event) {
					const evType = data.event.type || data.event.eventType;
					if (evType === "ArtSenseCreated") {
						queryClient.invalidateQueries({
							queryKey: ["artsense-contract-list"],
						});
					}
				}
			} catch {
				// ignore
			}
		};

		return () => {
			eventSource.close();
			eventSseRef.current = null;
		};
	}, [queryClient, isEventsOrFactoryPage]);

	return {
		list,
		lastContract,
		isLoading: query.isLoading,
		error: query.error,
		refetch: query.refetch,
	};
}

export { STORAGE_KEY as SELECTED_CONTRACT_STORAGE_KEY };
