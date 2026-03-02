"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { type ParsedEvent } from "@/lib/events";

function getApiBase(): string {
	if (typeof window === "undefined") return "";
	return process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";
}

export interface UseEventStreamParams {
	filterType?: string;
	filterAddress?: string;
	filterFromBlock?: number;
	filterToBlock?: number;
	filterFromDate?: string;
	filterToDate?: string;
	filterTxHash?: string;
	filterTokenId?: string | number;
	filterUser?: string;
	/** type filtresi varken aynı tx'teki diğer eventleri de getir (Events sekmesi). false = sadece filtrelenen tip (Factory sekmesi). */
	includeSiblings?: boolean;
	pollingIntervalMs?: number;
	/** Called when a new event arrives via SSE (stats refetch için) */
	onNewEvent?: () => void;
}

/**
 * SSE ile real-time event stream; başarısız olursa polling'e fallback
 */
export function useEventStream(params: UseEventStreamParams = {}) {
	const {
		filterType = "all",
		filterAddress = "",
		filterFromBlock,
		filterToBlock,
		filterFromDate,
		filterToDate,
		filterTxHash = "",
		filterTokenId,
		filterUser = "",
		includeSiblings = true,
		pollingIntervalMs = 5000,
		onNewEvent,
	} = params;
	const [events, setEvents] = useState<ParsedEvent[]>([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [useSSE, setUseSSE] = useState(true);
	const [connected, setConnected] = useState(false);
	const sseRef = useRef<EventSource | null>(null);

	const apiBase = getApiBase();

	const fetchEvents = useCallback(async () => {
		if (!apiBase) return;
		try {
			setLoading(true);
			const baseUrl = apiBase.replace(/\/$/, "");
			const q = new URLSearchParams({ limit: "100" });
			if (filterType !== "all") q.set("type", filterType);
			if (filterAddress.trim()) q.set("address", filterAddress.trim());
			if (includeSiblings === false) q.set("includeSiblings", "false");
			if (filterFromBlock !== undefined) q.set("fromBlock", String(filterFromBlock));
			if (filterToBlock !== undefined) q.set("toBlock", String(filterToBlock));
			if (filterFromDate) q.set("fromDate", filterFromDate);
			if (filterToDate) q.set("toDate", filterToDate);
			if (filterTxHash.trim()) q.set("txHash", filterTxHash.trim());
			if (filterTokenId !== undefined && filterTokenId !== "")
				q.set("tokenId", String(filterTokenId));
			if (filterUser.trim()) q.set("user", filterUser.trim());
			const response = await fetch(`${baseUrl}/api/events?${q}`);
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			const data = await response.json();
			setEvents(data.events || []);
			setError(null);
		} catch (err) {
			setError(err instanceof Error ? err.message : "Failed to fetch events");
		} finally {
			setLoading(false);
		}
	}, [
		apiBase,
		filterType,
		filterAddress,
		includeSiblings,
		filterFromBlock,
		filterToBlock,
		filterFromDate,
		filterToDate,
		filterTxHash,
		filterTokenId,
		filterUser,
	]);

	const matchesFilter = useCallback(
		(event: ParsedEvent) => {
			if (filterType !== "all" && event.type !== filterType) return false;
			if (filterAddress.trim()) {
				const addr = filterAddress.trim().toLowerCase();
				if (event.contractAddress.toLowerCase() !== addr) return false;
			}
			if (filterFromBlock !== undefined && event.blockNumber < filterFromBlock) return false;
			if (filterToBlock !== undefined && event.blockNumber > filterToBlock) return false;
			if (filterFromDate) {
				const ts = Math.floor(new Date(filterFromDate).getTime() / 1000);
				if (event.blockTimestamp < ts) return false;
			}
			if (filterToDate) {
				const ts = Math.floor(new Date(filterToDate).getTime() / 1000);
				if (event.blockTimestamp > ts) return false;
			}
			if (filterTxHash.trim()) {
				if (event.transactionHash.toLowerCase() !== filterTxHash.trim().toLowerCase())
					return false;
			}
			if (filterTokenId !== undefined && filterTokenId !== "") {
				const tid = String(filterTokenId);
				const argTokenId = event.args?.tokenId;
				const match =
					argTokenId !== undefined &&
					(String(argTokenId) === tid || Number(argTokenId) === Number(tid));
				if (!match) return false;
			}
			if (filterUser.trim()) {
				const u = filterUser.trim().toLowerCase();
				const buyer = (event.args?.buyer as string)?.toLowerCase?.();
				const userArg = (event.args?.user as string)?.toLowerCase?.();
				const to = (event.args?.to as string)?.toLowerCase?.();
				const from = (event.args?.from as string)?.toLowerCase?.();
				const owner = (event.args?.owner as string)?.toLowerCase?.();
				if (buyer !== u && userArg !== u && to !== u && from !== u && owner !== u) return false;
			}
			return true;
		},
		[
			filterType,
			filterAddress,
			filterFromBlock,
			filterToBlock,
			filterFromDate,
			filterToDate,
			filterTxHash,
			filterTokenId,
			filterUser,
		],
	);

	// SSE
	useEffect(() => {
		if (!useSSE || !apiBase) return;

		const url = `${apiBase.replace(/\/$/, "")}/api/events/stream`;
		const eventSource = new EventSource(url);
		sseRef.current = eventSource;

		eventSource.onopen = () => {
			setConnected(true);
			fetchEvents();
		};

		eventSource.onmessage = (e) => {
			try {
				const data = JSON.parse(e.data);
				if (data.type === "connected") {
					// İlk bağlantı - fetchEvents zaten onopen'da çağrıldı
				} else if (data.type === "newEvent" && data.event) {
					const event = data.event as ParsedEvent;
					if (matchesFilter(event)) {
						setEvents((prev) => {
							// Duplicate check
							if (prev.some((p) => p.id === event.id)) return prev;
							return [event, ...prev];
						});
						onNewEvent?.();
					}
				}
			} catch {
				// Ignore parse errors (ping etc.)
			}
		};

		eventSource.onerror = () => {
			setConnected(false);
			eventSource.close();
			sseRef.current = null;
			setUseSSE(false);
		};

		return () => {
			eventSource.close();
			sseRef.current = null;
			setConnected(false);
		};
	}, [useSSE, apiBase, fetchEvents, matchesFilter, onNewEvent]);

	// Polling fallback (SSE kapalıysa)
	useEffect(() => {
		if (useSSE) return;

		fetchEvents();
		const interval = setInterval(fetchEvents, pollingIntervalMs);
		return () => clearInterval(interval);
	}, [useSSE, fetchEvents, pollingIntervalMs]);

	return {
		events,
		loading,
		error,
		connected,
		useSSE,
		fetchEvents,
	};
}
