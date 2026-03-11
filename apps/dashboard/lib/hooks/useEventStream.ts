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

const EVENTS_PER_PAGE = 50;
const MAX_RECONNECT_ATTEMPTS = 5;
const BASE_RECONNECT_DELAY_MS = 1000;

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
	const [loadingMore, setLoadingMore] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [totalEvents, setTotalEvents] = useState(0);
	const [hasMore, setHasMore] = useState(false);
	const [sseEnabled, setSseEnabled] = useState(true);
	const [connected, setConnected] = useState(false);
	const [reconnectTrigger, setReconnectTrigger] = useState(0);

	const sseRef = useRef<EventSource | null>(null);
	const reconnectAttemptsRef = useRef(0);
	const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const fetchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const currentPageRef = useRef(1);

	const apiBase = getApiBase();

	const buildQueryString = useCallback(
		(page: number) => {
			const q = new URLSearchParams({ limit: String(EVENTS_PER_PAGE), page: String(page) });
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
			return q.toString();
		},
		[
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
		],
	);

	/** Sayfa 1'den itibaren tazele — SSE, polling ve filtre değişikliklerinde kullanılır */
	const fetchEvents = useCallback(async () => {
		if (!apiBase) return;
		try {
			setLoading(true);
			currentPageRef.current = 1;
			const baseUrl = apiBase.replace(/\/$/, "");
			const response = await fetch(`${baseUrl}/api/events?${buildQueryString(1)}`);
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			const data = await response.json();
			setEvents(data.events || []);
			setTotalEvents(data.total || 0);
			setHasMore(data.hasMore || false);
			setError(null);
		} catch (err) {
			setError(err instanceof Error ? err.message : "Failed to fetch events");
		} finally {
			setLoading(false);
		}
	}, [apiBase, buildQueryString]);

	/** Sonraki sayfayı mevcut listeye ekle */
	const loadMore = useCallback(async () => {
		if (!hasMore || loadingMore || !apiBase) return;
		const nextPage = currentPageRef.current + 1;
		try {
			setLoadingMore(true);
			const baseUrl = apiBase.replace(/\/$/, "");
			const response = await fetch(`${baseUrl}/api/events?${buildQueryString(nextPage)}`);
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			const data = await response.json();
			currentPageRef.current = nextPage;
			setEvents((prev) => {
				const existingIds = new Set(prev.map((e) => e.id));
				const newEvents = (data.events || []).filter(
					(e: ParsedEvent) => !existingIds.has(e.id),
				);
				return [...prev, ...newEvents];
			});
			setTotalEvents(data.total || 0);
			setHasMore(data.hasMore || false);
		} catch {
			// loadMore hataları sessizce yoksay; ana error state'i bozma
		} finally {
			setLoadingMore(false);
		}
	}, [hasMore, loadingMore, apiBase, buildQueryString]);

	/**
	 * SSE event'in aktif filtrelere uyup uymadığını kontrol eder.
	 * Anlık önizleme için kullanılır; address ve zaman filtrelerini kontrol eder.
	 */
	const matchesFilter = useCallback(
		(event: ParsedEvent) => {
			if (filterType !== "all" && event.type !== filterType) return false;
			if (filterAddress.trim()) {
				if (event.contractAddress.toLowerCase() !== filterAddress.trim().toLowerCase())
					return false;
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
				if (
					argTokenId === undefined ||
					(String(argTokenId) !== tid && Number(argTokenId) !== Number(tid))
				)
					return false;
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

	/** 300ms debounce ile fetchEvents — batch SSE event'lerini tek bir API isteğine toplar */
	const debouncedFetch = useCallback(() => {
		if (fetchDebounceRef.current) clearTimeout(fetchDebounceRef.current);
		fetchDebounceRef.current = setTimeout(() => {
			fetchEvents();
			fetchDebounceRef.current = null;
		}, 300);
	}, [fetchEvents]);

	// SSE bağlantısı
	useEffect(() => {
		if (!sseEnabled || !apiBase) return;

		const url = `${apiBase.replace(/\/$/, "")}/api/events/stream`;
		const eventSource = new EventSource(url);
		sseRef.current = eventSource;

		eventSource.onopen = () => {
			reconnectAttemptsRef.current = 0;
			setConnected(true);
			fetchEvents();
		};

		eventSource.onmessage = (e) => {
			try {
				const data = JSON.parse(e.data);
				if (data.type === "newEvent" && data.event) {
					const event = data.event as ParsedEvent;

					// SSE artık metadata taşıyor (groupPrimaryId, groupOrder, parentEventId).
					// Filtreye uyan event anında state'e eklenir; EventGroups per-tx hybrid ile
					// metadata varsa hızlı yoldan, yoksa sadece o tx için algoritmadan geçirir.
					if (matchesFilter(event)) {
						setEvents((prev) => {
							if (prev.some((p) => p.id === event.id)) return prev;
							return [event, ...prev];
						});
						onNewEvent?.();
					} else {
						// Filtreye uymayan event sibling bağlamını etkileyebilir (includeSiblings);
						// arka planda tam listeyi yenile.
						onNewEvent?.();
					}

					// DB'den tam metadata ile senkronize etmek için debounce refresh
					debouncedFetch();
				}
			} catch {
				// ping ve parse hataları yoksay
			}
		};

		eventSource.onerror = () => {
			setConnected(false);
			eventSource.close();
			sseRef.current = null;
			reconnectAttemptsRef.current += 1;

			if (reconnectAttemptsRef.current > MAX_RECONNECT_ATTEMPTS) {
				console.warn(
					`[SSE] ${MAX_RECONNECT_ATTEMPTS} başarısız denemeden sonra polling moduna geçiliyor`,
				);
				setSseEnabled(false);
				return;
			}

			const delay = BASE_RECONNECT_DELAY_MS * Math.pow(2, reconnectAttemptsRef.current - 1);
			console.info(
				`[SSE] Bağlantı kesildi. ${delay}ms sonra yeniden deneniyor... (${reconnectAttemptsRef.current}/${MAX_RECONNECT_ATTEMPTS})`,
			);
			reconnectTimerRef.current = setTimeout(() => {
				setReconnectTrigger((n) => n + 1);
			}, delay);
		};

		return () => {
			if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
			if (fetchDebounceRef.current) clearTimeout(fetchDebounceRef.current);
			eventSource.close();
			sseRef.current = null;
			setConnected(false);
		};
	}, [sseEnabled, apiBase, reconnectTrigger, fetchEvents, matchesFilter, onNewEvent, debouncedFetch]);

	// Polling fallback (SSE kalıcı olarak kapandıysa)
	useEffect(() => {
		if (sseEnabled) return;

		fetchEvents();
		const interval = setInterval(fetchEvents, pollingIntervalMs);
		return () => clearInterval(interval);
	}, [sseEnabled, fetchEvents, pollingIntervalMs]);

	return {
		events,
		loading,
		loadingMore,
		error,
		connected,
		useSSE: sseEnabled,
		fetchEvents,
		loadMore,
		totalEvents,
		hasMore,
	};
}
