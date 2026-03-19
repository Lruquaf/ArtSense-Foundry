"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSystemStatus } from "@/lib/hooks";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";
import type { ArtSenseContractItem } from "@/lib/hooks/useArtSenseContractList";

function ContractDropdown() {
	const {
		selectedContract,
		setSelectedContract,
		list,
		isLoading,
	} = useSelectedContract();
	const [open, setOpen] = useState(false);
	const ref = useRef<HTMLDivElement>(null);

	useEffect(() => {
		function handleClickOutside(e: MouseEvent) {
			if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
		}
		document.addEventListener("mousedown", handleClickOutside);
		return () => document.removeEventListener("mousedown", handleClickOutside);
	}, []);

	if (isLoading) {
		return (
			<span className="text-sm font-medium text-neutral-500 dark:text-neutral-400">
				Loading contracts…
			</span>
		);
	}

	if (list.length === 0) {
		return (
			<span className="text-sm font-medium text-amber-600 dark:text-amber-400">
				No contracts found
			</span>
		);
	}

	const handleSelect = (item: ArtSenseContractItem) => {
		setSelectedContract(item);
		setOpen(false);
	};

	return (
		<div className="relative inline-flex" ref={ref}>
			<button
				type="button"
				onClick={() => setOpen((v) => !v)}
				className="inline-flex items-center gap-1.5 rounded border-0 border-b-2 border-transparent px-2 py-1.5 text-sm font-medium text-neutral-600 transition-colors hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-200"
			>
				{selectedContract ? (
					<>
						<span>
							{selectedContract.name} ({selectedContract.symbol})
						</span>
						<svg className="h-4 w-4 shrink-0 text-neutral-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
							<path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
						</svg>
					</>
				) : (
					<>
						<span>Select contract</span>
						<svg className="h-4 w-4 shrink-0 text-neutral-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
							<path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
						</svg>
					</>
				)}
			</button>
			{open && (
				<div className="absolute right-0 top-full z-50 mt-1 max-h-72 w-72 overflow-auto rounded-lg border border-neutral-200 bg-white shadow-lg dark:border-neutral-700 dark:bg-neutral-950 dark:shadow-neutral-900/50">
					{list.map((item) => (
						<button
							key={item.artsense}
							type="button"
							onClick={() => handleSelect(item)}
							className="flex w-full flex-col items-start gap-0.5 border-b border-neutral-100 px-3 py-2 text-left text-sm last:border-b-0 hover:bg-neutral-50 dark:border-neutral-800 dark:hover:bg-neutral-800"
						>
							<span className="font-medium text-neutral-900 dark:text-neutral-100">
								{item.name} ({item.symbol})
							</span>
							<span className="text-xs text-neutral-500 dark:text-neutral-400">
								{item.artsense.slice(0, 10)}…{item.artsense.slice(-8)}
							</span>
						</button>
					))}
				</div>
			)}
		</div>
	);
}

/** Backfill durumu: ok / running / error – Navbar'da kompakt gösterim */
function BackfillStatus() {
	const { data: status, isLoading, error } = useSystemStatus();

	if (isLoading || error || !status) return null;

	const { backfill } = status;
	const isRunning = backfill?.isRunning ?? false;
	const hasError = backfill?.lastErrorAt !== null;
	const lastRunAt = backfill?.lastRunAt;
	const lastRunSummary = backfill?.lastRunSummary;

	if (isRunning) {
		return (
			<span className="flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
				<span className="h-2 w-2 animate-pulse rounded-full bg-blue-500" />
				Backfill running
			</span>
		);
	}

	if (hasError) {
		return (
			<span className="flex items-center gap-1.5 rounded-full bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 dark:bg-red-950/40 dark:text-red-300" title={backfill?.lastError ?? undefined}>
				<span className="h-2 w-2 rounded-full bg-red-500" />
				Backfill: Hata
			</span>
		);
	}

	// OK – son çalışma bilgisi
	if (lastRunAt && lastRunSummary) {
		const ago = formatTimeAgo(new Date(lastRunAt));
		return (
			<span className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300" title={`Son: ${lastRunSummary.processed} entity, ${lastRunSummary.eventsAdded} event`}>
				<span className="h-2 w-2 rounded-full bg-emerald-500" />
				Backfill: OK ({ago})
			</span>
		);
	}

	return (
		<span className="rounded-full bg-neutral-100 px-3 py-1.5 text-xs text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400">
			Backfill: —
		</span>
	);
}

