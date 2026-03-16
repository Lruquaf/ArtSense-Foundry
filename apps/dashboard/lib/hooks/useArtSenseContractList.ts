"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { getArtSenseFactoryAddress, type HexAddress } from "@fragmented-art/contracts";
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
	const envAddr = process.env.NEXT_PUBLIC_ART_SENSE_FACTORY_ADDRESS as HexAddress | undefined;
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
	// En yeni kontrat en başta (dropdown’da zamansal sıra: en son deploy üstte)
	list.sort((a, b) => b.deployedAt - a.deployedAt);
	return list;
}

function getApiBase(): string {
	if (typeof window === "undefined") return "";
	return process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";
}

/** Worker API'den known contracts listesini alır (DB – webhook/sync ile güncellenir). */
async function fetchKnownContractsFromApi(): Promise<ArtSenseContractItem[] | null> {
	const apiBase = getApiBase();
	if (!apiBase) return null;
	try {
		const res = await fetch(`${apiBase.replace(/\/$/, "")}/api/known-contracts`);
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
 * Bilinen ArtSense kontrat listesini döner.
 * Önce Worker API'den (known contracts – DB) alır; yeni deploy'larda webhook/sync ile otomatik güncellenir.
 * API ulaşılamazsa veya boşsa Factory kontratından getAllArtSense ile yedek alır.
 */
/** Events veya Factory sekmesinde miyiz? Bu sekmelerde events/stream açılır; Actions'ta açılmaz (pending azaltmak için). */
function useIsEventsOrFactoryPage(): boolean {
	const pathname = usePathname();
	if (!pathname) return false;
	return pathname === "/events" || pathname.startsWith("/events/") || pathname === "/factory" || pathname.startsWith("/factory/");
}

export function useArtSenseContractList() {
	const queryClient = useQueryClient();
	const isEventsOrFactoryPage = useIsEventsOrFactoryPage();
	const query = useQuery({
		queryKey: ["artsense-contract-list"],
		queryFn: async (): Promise<ArtSenseContractItem[]> => {
			const fromApi = await fetchKnownContractsFromApi();
			if (fromApi != null && fromApi.length > 0) return fromApi;
			return fetchArtSenseList();
		},
		staleTime: 60_000,
	});
	const list = query.data ?? [];
	// Sıralama zaten en yeni en başta (b.deployedAt - a.deployedAt)
	const lastContract = list.length > 0 ? list[0] : null;

	const eventSseRef = useRef<EventSource | null>(null);

	// ArtSenseCreated eventi veya artsense_created alert'i geldiğinde kontrat listesini yenile.
	// alerts/stream tek bağlantıyı AlertsSidebar (useAlertStream) kullanıyor; artsense_created
	// orada gelince global event fırlatılıyor, burada dinliyoruz (bağlantı tekrarı önlenir).
	useEffect(() => {
		if (typeof window === "undefined") return;
		const handler = () => {
			queryClient.invalidateQueries({ queryKey: ["artsense-contract-list"] });
		};
		window.addEventListener("artsense_contract_created", handler);
		return () => window.removeEventListener("artsense_contract_created", handler);
	}, [queryClient]);

	// Factory ArtSenseCreated eventleri için SSE – sadece Events ve Factory sekmelerinde (Actions'ta pending önlemek için kapalı)
	useEffect(() => {
		if (!isEventsOrFactoryPage) return;
		const apiBase = getApiBase();
		if (!apiBase || typeof window === "undefined") return;

		const url = `${apiBase.replace(/\/$/, "")}/api/events/stream`;
		const eventSource = new EventSource(url);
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
