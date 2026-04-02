"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSystemStatus } from "@/lib/hooks";
import { useAuth } from "@/lib/hooks/useAuth";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";
import { useTheme } from "@/lib/providers/ThemeProvider";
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
			<div className="absolute right-0 top-full z-50 mt-1 max-h-72 w-72 overflow-auto rounded-lg border border-neutral-500 bg-neutral-100 shadow-lg dark:border-neutral-500 dark:bg-neutral-900 dark:shadow-neutral-900/50">
				{(() => {
					const v3Items = list.filter((i) => i.contractType !== "v1");
					const v1Items = list.filter((i) => i.contractType === "v1");
					return (
						<>
							{v3Items.map((item) => (
								<button
									key={item.artsense}
									type="button"
									onClick={() => handleSelect(item)}
									className="flex w-full flex-col items-start gap-0.5 border-b border-neutral-100 px-3 py-2 text-left text-sm last:border-b-0 hover:bg-neutral-200 dark:border-neutral-500 dark:hover:bg-neutral-700"
								>
									<span className="font-medium text-neutral-900 dark:text-neutral-100">
										{item.name} ({item.symbol})
									</span>
									<span className="text-xs text-neutral-500 dark:text-neutral-400">
										{item.artsense.slice(0, 10)}…{item.artsense.slice(-8)}
									</span>
								</button>
							))}
							{v1Items.length > 0 && (
								<>
									<div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-widest text-neutral-400 dark:text-neutral-600 border-t border-neutral-500 dark:border-neutral-500 bg-neutral-100 dark:bg-neutral-900">
										Standalone
									</div>
									{v1Items.map((item) => (
										<button
											key={item.artsense}
											type="button"
											onClick={() => handleSelect(item)}
											className="flex w-full items-center justify-between gap-2 border-b border-neutral-100 px-3 py-2 text-left text-sm last:border-b-0 hover:bg-neutral-200 dark:border-neutral-500 dark:hover:bg-neutral-700"
										>
											<div className="flex flex-col gap-0.5 min-w-0">
												<span className="font-medium text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
													{item.name}
													<span className="rounded-full bg-indigo-100 px-1.5 py-0.5 text-[9px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
														V1
													</span>
												</span>
												<span className="text-xs text-neutral-500 dark:text-neutral-400">
													{item.artsense.slice(0, 10)}…{item.artsense.slice(-8)}
												</span>
											</div>
										</button>
									))}
								</>
							)}
						</>
					);
				})()}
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
	const hasErrorRaw = !!backfill?.lastErrorAt;
	const lastRunAt = backfill?.lastRunAt;
	const lastRunSummary = backfill?.lastRunSummary;
	const hasRecoveredAfterError =
		!!backfill?.lastErrorAt &&
		!!lastRunAt &&
		new Date(lastRunAt).getTime() >= new Date(backfill.lastErrorAt).getTime();
	const hasError = hasErrorRaw && !hasRecoveredAfterError;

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
		<span className="rounded-full bg-neutral-100 px-3 py-1.5 text-xs text-neutral-600 dark:bg-neutral-900 dark:text-neutral-400">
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
	const hasWebhookError = !!status.webhook.lastErrorAt;
	const hasBackfillErrorRaw = !!status.backfill.lastErrorAt;
	const hasBackfillRecovered =
		!!status.backfill.lastErrorAt &&
		!!status.backfill.lastRunAt &&
		new Date(status.backfill.lastRunAt).getTime() >=
			new Date(status.backfill.lastErrorAt).getTime();
	const hasBackfillError = hasBackfillErrorRaw && !hasBackfillRecovered;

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

/** Admin adresini kısalt: 0x1234…5678 */
function truncateAddress(address: string): string {
	if (address.length < 10) return address;
	return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

/** Navigation sağ üstünde admin bilgisi + logout butonu */
function AdminSession() {
	const { admin, isLoading, logout } = useAuth();
	const [loggingOut, setLoggingOut] = useState(false);

	if (isLoading) {
		return (
			<div className="h-5 w-32 animate-pulse rounded bg-neutral-100 dark:bg-neutral-700" />
		);
	}

	if (!admin) return null;

	const handleLogout = async () => {
		setLoggingOut(true);
		await logout();
	};

	return (
		<div className="flex items-center gap-2 ml-auto">
			<div className="flex items-center gap-1.5 rounded-lg bg-neutral-100 px-3 py-1.5 dark:bg-neutral-900">
				<span className="h-2 w-2 rounded-full bg-emerald-500 flex-shrink-0" />
				<span className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
					{truncateAddress(admin.address)}
				</span>
				{admin.label && (
					<>
						<span className="text-neutral-400 dark:text-neutral-600">·</span>
						<span className="text-xs text-neutral-500 dark:text-neutral-400 max-w-[120px] truncate">
							{admin.label}
						</span>
					</>
				)}
			</div>
			<button
				type="button"
				onClick={handleLogout}
				disabled={loggingOut}
				className="rounded-lg border border-neutral-500 px-3 py-1.5 text-xs font-medium text-neutral-600 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:border-neutral-500 dark:text-neutral-400 dark:hover:border-red-700 dark:hover:bg-red-950/30 dark:hover:text-red-400"
			>
				{loggingOut ? "Çıkılıyor…" : "Çıkış"}
			</button>
		</div>
	);
}

function ThemeToggle() {
	const { theme, toggleTheme } = useTheme();
	const isDark = theme === "dark";

	return (
		<button
			onClick={toggleTheme}
			aria-label={isDark ? "Aydınlık temaya geç" : "Karanlık temaya geç"}
			title={isDark ? "Aydınlık tema" : "Karanlık tema"}
			className="flex h-8 w-8 items-center justify-center rounded-lg border border-neutral-500 text-neutral-500 transition-colors hover:border-neutral-300 hover:bg-neutral-200 hover:text-neutral-700 dark:border-neutral-500 dark:text-neutral-400 dark:hover:border-neutral-600 dark:hover:bg-neutral-700 dark:hover:text-neutral-200"
		>
			{isDark ? (
				<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
					<circle cx="12" cy="12" r="4" />
					<path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
				</svg>
			) : (
				<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
					<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
				</svg>
			)}
		</button>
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
		<nav className="sticky top-0 z-40 mb-6 border-b border-neutral-500 bg-neutral-100 dark:border-neutral-500 dark:bg-neutral-900">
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
					<div className="flex items-center gap-1.5 border-l border-neutral-500 pl-4 dark:border-neutral-500">
						<span className="text-sm font-medium text-neutral-600 dark:text-neutral-400">
							Kontrat:
						</span>
						<ContractDropdown />
					</div>
				)}
				<div className="ml-auto flex items-center gap-2">
					<ThemeToggle />
					<AdminSession />
				</div>
			</div>
		</nav>
	);
}
