import { useState, useEffect, useCallback, useRef } from "react";

export interface AuditLog {
	id: string;
	transactionHash?: string | null;
	safeTxHash?: string | null;
	blockNumber?: string | null;
	blockTimestamp?: string | null;
	contractAddress: string;
	contractName?: string | null;
	contractSymbol?: string | null;
	functionName: string;
	params?: Record<string, unknown> | null;
	description?: string | null;
	note?: string | null;
	mode: "eoa" | "safe";
	safeActionType?: "propose" | "sign" | "execute" | "reject" | "delete" | null;
	fromAddress?: string | null;
	status: "pending" | "success" | "fail";
	createdAt: string;
	updatedAt: string;
}

export interface UseAuditLogOptions {
	contractAddress?: string;
	limit?: number;
	offset?: number;
	from?: string; // ISO date string
	to?: string; // ISO date string
	status?: "pending" | "success" | "fail";
	mode?: "eoa" | "safe";
	orderBy?: "createdAt" | "blockTimestamp";
	order?: "asc" | "desc";
	enablePolling?: boolean;
}

export function useAuditLog(options?: UseAuditLogOptions) {
	const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
	const [total, setTotal] = useState<number>(0);
	const [isLoading, setIsLoading] = useState<boolean>(true);
	const [error, setError] = useState<Error | null>(null);
	const lastUrlRef = useRef<string | null>(null);
	const lastFetchAtRef = useRef<number>(0);

	const fetchAuditLogs = useCallback(async () => {
		// SSR sırasında sessizce çık
		if (typeof window === "undefined") {
			return;
		}

		try {
			setIsLoading(true);
			const params = new URLSearchParams();
			if (options?.contractAddress) params.set("contractAddress", options.contractAddress);
			if (options?.limit != null) params.set("limit", String(options.limit));
			if (options?.offset != null) params.set("offset", String(options.offset));
			if (options?.from) params.set("from", options.from);
			if (options?.to) params.set("to", options.to);
			if (options?.status) params.set("status", options.status);
			if (options?.mode) params.set("mode", options.mode);
			if (options?.orderBy) params.set("orderBy", options.orderBy);
			if (options?.order) params.set("order", options.order);

			const url = `/api/audit-log${params.toString() ? `?${params.toString()}` : ""}`;
			const now = Date.now();
			if (lastUrlRef.current === url && now - lastFetchAtRef.current < 1000) {
				return;
			}
			lastUrlRef.current = url;
			lastFetchAtRef.current = now;
			const res = await fetch(url, { cache: "no-store" });
			if (!res.ok) {
				throw new Error(`Failed to fetch audit logs: ${res.status}`);
			}
			const data = await res.json();
			setAuditLogs((data?.auditLogs ?? []) as AuditLog[]);
			setTotal(data?.total ?? 0);
			setError(null);
		} catch (err) {
			setError(err instanceof Error ? err : new Error("Unknown error"));
		} finally {
			setIsLoading(false);
		}
	}, [
		options?.contractAddress,
		options?.limit,
		options?.offset,
		options?.from,
		options?.to,
		options?.status,
		options?.mode,
		options?.orderBy,
		options?.order,
	]);

	// Initial load
	useEffect(() => {
		fetchAuditLogs();
	}, [fetchAuditLogs]);

	// React immediately to local audit log updates (create/update)
	useEffect(() => {
		if (typeof window === "undefined") return;

		const handler = () => {
			fetchAuditLogs();
		};

		window.addEventListener("audit_log_updated", handler);
		return () => window.removeEventListener("audit_log_updated", handler);
	}, [fetchAuditLogs]);

	// Poll pending logs every 30s (opsiyonel)
	useEffect(() => {
		if (options?.enablePolling === false) return;
		const hasPending = auditLogs.some((log) => log.status === "pending");
		if (!hasPending) return;

		const interval = setInterval(() => {
			fetchAuditLogs();
		}, 30000);

		return () => clearInterval(interval);
	}, [auditLogs, fetchAuditLogs, options?.enablePolling]);

	return {
		auditLogs,
		total,
		isLoading,
		error,
		refresh: fetchAuditLogs,
	};
}

