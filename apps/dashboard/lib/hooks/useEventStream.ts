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
	pollingIntervalMs?: number;
	/** Called when a new event arrives via SSE (stats refetch için) */
	onNewEvent?: () => void;
}

/**
 * SSE ile real-time event stream; başarısız olursa polling'e fallback
 */
export function useEventStream(params: UseEventStreamParams = {}) {
	const { filterType = "all", filterAddress = "", pollingIntervalMs = 5000, onNewEvent } = params;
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
			const params = new URLSearchParams({ limit: "100" });
			if (filterType !== "all") params.set("type", filterType);
			if (filterAddress.trim()) params.set("address", filterAddress.trim());
			const url = `${apiBase.replace(/\/$/, "")}/api/events?${params}`;
			const response = await fetch(url);
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			const data = await response.json();
			setEvents(data.events || []);
			setError(null);
		} catch (err) {
			setError(err instanceof Error ? err.message : "Failed to fetch events");
		} finally {
			setLoading(false);
		}
	}, [apiBase, filterType, filterAddress]);

	const matchesFilter = useCallback(
		(event: ParsedEvent) => {
			if (filterType !== "all" && event.type !== filterType) return false;
			if (filterAddress.trim()) {
				const addr = filterAddress.trim().toLowerCase();
				if (event.contractAddress.toLowerCase() !== addr) return false;
			}
			return true;
		},
		[filterType, filterAddress],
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