function formatTimeAgo(date: Date): string {
	const sec = Math.floor((Date.now() - date.getTime()) / 1000);
	if (sec < 60) return "just now";
	if (sec < 3600) return `${Math.floor(sec / 60)} min ago`;
	if (sec < 86400) return `${Math.floor(sec / 3600)} hr ago`;
	return `${Math.floor(sec / 86400)} days ago`;
}

function SystemStatusBanner() {
	const { data: status, isLoading, error } = useSystemStatus();

	// Loading veya error durumunda gösterilmez
	if (isLoading || error || !status) {
		return null;
	}

	// Status "ok" ise gösterilmez
	if (status.status === "ok") {
		return null;
	}

	// Degraded durumunda banner göster
	const hasWebhookError = status.webhook.lastErrorAt !== null;
	const hasBackfillError = status.backfill.lastErrorAt !== null;

	return (
		<div className="mb-4 rounded-lg border border-amber-500 bg-amber-50 px-4 py-3 dark:border-amber-600 dark:bg-amber-950/30">
			<div className="flex items-start gap-3">
				<svg
					xmlns="http://www.w3.org/2000/svg"
					className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400"
					fill="none"
					viewBox="0 0 24 24"
					stroke="currentColor"
					strokeWidth={2}
				>
					<path
						strokeLinecap="round"
						strokeLinejoin="round"
						d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
					/>
				</svg>
				<div className="flex-1">
					<p className="text-sm font-semibold text-amber-800 dark:text-amber-200">
						Sistem Durumu: Sorun Tespit Edildi
					</p>
					<div className="mt-1 space-y-1 text-xs text-amber-700 dark:text-amber-300">
						{hasWebhookError && (
							<div>
								<strong>Webhook:</strong>{" "}
								{status.webhook.lastError
									? status.webhook.lastError.substring(0, 100) +
									  (status.webhook.lastError.length > 100 ? "..." : "")
									: "Bilinmeyen hata"}
								{status.webhook.lastErrorAt && (
									<span className="ml-2 opacity-75">
										({new Date(status.webhook.lastErrorAt).toLocaleString("tr-TR")})
									</span>
								)}
							</div>
						)}
						{hasBackfillError && (
							<div>
								<strong>Backfill:</strong>{" "}
								{status.backfill.lastError
									? status.backfill.lastError.substring(0, 100) +
									  (status.backfill.lastError.length > 100 ? "..." : "")
									: "Bilinmeyen hata"}
								{status.backfill.lastErrorAt && (
									<span className="ml-2 opacity-75">
										({new Date(status.backfill.lastErrorAt).toLocaleString("tr-TR")})
									</span>
								)}
							</div>
						)}
					</div>
					<p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
						Check logs for details.
					</p>
				</div>
			</div>
		</div>
	);
}

export function Navigation() {
	const pathname = usePathname();

	const navItems = [
		{ href: "/dashboard", label: "Dashboard" },
		{ href: "/events", label: "Events" },
		{ href: "/alerts", label: "Alerts" },
		{ href: "/actions", label: "Actions" },
		{ href: "/factory", label: "Factory" },
		{ href: "/logs", label: "Logs" },
		{ href: "/settings", label: "Settings" },
	];

	return (
		<nav className="sticky top-0 z-40 mb-6 border-b border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-950">
			<SystemStatusBanner />
			<div className="flex flex-wrap items-center gap-4 py-2">
				<BackfillStatus />
				<div className="flex items-center gap-1">
					{navItems.map((item) => {
						const isActive =
						item.href === "/settings"
							? pathname.startsWith("/settings")
							: pathname === item.href;
						return (
							<Link
								key={item.href}
								href={item.href}
								className={`border-b-2 px-4 py-2 text-sm font-medium transition-colors ${
									isActive
										? "border-blue-500 text-blue-600 dark:text-blue-400"
										: "border-transparent text-neutral-600 hover:border-neutral-300 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-200"
								}`}
							>
								{item.label}
							</Link>
						);
					})}
				</div>
				{pathname !== "/alerts" && pathname !== "/factory" && pathname !== "/logs" && !pathname.startsWith("/settings") && (
					<div className="flex items-center gap-1.5 border-l border-neutral-200 pl-4 dark:border-neutral-700">
						<span className="text-sm font-medium text-neutral-600 dark:text-neutral-400">
							Kontrat:
						</span>
						<ContractDropdown />
					</div>
				)}
			</div>
		</nav>
	);
}
