import { useState, useEffect, useCallback } from "react";
import { getApiBaseUrl } from "../api";

export interface AuditLog {
	id: string;
	transactionHash?: string | null;
	safeTxHash?: string | null;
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

export function useAuditLog(options?: {
	contractAddress?: string;
	limit?: number;
	orderBy?: "createdAt" | "blockTimestamp";
	order?: "asc" | "desc";
}) {
	const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
	const [isLoading, setIsLoading] = useState<boolean>(true);
	const [error, setError] = useState<Error | null>(null);

	const fetchAuditLogs = useCallback(async () => {
		const apiBase = getApiBaseUrl();

		// SSR veya API base yoksa sessizce çık
		if (!apiBase || typeof window === "undefined") {
			return;
		}

		try {
			setIsLoading(true);
			const params = new URLSearchParams();
			if (options?.contractAddress) params.set("contractAddress", options.contractAddress);
			if (options?.limit) params.set("limit", String(options.limit));
			if (options?.orderBy) params.set("orderBy", options.orderBy);
			if (options?.order) params.set("order", options.order);

			const url = `${apiBase.replace(/\/$/, "")}/api/audit-log${params.toString() ? `?${params.toString()}` : ""}`;
			const res = await fetch(url, { cache: "no-store" });
			if (!res.ok) {
				throw new Error(`Failed to fetch audit logs: ${res.status}`);
			}
			const data = await res.json();
			setAuditLogs((data?.auditLogs ?? []) as AuditLog[]);
			setError(null);
		} catch (err) {
			setError(err instanceof Error ? err : new Error("Unknown error"));
		} finally {
			setIsLoading(false);
		}
	}, [options?.contractAddress, options?.limit, options?.orderBy, options?.order]);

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

	// Poll pending logs every 30s
	useEffect(() => {
		const hasPending = auditLogs.some((log) => log.status === "pending");
		if (!hasPending) return;

		const interval = setInterval(() => {
			fetchAuditLogs();
		}, 30000);

		return () => clearInterval(interval);
	}, [auditLogs, fetchAuditLogs]);

	return {
		auditLogs,
		isLoading,
		error,
		refresh: fetchAuditLogs,
	};
}

