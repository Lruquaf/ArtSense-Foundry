"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import Link from "next/link";
import { type AlertItem } from "@/lib/api";
import { useAlertStream } from "@/lib/hooks";
import { shortenAddress } from "@/lib/format";
import { ContractLabel } from "@/components/ContractLabel";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";

import { getExplorerTxUrl } from "@/lib/config/explorer";

const ROW_GLOW_DURATION_MS = 10_000;

const SEVERITY_CONFIG: Record<
	string,
	{ label: string; className: string }
> = {
	critical: { label: "Kritik", className: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-200" },
	high: { label: "High", className: "bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-200" },
	medium: { label: "Orta", className: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-200" },
	low: { label: "Bilgi", className: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-200" },
};

const TYPE_LABELS: Record<string, string> = {
	operational: "Operational",
	event_financial: "Finansal",
	event_sales: "Sales",
	event_admin: "Admin",
	event_security: "Security",
};

function formatDate(iso: string): string {
	return new Date(iso).toLocaleString("tr-TR", {
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
	});
}

function AlertRow({
	alert,
	isNew,
	onMarkAsRead,
}: {
	alert: AlertItem;
	isNew: boolean;
	onMarkAsRead?: (id: string) => void;
}) {
	const [expanded, setExpanded] = useState(false);
	const [isFlashing, setIsFlashing] = useState(false);
	const flashTimeoutRef = useRef<NodeJS.Timeout | null>(null);
	const meta = alert.metadata as Record<string, unknown> | null;
	const txHash = meta?.txHash as string | undefined;
	const executor = (meta?.executor as string | undefined) ?? (meta?.deployer as string | undefined);
	const contractAddress = meta?.contractAddress as string | undefined;
	const contractName = meta?.contractName as string | undefined;
	const contractSymbol = meta?.contractSymbol as string | undefined;
	const isRead = alert.readAt !== null;
	const severityConfig = SEVERITY_CONFIG[alert.severity] ?? {
		label: alert.severity,
		className: "bg-neutral-100 text-neutral-800 dark:bg-neutral-900 dark:text-neutral-200",
	};

	// Yeni ve okunmamış alert için yanıp sönme efekti
	useEffect(() => {
		if (isNew && !isRead) {
			setIsFlashing(true);
			flashTimeoutRef.current = setTimeout(() => {
				setIsFlashing(false);
			}, ROW_GLOW_DURATION_MS);

			return () => {
				if (flashTimeoutRef.current) {
					clearTimeout(flashTimeoutRef.current);
				}
			};
		}
	}, [isNew, isRead]);

	// Okundu olarak işaretlenince flash'ı hemen durdur
	useEffect(() => {
		if (isRead && isFlashing) {
			setIsFlashing(false);
			if (flashTimeoutRef.current) {
				clearTimeout(flashTimeoutRef.current);
			}
		}
	}, [isRead, isFlashing]);

	const getBorderColor = () => {
		if (!isFlashing) return undefined;
		if (alert.severity === "critical") return "#ef4444";
		if (alert.severity === "high") return "#f97316";
		if (alert.severity === "medium") return "#eab308";
		if (alert.severity === "low") return "#3b82f6";
		return undefined;
	};

	const borderColor = getBorderColor();

	return (
		<>
			<tr
				className={`group border-b border-neutral-500 dark:border-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-700/50 cursor-pointer transition-all ${
					isFlashing ? "animate-pulse" : ""
				}`}
				style={{
					borderLeftWidth: isFlashing ? "4px" : "0px",
					borderLeftColor: borderColor,
					boxShadow: isFlashing && borderColor ? `inset 4px 0 0 ${borderColor}` : undefined,
				}}
				onClick={() => setExpanded(!expanded)}
			>
				<td className="px-4 py-3 text-sm text-neutral-600 dark:text-neutral-400 whitespace-nowrap">
					<div className="flex items-center gap-2">
						{!isRead && (
							<span className="h-2 w-2 shrink-0 rounded-full bg-blue-500" title="Unread" />
						)}
						{formatDate(alert.createdAt)}
					</div>
				</td>
				<td className="px-4 py-3">
					<span
						className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${severityConfig.className}`}
					>
						{severityConfig.label}
					</span>
				</td>
				<td className="px-4 py-3 text-sm text-neutral-600 dark:text-neutral-400">
					{TYPE_LABELS[alert.type] ?? alert.type}
				</td>
				<td className="px-4 py-3 text-sm">{alert.message}</td>
				<td className="px-4 py-3 text-sm">
					{contractAddress ? (
						<div onClick={(e) => e.stopPropagation()}>
							<ContractLabel
								address={contractAddress as `0x${string}`}
								name={contractName}
								symbol={contractSymbol}
							/>
						</div>
					) : (
						"-"
					)}
				</td>
				<td className="px-4 py-3 text-sm font-mono">
					{executor ? shortenAddress(executor as `0x${string}`) : "-"}
				</td>
				<td className="px-4 py-3 text-sm">
					{txHash ? (
						<a
							href={getExplorerTxUrl(undefined, txHash)}
							target="_blank"
							rel="noreferrer"
							className="text-blue-600 hover:underline dark:text-blue-400 font-mono"
							onClick={(e) => e.stopPropagation()}
						>
							{shortenAddress(txHash as `0x${string}`)}
						</a>
					) : (
						"-"
					)}
				</td>
				<td className="px-4 py-3">
					<div className="flex items-center justify-end gap-2">
						{!isRead && onMarkAsRead && (
							<button
								title="Mark as read"
								onClick={(e) => {
									e.stopPropagation();
									onMarkAsRead(alert.id);
								}}
								className="opacity-0 group-hover:opacity-100 rounded p-0.5 text-neutral-400 hover:text-green-600 dark:hover:text-green-400 transition-all"
							>
								<svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
									<path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
								</svg>
							</button>
						)}
						<svg
							xmlns="http://www.w3.org/2000/svg"
							className={`h-4 w-4 text-neutral-400 transition-transform ${expanded ? "rotate-180" : ""}`}
							fill="none"
							viewBox="0 0 24 24"
							stroke="currentColor"
						>
							<path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
						</svg>
					</div>
				</td>
			</tr>
			{expanded && meta && Object.keys(meta).length > 0 && (
				<tr className="bg-neutral-100 dark:bg-neutral-900/50">
					<td colSpan={8} className="px-4 py-3">
							<pre className="text-xs text-neutral-600 dark:text-neutral-400 overflow-x-auto rounded bg-neutral-100 dark:bg-neutral-900 p-3 whitespace-pre-wrap break-all">
							{JSON.stringify(meta, null, 2)}
						</pre>
					</td>
				</tr>
			)}
		</>
	);
}

export default function AlertsPage() {
	const { list: contractList } = useSelectedContract();
	const [filterSeverity, setFilterSeverity] = useState<string>("all");
	const [filterType, setFilterType] = useState<string>("all");
	const [filterRange, setFilterRange] = useState<string>("24h");
	const [filterContractAddress, setFilterContractAddress] = useState<string>("");
	const previousAlertIdsRef = useRef<Set<string>>(new Set());

	// from değerini stabil tut – her render'da değişmesin (sonsuz refetch önlenir)
	const from = useMemo(() => {
		const now = Date.now();
		if (filterRange === "24h") return new Date(now - 24 * 60 * 60 * 1000).toISOString();
		if (filterRange === "7d") return new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString();
		if (filterRange === "30d") return new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString();
		return undefined;
	}, [filterRange]);

	const { items, total, loading, loadingMore, hasMore, error, refetch, connected, loadMore, markAsRead, markAllAsRead } = useAlertStream({
		severity: filterSeverity,
		type: filterType,
		from,
		limit: 100,
		contractAddress: filterContractAddress || undefined,
	});

	// Yeni gelen alert'leri tespit et (her yeni id için) ve 10 saniyelik glow ile sınırla
	const [newAlertIds, setNewAlertIds] = useState<Set<string>>(new Set());

	useEffect(() => {
		const currentIds = new Set(items.map((a) => a.id));
		const previousIds = previousAlertIdsRef.current;
		const newlySeenIds = new Set<string>();

		for (const alert of items) {
			if (!previousIds.has(alert.id)) {
				newlySeenIds.add(alert.id);
			}
		}

		previousAlertIdsRef.current = currentIds;

		if (newlySeenIds.size === 0) {
			return;
		}

		// Yeni görülen id'leri glow listesine ekle
		setNewAlertIds((prev) => {
			const merged = new Set(prev);
			for (const id of newlySeenIds) {
				merged.add(id);
			}
			return merged;
		});

		// 10 saniye sonra sadece bu batch'teki id'leri listeden çıkar
		const timeout = setTimeout(() => {
			setNewAlertIds((prev) => {
				const updated = new Set(prev);
				for (const id of newlySeenIds) {
					updated.delete(id);
				}
				return updated;
			});
		}, ROW_GLOW_DURATION_MS);

		return () => clearTimeout(timeout);
	}, [items]);

	return (
		<main className="mx-auto max-w-6xl px-4 py-10">
			<header className="mb-6">
				<div className="text-sm text-neutral-500 dark:text-neutral-400">
					ArtSenseV3 • Admin Dashboard • Alerts
				</div>
				<h1 className="mt-2 text-3xl font-semibold">Alerts</h1>
			</header>

			{/* Filtreler */}
			<div className="mb-6 flex flex-wrap items-center gap-4">
				<div className="flex items-center gap-2">
					<label className="text-sm font-medium text-neutral-700 dark:text-neutral-300">Seviye:</label>
					<select
						value={filterSeverity}
						onChange={(e) => setFilterSeverity(e.target.value)}
						className="rounded-lg border border-neutral-500 bg-neutral-100 px-3 py-2 text-sm dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-200"
					>
						<option value="all">Tümü</option>
						<option value="critical">Kritik</option>
						<option value="high">High</option>
						<option value="medium">Orta</option>
						<option value="low">Bilgi</option>
					</select>
				</div>
				<div className="flex items-center gap-2">
					<label className="text-sm font-medium text-neutral-700 dark:text-neutral-300">Tip:</label>
					<select
						value={filterType}
						onChange={(e) => setFilterType(e.target.value)}
						className="rounded-lg border border-neutral-500 bg-neutral-100 px-3 py-2 text-sm dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-200"
					>
						<option value="all">Tümü</option>
						<option value="operational">Operational</option>
						<option value="event_financial">Finansal</option>
						<option value="event_sales">Sales</option>
						<option value="event_admin">Admin</option>
						<option value="event_security">Security</option>
					</select>
				</div>
				<div className="flex items-center gap-2">
					<label className="text-sm font-medium text-neutral-700 dark:text-neutral-300">Tarih:</label>
					<select
						value={filterRange}
						onChange={(e) => setFilterRange(e.target.value)}
						className="rounded-lg border border-neutral-500 bg-neutral-100 px-3 py-2 text-sm dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-200"
					>
						<option value="24h">Son 24 saat</option>
						<option value="7d">Last 7 days</option>
						<option value="30d">Last 30 days</option>
					</select>
				</div>
				<div className="flex items-center gap-2">
					<label className="text-sm font-medium text-neutral-700 dark:text-neutral-300">Kontrat:</label>
					<select
						value={filterContractAddress}
						onChange={(e) => setFilterContractAddress(e.target.value)}
						className="rounded-lg border border-neutral-500 bg-neutral-100 px-3 py-2 text-sm dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-200 min-w-[180px]"
					>
						<option value="">Tümü</option>
						{contractList.map((c) => (
							<option key={c.artsense} value={c.artsense.toLowerCase()}>
								{c.name} ({c.symbol})
							</option>
						))}
					</select>
				</div>
				<button
					onClick={() => refetch()}
					className="rounded-lg border border-neutral-500 bg-neutral-100 px-3 py-2 text-sm font-medium hover:bg-neutral-200 dark:border-neutral-500 dark:bg-neutral-900 dark:hover:bg-neutral-700 transition-colors"
				>
					Yenile
				</button>
				{items.some((a) => a.readAt === null) && (
					<button
						onClick={() => markAllAsRead()}
						title="Mark all as read"
						className="rounded-lg border border-green-300 bg-green-50 p-2 text-green-800 hover:bg-green-100 dark:border-green-800 dark:bg-green-950/50 dark:text-green-200 dark:hover:bg-green-900/50 transition-colors"
					>
						<svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
							<path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4" />
							<path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4" transform="translate(4, 0)" />
						</svg>
					</button>
				)}
				{connected && (
					<span className="flex items-center gap-1.5 text-xs text-green-600 dark:text-green-400">
						<span className="h-2 w-2 rounded-full bg-green-500" />
						Live
					</span>
				)}
			</div>

			{loading && items.length === 0 && (
				<div className="rounded-xl border border-neutral-500 dark:border-neutral-500 bg-neutral-100 dark:bg-neutral-900 p-8 text-center text-neutral-500">
					Loading...
				</div>
			)}

			{error && (
				<div className="mb-6 rounded-xl border border-red-200 bg-red-50 p-6 text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
					<p className="font-medium">Error</p>
					<p className="mt-1 text-sm">
						{typeof error === "string" ? error : "Failed to load alerts"}
					</p>
					<button
						onClick={() => refetch()}
						className="mt-3 rounded-lg bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-700"
					>
						Retry
					</button>
				</div>
			)}

			{!error && (
				<div className="overflow-hidden rounded-xl border border-neutral-500 dark:border-neutral-500 bg-neutral-100 dark:bg-neutral-900">
					<div className="overflow-x-auto">
						<table className="w-full">
							<thead>
								<tr className="border-b border-neutral-500 dark:border-neutral-500 bg-neutral-100 dark:bg-neutral-800/50">
									<th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-neutral-600 dark:text-neutral-400">
										Tarih/Saat
									</th>
									<th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-neutral-600 dark:text-neutral-400">
										Seviye
									</th>
									<th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-neutral-600 dark:text-neutral-400">
										Tip
									</th>
									<th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-neutral-600 dark:text-neutral-400">
										Mesaj
									</th>
									<th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-neutral-600 dark:text-neutral-400">
										Kontrat
									</th>
									<th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-neutral-600 dark:text-neutral-400">
										Executor
									</th>
									<th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-neutral-600 dark:text-neutral-400">
										Tx
									</th>
									<th className="px-4 py-3 w-10" />
								</tr>
							</thead>
							<tbody>
							{items.length === 0 && !loading ? (
								<tr>
									<td colSpan={7} className="px-4 py-12 text-center text-neutral-500">
										Alert not found
									</td>
								</tr>
							) : (
								items.map((alert) => (
									<AlertRow
										key={alert.id}
										alert={alert}
										isNew={newAlertIds.has(alert.id)}
										onMarkAsRead={markAsRead}
									/>
								))
							)}
							</tbody>
						</table>
					</div>
				{(total > 0 || items.length > 0) && (
					<div className="border-t border-neutral-500 dark:border-neutral-500 px-4 py-3 flex items-center justify-between gap-4">
						<span className="text-sm text-neutral-500">
							{items.length} / {total} alert
						</span>
						{hasMore && (
							<button
								onClick={() => loadMore()}
								disabled={loadingMore}
								className="rounded-lg border border-neutral-500 bg-neutral-100 px-4 py-2 text-sm font-medium hover:bg-neutral-200 disabled:opacity-50 disabled:cursor-not-allowed dark:border-neutral-500 dark:bg-neutral-900 dark:hover:bg-neutral-700 transition-colors"
							>
								{loadingMore ? "Loading…" : "Load More"}
							</button>
						)}
					</div>
				)}
				</div>
			)}
		</main>
	);
}
