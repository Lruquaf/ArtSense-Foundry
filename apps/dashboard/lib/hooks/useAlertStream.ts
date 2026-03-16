"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchAlerts, markAlertRead, markAllAlertsRead, type AlertItem } from "@/lib/api";

/** Reconnect backoff: 1s → 2s → 4s → 8s → 16s → 30s (sabit üst sınır) */
const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 30_000;

function getBackoffMs(attempt: number): number {
	return Math.min(RECONNECT_BASE_MS * Math.pow(2, attempt), RECONNECT_MAX_MS);
}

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
	contractAddress?: string;
}

/**
 * SSE ile real-time alert stream – polling yok, anlık güncelleme.
 * Bağlantı koptuğunda exponential backoff ile otomatik yeniden bağlanır.
 */
export function useAlertStream(params: UseAlertStreamParams = {}) {
	const { severity, type, from, to, limit = 100, contractAddress } = params;
	const [items, setItems] = useState<AlertItem[]>([]);
	/** API'den gelen gerçek toplam kayıt sayısı (tüm filtreler uygulanmış) */
	const [total, setTotal] = useState(0);
	const [loading, setLoading] = useState(true);
	const [loadingMore, setLoadingMore] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [connected, setConnected] = useState(false);
	const sseRef = useRef<EventSource | null>(null);
	/** Kaçıncı yeniden bağlanma denemesinde olduğumuzu tutar */
	const reconnectAttemptRef = useRef(0);
	/** Bekleyen reconnect timer'ı (cleanup için) */
	const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	/** reconnectKey değişince useEffect yeniden çalışarak yeni EventSource açar */
	const [reconnectKey, setReconnectKey] = useState(0);
	/** onopen'ta çift fetch önlemek için son fetch zamanı */
	const lastFetchAtRef = useRef<number>(0);
	const apiBase = getApiBase();

	const fetchAlertsData = useCallback(async () => {
		if (!apiBase) return;
		lastFetchAtRef.current = Date.now();
		try {
			setLoading(true);
			const data = await fetchAlerts({
				severity: severity && severity !== "all" ? severity : undefined,
				type: type && type !== "all" ? type : undefined,
				from,
				to,
				limit,
				offset: 0,
				contractAddress: contractAddress || undefined,
			});
			setItems(data.items);
			setTotal(data.total);
			setError(null);
		} catch (err) {
			setError(err instanceof Error ? err.message : "Alert'ler yüklenemedi");
		} finally {
			setLoading(false);
		}
	}, [apiBase, severity, type, from, to, limit, contractAddress]);

	const matchesFilter = useCallback(
		(alert: AlertItem) => {
			if (severity && severity !== "all" && alert.severity !== severity) return false;
			if (type && type !== "all" && alert.type !== type) return false;
			if (contractAddress) {
				const meta = alert.metadata as Record<string, unknown> | null;
				const addr = meta?.contractAddress as string | undefined;
				if (addr?.toLowerCase() !== contractAddress.toLowerCase()) return false;
			}
			return true;
		},
		[severity, type, contractAddress],
	);

	// SSE bağlantısı – reconnectKey değişince yeniden çalışır
	useEffect(() => {
		if (!apiBase || typeof window === "undefined") return;

		const url = `${apiBase.replace(/\/$/, "")}/api/alerts/stream`;
		const eventSource = new EventSource(url);
		sseRef.current = eventSource;

		eventSource.onopen = () => {
			reconnectAttemptRef.current = 0;
			setConnected(true);
			// İlk mount'taki useEffect zaten fetch yapıyor; birkaç saniye içinde tekrar istek atma
			const now = Date.now();
			if (now - lastFetchAtRef.current > 2000) {
				lastFetchAtRef.current = now;
				fetchAlertsData();
			}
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
					// Kontrat listesi kullanan hook'ların tek SSE ile güncellenmesi için (bağlantı tekrarı önlenir)
					if (alert.code === "artsense_created" && typeof window !== "undefined") {
						window.dispatchEvent(new CustomEvent("artsense_contract_created"));
					}
				}
			} catch {
				// Ping ve parse edilemeyen mesajları yoksay
			}
		};

		eventSource.onerror = () => {
			setConnected(false);
			eventSource.close();
			sseRef.current = null;

			const backoffMs = getBackoffMs(reconnectAttemptRef.current);
			reconnectAttemptRef.current++;

			reconnectTimerRef.current = setTimeout(() => {
				setReconnectKey((k) => k + 1);
			}, backoffMs);
		};

		return () => {
			eventSource.close();
			sseRef.current = null;
			setConnected(false);
			if (reconnectTimerRef.current) {
				clearTimeout(reconnectTimerRef.current);
				reconnectTimerRef.current = null;
			}
		};
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [apiBase, matchesFilter, fetchAlertsData, reconnectKey]);

	// İlk yükleme ve filtreler değiştiğinde, SSE'den bağımsız olarak listeyi hemen getir
	useEffect(() => {
		fetchAlertsData();
	}, [fetchAlertsData]);

	// SSE bağlantısı yokken düşük frekanslı polling ile fallback yap
	useEffect(() => {
		if (!apiBase || typeof window === "undefined") return;

		// SSE sağlıklıysa ekstra trafik oluşturma
		if (connected) return;

		const POLL_INTERVAL_MS = 5000;
		const id = setInterval(() => {
			// Sekme görünürken poll etmek daha anlamlı
			if (document.visibilityState === "visible") {
				fetchAlertsData();
			}
		}, POLL_INTERVAL_MS);

		return () => clearInterval(id);
	}, [apiBase, connected, fetchAlertsData]);

	/** Sonraki sayfayı yükler ve mevcut listeye ekler. */
	const loadMore = useCallback(async () => {
		if (!apiBase || loadingMore || items.length >= total) return;
		const offset = items.length;
		try {
			setLoadingMore(true);
			const data = await fetchAlerts({
				severity: severity && severity !== "all" ? severity : undefined,
				type: type && type !== "all" ? type : undefined,
				from,
				to,
				limit,
				offset,
				contractAddress: contractAddress || undefined,
			});
			setItems((prev) => {
				const existingIds = new Set(prev.map((a) => a.id));
				const newItems = data.items.filter((a) => !existingIds.has(a.id));
				return [...prev, ...newItems];
			});
			setTotal(data.total);
		} catch (err) {
			console.error("[useAlertStream] loadMore failed:", err);
		} finally {
			setLoadingMore(false);
		}
	}, [apiBase, loadingMore, items.length, total, severity, type, from, to, limit, contractAddress]);

	/** Alert'i okundu olarak işaretler. Önce UI'ı günceller, sonra API'yi çağırır. */
	const markAsRead = useCallback(async (id: string) => {
		const readAt = new Date().toISOString();
		setItems((prev) =>
			prev.map((a) => (a.id === id ? { ...a, readAt } : a)),
		);
		try {
			await markAlertRead(id);
		} catch (err) {
			console.error("[useAlertStream] markAsRead failed:", err);
			setItems((prev) =>
				prev.map((a) => (a.id === id ? { ...a, readAt: null } : a)),
			);
		}
	}, []);

	/** Tüm okunmamış alert'leri okundu olarak işaretler. */
	const markAllAsRead = useCallback(async () => {
		const readAt = new Date().toISOString();
		setItems((prev) =>
			prev.map((a) => (a.readAt ? a : { ...a, readAt })),
		);
		try {
			await markAllAlertsRead();
		} catch (err) {
			console.error("[useAlertStream] markAllAsRead failed:", err);
			fetchAlertsData();
		}
	}, [fetchAlertsData]);

	return {
		items,
		total,
		loading,
		loadingMore,
		hasMore: items.length < total,
		error,
		connected,
		refetch: fetchAlertsData,
		loadMore,
		markAsRead,
		markAllAsRead,
	};
}
