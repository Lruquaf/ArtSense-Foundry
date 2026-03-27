/**
 * Worker API client functions
 */

export interface SystemStatus {
	status: "ok" | "degraded" | "error";
	webhook: {
		lastErrorAt: string | null;
		lastError: string | null;
	};
	backfill: {
		lastErrorAt: string | null;
		lastError: string | null;
		lastRunAt: string | null;
		lastRunSummary: { processed: number; eventsAdded: number; trigger: string } | null;
		isRunning: boolean;
	};
	timestamp: string;
}

function normalizeSystemStatus(raw: any): SystemStatus {
	const nowIso = new Date().toISOString();
	const backfill = raw?.backfill ?? {};
	const webhook = raw?.webhook ?? {};

	return {
		status:
			raw?.status === "ok" || raw?.status === "degraded" || raw?.status === "error"
				? raw.status
				: "error",
		webhook: {
			lastErrorAt:
				typeof webhook.lastErrorAt === "string" || webhook.lastErrorAt === null
					? webhook.lastErrorAt
					: null,
			lastError:
				typeof webhook.lastError === "string" || webhook.lastError === null
					? webhook.lastError
					: null,
		},
		backfill: {
			lastErrorAt:
				typeof backfill.lastErrorAt === "string" || backfill.lastErrorAt === null
					? backfill.lastErrorAt
					: null,
			lastError:
				typeof backfill.lastError === "string" || backfill.lastError === null
					? backfill.lastError
					: null,
			lastRunAt:
				typeof backfill.lastRunAt === "string" || backfill.lastRunAt === null
					? backfill.lastRunAt
					: null,
			lastRunSummary:
				backfill.lastRunSummary &&
				typeof backfill.lastRunSummary.processed === "number" &&
				typeof backfill.lastRunSummary.eventsAdded === "number"
					? backfill.lastRunSummary
					: null,
			isRunning: typeof backfill.isRunning === "boolean" ? backfill.isRunning : false,
		},
		timestamp: typeof raw?.timestamp === "string" ? raw.timestamp : nowIso,
	};
}

export interface AlertItem {
	id: string;
	type: string;
	severity: string;
	code: string;
	message: string;
	metadata: unknown;
	readAt: string | null;
	createdAt: string;
}

export interface AlertsResponse {
	items: AlertItem[];
	total: number;
	limit: number;
	offset: number;
	timestamp: string;
}

/**
 * Get worker API base URL from environment variables
 */
export function getApiBaseUrl(): string {
	if (typeof window === "undefined") {
		return "";
	}
	return process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";
}

/**
 * AuditLog create payload
 */
export interface CreateAuditLogInput {
	contractAddress: string;
	contractName?: string | null;
	contractSymbol?: string | null;
	functionName: string;
	params?: Record<string, unknown>;
	description?: string;
	note?: string;
	mode: "eoa" | "safe";
	safeActionType?: "propose" | "sign" | "execute" | "reject" | "delete";
	safeTxHash?: string;
	fromAddress?: string;
	status: "pending" | "success" | "fail";
	transactionHash?: string;
}

export interface CreateAuditLogResponse {
	success: boolean;
	id: string;
	auditLog: unknown;
}

export async function createAuditLog(
	input: CreateAuditLogInput,
): Promise<CreateAuditLogResponse | null> {
	if (typeof window === "undefined") {
		console.warn("[audit-log] Running on server, skipping audit log create");
		return null;
	}

	const url = "/api/audit-log";
	const res = await fetch(url, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
		},
		body: JSON.stringify(input, (_, value) => (typeof value === "bigint" ? value.toString() : value)),
	});

	const data = (await res.json()) as CreateAuditLogResponse;
	if (!res.ok || !data.success) {
		console.warn("[audit-log] Failed to create audit log", data);
		return null;
	}

	return data;
}

export async function updateAuditLog(
	id: string,
	input: {
		transactionHash?: string;
		status?: "pending" | "success" | "fail";
		blockNumber?: bigint | string | null;
		blockTimestamp?: bigint | string | null;
		note?: string;
	},
): Promise<void> {
	if (typeof window === "undefined") {
		console.warn("[audit-log] Running on server, skipping audit log update");
		return;
	}

	const url = `/api/audit-log/${id}`;
	const res = await fetch(url, {
		method: "PATCH",
		headers: {
			"Content-Type": "application/json",
		},
		body: JSON.stringify(input, (_, value) => (typeof value === "bigint" ? value.toString() : value)),
	});

	if (!res.ok) {
		const data = await res.json().catch(() => null);
		console.warn("[audit-log] Failed to update audit log", data || res.statusText);
	}
}

/**
 * Fetch system health status from worker API
 */
export async function fetchSystemStatus(): Promise<SystemStatus> {
	if (typeof window === "undefined") {
		throw new Error("fetchSystemStatus can only be called from the browser");
	}

	try {
		// Prefer authenticated BFF detail endpoint for stable response shape.
		const response = await fetch("/api/worker/health/detail", {
			cache: "no-store",
		});

		if (!response.ok) {
			throw new Error(`Failed to fetch system status: ${response.status}`);
		}

		const data = await response.json();
		return normalizeSystemStatus(data);
	} catch (error) {
		// Network errors veya diğer hatalar için
		if (error instanceof TypeError && error.message.includes("fetch")) {
			throw new Error("Worker API is not available");
		}
		throw error;
	}
}

/**
 * EventStats API response
 */
export interface EventStatsResponse {
	total: number;
	byType: Record<string, number>;
	byDay: Array<{ date: string; [type: string]: string | number }>;
	timestamp: string;
}

/**
 * Fetch event stats from worker Stats API
 * BUL-002/BUL-010: BFF proxy üzerinden (/api/worker/*) → JWT cookie otomatik iletilir.
 */
