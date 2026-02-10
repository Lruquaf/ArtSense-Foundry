"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchAlerts, type AlertItem } from "@/lib/api";

function getApiBase(): string {
	if (typeof window === "undefined") return "";
	return process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";
}

export interface UseAlertStreamParams {
	severity?: string;
	type?: string;
	from?: string;
	to?: string;
	limit?: number;
}

/**
 * SSE ile real-time alert stream – polling yok, anlık güncelleme
 */
export function useAlertStream(params: UseAlertStreamParams = {}) {
	const { severity, type, from, to, limit = 100 } = params;
	const [items, setItems] = useState<AlertItem[]>([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [connected, setConnected] = useState(false);
	const sseRef = useRef<EventSource | null>(null);
	const apiBase = getApiBase();

	const fetchAlertsData = useCallback(async () => {
		if (!apiBase) return;
		try {
			setLoading(true);
			const data = await fetchAlerts({
				severity: severity && severity !== "all" ? severity : undefined,
				type: type && type !== "all" ? type : undefined,
				from,
				to,
				limit,
				offset: 0,
			});
			setItems(data.items);
			setError(null);
		} catch (err) {
			setError(err instanceof Error ? err.message : "Alert'ler yüklenemedi");
		} finally {
			setLoading(false);
		}
	}, [apiBase, severity, type, from, to, limit]);

	const matchesFilter = useCallback(
		(alert: AlertItem) => {
			if (severity && severity !== "all" && alert.severity !== severity) return false;
			if (type && type !== "all" && alert.type !== type) return false;
			return true;
		},
		[severity, type],
	);

	// SSE bağlantısı
	useEffect(() => {
		if (!apiBase || typeof window === "undefined") return;

		const url = `${apiBase.replace(/\/$/, "")}/api/alerts/stream`;
		const eventSource = new EventSource(url);
		sseRef.current = eventSource;

		eventSource.onopen = () => {
			setConnected(true);
			fetchAlertsData();
		};

		eventSource.onmessage = (e) => {
			try {
				const data = JSON.parse(e.data);
				if (data.type === "newAlert" && data.alert) {
					const alert = data.alert as AlertItem;
					if (matchesFilter(alert)) {
						setItems((prev) => {
							if (prev.some((p) => p.id === alert.id)) return prev;
							return [alert, ...prev];
						});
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
		};

		return () => {
			eventSource.close();
			sseRef.current = null;
			setConnected(false);
		};
	}, [apiBase, matchesFilter, fetchAlertsData]);

	return {
		items,
		total: items.length,
		loading,
		error,
		connected,
		refetch: fetchAlertsData,
	};
}
