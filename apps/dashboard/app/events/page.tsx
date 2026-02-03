"use client";

import { useCallback, useEffect, useState } from "react";
import { shortenAddress } from "@/lib/format";
import { type ParsedEvent } from "@/lib/events";

const ETHERSCAN_BASE = "https://sepolia.etherscan.io";

function formatEventType(type: string): string {
	return type.replace(/([A-Z])/g, " $1").trim();
}

function formatTimestamp(timestamp: number): string {
	const date = new Date(timestamp * 1000);
	return date.toLocaleString("tr-TR", {
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
	});
}

function formatArgs(args: Record<string, unknown>): string {
	const entries = Object.entries(args)
		.filter(([_, value]) => value !== null && value !== undefined)
		.map(([key, value]) => {
			if (typeof value === "string" && value.startsWith("0x")) {
				return `${key}: ${shortenAddress(value as `0x${string}`)}`;
			}
			if (typeof value === "bigint" || typeof value === "number") {
				return `${key}: ${value.toString()}`;
			}
			return `${key}: ${String(value)}`;
		});
	return entries.join(", ");
}

export default function EventsPage() {
	const [events, setEvents] = useState<ParsedEvent[]>([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [filterType, setFilterType] = useState<string>("all");
	const [backfillLoading, setBackfillLoading] = useState(false);
	const [backfillError, setBackfillError] = useState<string | null>(null);

	const apiBase =
		typeof window !== "undefined"
			? (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000")
			: "";

	const fetchEvents = useCallback(async () => {
		try {
			setLoading(true);
			const path =
				filterType === "all"
					? "/api/events?limit=100"
					: `/api/events?type=${filterType}&limit=100`;
			const url = `${apiBase.replace(/\/$/, "")}${path}`;
			const response = await fetch(url);
			if (!response.ok) {
				throw new Error(`HTTP error! status: ${response.status}`);
			}
			const data = await response.json();
			setEvents(data.events || []);
			setError(null);
		} catch (err) {
			setError(err instanceof Error ? err.message : "Failed to fetch events");
			console.error("[events] Fetch error:", err);
		} finally {
			setLoading(false);
		}
	}, [filterType, apiBase]);

	useEffect(() => {
		fetchEvents();
		const interval = setInterval(fetchEvents, 5000);
		return () => clearInterval(interval);
	}, [fetchEvents]);

	const handleBackfill = async () => {
		setBackfillError(null);
		setBackfillLoading(true);
		try {
			const res = await fetch(`${apiBase.replace(/\/$/, "")}/api/events/backfill`, {
				method: "POST",
			});
			const data = await res.json();
			if (!res.ok) {
				throw new Error(data.message || data.error || "Backfill failed");
			}
			await fetchEvents();
		} catch (err) {
			setBackfillError(
				err instanceof Error ? err.message : "Failed to load history",
			);
			console.error("[events] Backfill error:", err);
		} finally {
			setBackfillLoading(false);
		}
	};

	const eventTypes = [
		"all",
		"Purchased",
		"Minted",
		"Refunded",
		"BoughtRefunded",
		"ProceedsPaid",
		"Withdraw",
		"Deposit",
		"OwnerMinted",
	];

	return (
		<main className="mx-auto max-w-6xl px-4 py-10">
			<header className="mb-6">
				<div className="text-sm text-neutral-500 dark:text-neutral-400">
					ArtSenseV2 • Event Feed • Sepolia
				</div>
				<h1 className="mt-2 text-3xl font-semibold">Events</h1>
			</header>

			{/* Backfill + Filter */}
			<div className="mb-6 flex flex-wrap items-center gap-2">
				<button
					onClick={handleBackfill}
					disabled={backfillLoading}
					className="rounded-full border border-emerald-500 bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-700 transition-colors hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/50"
				>
					{backfillLoading ? "Yükleniyor…" : "Tüm geçmişi yükle"}
				</button>
				{backfillError && (
					<span className="text-sm text-red-600 dark:text-red-400">
						{backfillError}
					</span>
				)}
				<span className="ml-2 h-4 w-px shrink-0 bg-neutral-200 dark:bg-neutral-700" />
				{eventTypes.map((type) => (
					<button
						key={type}
						onClick={() => setFilterType(type)}
						className={`rounded-full border px-4 py-2 text-sm transition-colors ${
							filterType === type
								? "border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/30 dark:text-blue-300"
								: "border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-300 dark:hover:bg-neutral-900"
						}`}
					>
						{type === "all" ? "All Events" : formatEventType(type)}
					</button>
				))}
			</div>

			{/* Error */}
			{error && (
				<div className="mb-6 rounded-xl border border-red-500 bg-red-50 p-4 text-red-800 dark:bg-red-950/30 dark:text-red-200">
					<p className="font-semibold">Error</p>
					<p className="text-sm">{error}</p>
				</div>
			)}

			{/* Loading */}
			{loading && events.length === 0 && (
				<div className="space-y-4">
					{Array.from({ length: 5 }).map((_, i) => (
						<div
							key={i}
							className="animate-pulse rounded-xl bg-neutral-200/60 p-6 dark:bg-neutral-800/60"
						>
							<div className="h-4 w-1/4 rounded bg-neutral-300 dark:bg-neutral-700"></div>
						</div>
					))}
				</div>
			)}

			{/* Events List */}
			{!loading && events.length === 0 && (
				<div className="rounded-xl border border-neutral-200 bg-white p-8 text-center dark:border-neutral-800 dark:bg-neutral-950">
					<p className="text-neutral-500 dark:text-neutral-400">
						Henüz event yok. Kontrattan event yayıldıkça burada görünecek; creation
						anından itibaren tüm geçmişi görmek için &quot;Tüm geçmişi yükle&quot;
						butonuna tıklayın.
					</p>
				</div>
			)}

			{events.length > 0 && (
				<div className="space-y-4">
					{events.map((event) => (
						<div
							key={event.id}
							className="rounded-xl border border-neutral-200 bg-white p-6 transition-shadow hover:shadow-lg dark:border-neutral-800 dark:bg-neutral-950"
						>
							<div className="flex items-start justify-between">
								<div className="flex-1">
									<div className="mb-2 flex items-center gap-3">
										<span className="rounded-full bg-blue-100 px-3 py-1 text-sm font-semibold text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">
											{formatEventType(event.type)}
										</span>
										<span className="text-sm text-neutral-500 dark:text-neutral-400">
											Block #{event.blockNumber}
										</span>
										<span className="text-sm text-neutral-500 dark:text-neutral-400">
											{formatTimestamp(event.blockTimestamp)}
										</span>
									</div>

									<div className="mb-2 text-sm text-neutral-600 dark:text-neutral-400">
										<strong>Contract:</strong>{" "}
										<a
											href={`${ETHERSCAN_BASE}/address/${event.contractAddress}`}
											target="_blank"
											rel="noreferrer"
											className="text-blue-600 hover:underline dark:text-blue-400"
										>
											{shortenAddress(event.contractAddress as `0x${string}`)}
										</a>
									</div>

									<div className="mb-2 text-sm text-neutral-600 dark:text-neutral-400">
										<strong>Transaction:</strong>{" "}
										<a
											href={`${ETHERSCAN_BASE}/tx/${event.transactionHash}`}
											target="_blank"
											rel="noreferrer"
											className="text-blue-600 hover:underline dark:text-blue-400"
										>
											{shortenAddress(event.transactionHash as `0x${string}`)}
										</a>
									</div>

									{Object.keys(event.args).length > 0 && (
										<div className="mt-3 rounded-lg bg-neutral-50 p-3 text-xs text-neutral-700 dark:bg-neutral-900 dark:text-neutral-300">
											<strong>Args:</strong> {formatArgs(event.args)}
										</div>
									)}
								</div>
							</div>
						</div>
					))}
				</div>
			)}

			{/* Event Count */}
			{events.length > 0 && (
				<div className="mt-6 text-center text-sm text-neutral-500 dark:text-neutral-400">
					Showing {events.length} event{events.length !== 1 ? "s" : ""}
				</div>
			)}
		</main>
	);
}