export async function fetchEventStats(params?: {
	fromDate?: string;
	toDate?: string;
	type?: string;
	address?: string;
}): Promise<EventStatsResponse> {
	if (typeof window === "undefined") {
		throw new Error("fetchEventStats can only be called from the browser");
	}

	const search = new URLSearchParams();
	if (params?.fromDate) search.set("fromDate", params.fromDate);
	if (params?.toDate) search.set("toDate", params.toDate);
	if (params?.type) search.set("type", params.type);
	if (params?.address) search.set("address", params.address);

	const qs = search.toString();
	// BFF proxy: /api/worker/events/stats → Next.js middleware JWT doğrulama → worker
	const url = `/api/worker/events/stats${qs ? `?${qs}` : ""}`;
	const response = await fetch(url, { cache: "no-store" });

	if (!response.ok) {
		throw new Error(`Failed to fetch event stats: ${response.status}`);
	}

	return response.json();
}

/**
 * Fetch alerts from worker API
 * BUL-002/BUL-010: BFF proxy üzerinden (/api/worker/*) → JWT cookie otomatik iletilir.
 */
export async function fetchAlerts(params?: {
	severity?: string;
	type?: string;
	from?: string;
	to?: string;
	limit?: number;
	offset?: number;
	contractAddress?: string;
}): Promise<AlertsResponse> {
	if (typeof window === "undefined") {
		throw new Error("fetchAlerts can only be called from the browser");
	}

	const search = new URLSearchParams();
	if (params?.severity) search.set("severity", params.severity);
	if (params?.type) search.set("type", params.type);
	if (params?.from) search.set("from", params.from);
	if (params?.to) search.set("to", params.to);
	if (params?.limit) search.set("limit", String(params.limit));
	if (params?.offset) search.set("offset", String(params.offset));
	if (params?.contractAddress) search.set("contractAddress", params.contractAddress);

	const qs = search.toString();
	// BFF proxy: /api/worker/alerts → Next.js middleware JWT doğrulama → worker
	const url = `/api/worker/alerts${qs ? `?${qs}` : ""}`;
	const response = await fetch(url, { cache: "no-store" });

	if (!response.ok) {
		throw new Error(`Failed to fetch alerts: ${response.status}`);
	}

	return response.json();
}

/**
 * Alert'i okundu olarak işaretler.
 * BUL-002: BFF proxy üzerinden JWT korumalı PATCH isteği.
 */
export async function markAlertRead(id: string): Promise<void> {
	if (typeof window === "undefined") return;

	// BFF proxy: /api/worker/alerts/:id/read → worker'da JWT doğrulanır
	const response = await fetch(`/api/worker/alerts/${id}/read`, {
		method: "PATCH",
		cache: "no-store",
	});

	if (!response.ok) {
		throw new Error(`Failed to mark alert as read: ${response.status}`);
	}
}

/**
 * Tüm okunmamış alert'leri okundu olarak işaretler.
 * BUL-002: BFF proxy üzerinden JWT korumalı PATCH isteği.
 * @returns İşaretlenen alert sayısı
 */
export async function markAllAlertsRead(): Promise<number> {
	if (typeof window === "undefined") return 0;

	// BFF proxy: /api/worker/alerts/read-all → worker'da JWT doğrulanır
	const response = await fetch("/api/worker/alerts/read-all", {
		method: "PATCH",
		cache: "no-store",
	});

	if (!response.ok) {
		throw new Error(`Failed to mark all alerts as read: ${response.status}`);
	}

	const data = await response.json();
	return data.count ?? 0;
}

/**
 * Settings değişikliklerini audit log'a yazar.
 * mode = "settings", contractAddress = null address sentinel.
 * Auth olmadığı için fromAddress şimdilik boş.
 */
export async function logSettingsAction(input: {
	action: string;          // "address_book.create" | "address_book.update" | "address_book.delete"
	description: string;     // İnsan okunur özet
	params?: Record<string, unknown>;
	note?: string;
}): Promise<void> {
	try {
		await createAuditLog({
			contractAddress: "0x0000000000000000000000000000000000000000",
			functionName: input.action,
			description: input.description,
			params: input.params,
			note: input.note,
			mode: "settings" as "eoa", // cast: API'ye "settings" gönderilir, tip genişletildi
			status: "success",
		});
	} catch (err) {
		console.warn("[settings] Failed to write audit log:", err);
	}
}

/**
 * DeployIntent – factory/page.tsx Safe proposal oluşturulduğunda çağrılır.
 * Constructor args'ı worker API'sine kaydeder; verify-worker bu kaydı kullanır.
 * Hata durumunda sessizce loglar – asıl flow bu olmadan da çalışır.
 */
export interface CreateDeployIntentInput {
	chainId: number;
	artSenseTemplate?: string;
	safeTxHash?: string;
	constructorArgsRaw: Record<string, unknown>;
}

export async function createDeployIntent(
	input: CreateDeployIntentInput,
): Promise<{ id: string } | null> {
	// Next.js proxy üzerinden geçir – API key server-side eklenir, browser'a sızmaz
	const url = "/api/deploy-intents";

	try {
		const response = await fetch(url, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				chainId: input.chainId,
				artSenseTemplate: input.artSenseTemplate ?? "ArtSenseV3",
				safeTxHash: input.safeTxHash,
				constructorArgsRaw: input.constructorArgsRaw,
			}),
		});

		if (!response.ok) {
			console.warn(
				"[createDeployIntent] Worker API returned",
				response.status,
			);
			return null;
		}

		const data = (await response.json()) as { success: boolean; id: string };
		return data.success ? { id: data.id } : null;
	} catch (err) {
		console.warn("[createDeployIntent] Failed to save deploy intent:", err);
		return null;
	}
}
