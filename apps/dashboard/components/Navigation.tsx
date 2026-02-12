"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSystemStatus } from "@/lib/hooks";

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
						Detaylı bilgi için logları inceleyin.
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
	];

	return (
		<nav className="sticky top-0 z-40 mb-6 border-b border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-950">
			<SystemStatusBanner />
			<div className="flex gap-4">
				{navItems.map((item) => {
					const isActive = pathname === item.href;
					return (
						<Link
							key={item.href}
							href={item.href}
							className={`border-b-2 px-4 py-3 text-sm font-medium transition-colors ${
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
		</nav>
	);
}
