"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type AlertItem } from "@/lib/api";
import { useAlertStream } from "@/lib/hooks";
import { shortenAddress } from "@/lib/format";
import { ContractLabel } from "@/components/ContractLabel";
import { getExplorerTxUrl } from "@/lib/config/explorer";

const SIDEBAR_GLOW_DURATION_MS = 10_000;

const SEVERITY_CONFIG: Record<
	string,
	{ label: string; className: string; borderColor: string }
> = {
	critical: {
		label: "Kritik",
		className: "bg-red-200 text-red-900 ring-1 ring-red-300/80 dark:ring-0 dark:bg-red-900/35 dark:text-red-200",
		borderColor: "border-red-500",
	},
	high: {
		label: "High",
		className: "bg-orange-200 text-orange-900 ring-1 ring-orange-300/80 dark:ring-0 dark:bg-orange-900/35 dark:text-orange-200",
		borderColor: "border-orange-500",
	},
	medium: {
		label: "Orta",
		className: "bg-yellow-200 text-yellow-900 ring-1 ring-yellow-400/70 dark:ring-0 dark:bg-yellow-900/35 dark:text-yellow-200",
		borderColor: "border-yellow-500",
	},
	low: {
		label: "Bilgi",
		className: "bg-blue-200 text-blue-900 ring-1 ring-blue-300/80 dark:ring-0 dark:bg-blue-900/35 dark:text-blue-200",
		borderColor: "border-blue-500",
	},
};

function formatDate(iso: string): string {
	return new Date(iso).toLocaleString("tr-TR", {
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
	});
}

function getContractInfo(alert: AlertItem): { address?: string; name?: string; symbol?: string } {
	const meta = alert.metadata as Record<string, unknown> | null;
	if (!meta) return {};
	return {
		address: meta.contractAddress as string | undefined,
		name: meta.contractName as string | undefined,
		symbol: meta.contractSymbol as string | undefined,
	};
}

function AlertsSidebarContent() {
	const { items: alertsItems } = useAlertStream({ limit: 50 });
	const [isFlashing, setIsFlashing] = useState(false);
	const [flashSeverity, setFlashSeverity] = useState<string | null>(null);
	const previousItemsRef = useRef<Set<string>>(new Set());
	const flashTimeoutRef = useRef<NodeJS.Timeout | null>(null);

	// Sadece okunmamış alert'leri listele (en son 10)
	const unreadAlerts = alertsItems.filter((a) => a.readAt === null);
	const recentAlerts = unreadAlerts.slice(0, 10);
	const unreadCount = unreadAlerts.length;

	// Yeni, okunmamış alert geldiğinde yanıp sönme efekti – her yeni id için tetiklenir
	useEffect(() => {
		const currentIds = new Set(alertsItems.map((a) => a.id));
		const previousIds = previousItemsRef.current;
		const unreadIds = new Set(
			alertsItems.filter((a) => a.readAt === null).map((a) => a.id),
		);

		// Check if there are new and unread alerts
		for (const alert of alertsItems) {
			if (!previousIds.has(alert.id) && unreadIds.has(alert.id)) {
				setFlashSeverity(alert.severity);
				setIsFlashing(true);

				// Clear previous timeout
				if (flashTimeoutRef.current) {
					clearTimeout(flashTimeoutRef.current);
				}

				// 10 saniye sonra yanıp sönmeyi durdur
				flashTimeoutRef.current = setTimeout(() => {
					setIsFlashing(false);
					setFlashSeverity(null);
				}, SIDEBAR_GLOW_DURATION_MS);
				break;
			}
		}

		previousItemsRef.current = currentIds;

		return () => {
			if (flashTimeoutRef.current) {
				clearTimeout(flashTimeoutRef.current);
			}
		};
	}, [alertsItems]);

	// Tüm alert'ler okunduysa glow'u hemen durdur
	useEffect(() => {
		if (unreadCount === 0 && isFlashing) {
			setIsFlashing(false);
			setFlashSeverity(null);
			if (flashTimeoutRef.current) {
				clearTimeout(flashTimeoutRef.current);
				flashTimeoutRef.current = null;
			}
		}
	}, [unreadCount, isFlashing]);

	// Yanıp sönme için border rengi ve animasyon - alert seviyesine göre
	const getBorderColor = () => {
		if (!isFlashing || !flashSeverity) return undefined;
		// Alert seviyesine göre renk döndür
		if (flashSeverity === "critical") return "#ef4444"; // red
		if (flashSeverity === "high") return "#f97316"; // orange
		if (flashSeverity === "medium") return "#eab308"; // yellow
		if (flashSeverity === "low") return "#3b82f6"; // blue
		return "#ef4444"; // default red
	};

	// Sidebar her zaman gösterilir, boş olsa bile (kullanıcıya bilgi vermek için)

	const borderColor = getBorderColor();
	
	return (
		<aside
			className={`fixed right-0 top-[var(--nav-height)] bottom-0 w-80 border-l border-black/15 bg-neutral-50 transition-all duration-300 dark:border-white/15 dark:bg-neutral-950 z-30 ${
				isFlashing ? "animate-pulse" : ""
			}`}
			style={{
				borderLeftWidth: isFlashing ? "4px" : undefined,
				borderLeftColor: borderColor || undefined,
				boxShadow: isFlashing && borderColor 
					? `0 0 30px ${borderColor}60, inset 0 0 20px ${borderColor}20` 
					: undefined,
			}}
		>
			<div className="h-full overflow-y-auto">
				{/* Header with badge */}
				<div className="sticky top-0 z-10 border-b border-neutral-500 bg-neutral-50 px-4 py-3 backdrop-blur-sm bg-opacity-95 dark:border-neutral-500 dark:bg-neutral-950 dark:bg-opacity-95">
					<div className="flex items-center justify-between mb-2">
					<div className="flex items-center gap-2">
						<h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
							Latest Alerts
						</h2>
						{unreadCount > 0 && (
							<span className={`inline-flex items-center justify-center rounded-full px-2 py-0.5 text-xs font-semibold ${
								isFlashing && flashSeverity
									? SEVERITY_CONFIG[flashSeverity]?.className || "bg-blue-200 text-blue-900 ring-1 ring-blue-300/80 dark:ring-0 dark:bg-blue-900/35 dark:text-blue-200"
									: "bg-blue-200 text-blue-900 ring-1 ring-blue-300/80 dark:ring-0 dark:bg-blue-900/35 dark:text-blue-200"
							}`}>
								{unreadCount} unread
							</span>
						)}
					</div>
						<Link
							href="/alerts"
							className="text-sm font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 transition-colors"
						>
							All →
						</Link>
					</div>
					<p className="text-xs text-neutral-500 dark:text-neutral-400">
						Unread alerts only
					</p>
				</div>
				
				{/* Alerts list */}
				<div className="p-4">
					{recentAlerts.length === 0 ? (
						<div className="rounded-lg border border-neutral-500 bg-neutral-50 p-6 text-center dark:border-neutral-500 dark:bg-neutral-950/60">
							<p className="text-sm text-neutral-500 dark:text-neutral-400">
								No unread alerts
							</p>
						</div>
					) : (
						<ul className="space-y-3">
							{recentAlerts.map((alert) => {
								const severityConfig = SEVERITY_CONFIG[alert.severity] ?? {
									label: alert.severity,
									className: "bg-neutral-200 text-neutral-900 dark:bg-neutral-800 dark:text-neutral-200",
									borderColor: "border-neutral-500",
								};
								const contractInfo = getContractInfo(alert);
								const meta = alert.metadata as Record<string, unknown> | null;
								const txHash = meta?.txHash as string | undefined;

								return (
									<li
										key={alert.id}
										className="group rounded-lg border-2 border-neutral-500 bg-neutral-50 p-3 shadow-sm transition-all hover:border-neutral-400 hover:shadow-md dark:border-neutral-500 dark:bg-neutral-950/80 dark:hover:border-neutral-600"
									>
										<div className="mb-2 flex items-center justify-between gap-2">
											<span
												className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${severityConfig.className}`}
											>
												{severityConfig.label}
											</span>
											<span className="text-xs text-neutral-500 dark:text-neutral-400 shrink-0">
												{formatDate(alert.createdAt)}
											</span>
										</div>
										<p className="mb-3 text-sm font-medium text-neutral-700 dark:text-neutral-300 line-clamp-2">
											{alert.message}
										</p>
										{(contractInfo.address || txHash) && (
											<div className="space-y-1.5 border-t border-neutral-500 pt-2 dark:border-neutral-500">
												{contractInfo.address && (
													<div className="flex items-start gap-2 text-xs">
														<span className="font-semibold text-neutral-600 dark:text-neutral-400 shrink-0">
															Contract:
														</span>
														<div className="flex-1 min-w-0" onClick={(e) => e.stopPropagation()}>
															<ContractLabel
																address={contractInfo.address as `0x${string}`}
																name={contractInfo.name}
																symbol={contractInfo.symbol}
															/>
														</div>
													</div>
												)}
												{txHash && (
													<div className="flex items-center gap-2 text-xs">
														<span className="font-semibold text-neutral-600 dark:text-neutral-400 shrink-0">
															Tx:
														</span>
														<a
															href={getExplorerTxUrl(undefined, txHash)}
															target="_blank"
															rel="noreferrer"
															className="font-mono text-blue-600 hover:underline dark:text-blue-400 break-all"
															onClick={(e) => e.stopPropagation()}
														>
															{shortenAddress(txHash as `0x${string}`)}
														</a>
													</div>
												)}
											</div>
										)}
									</li>
								);
							})}
						</ul>
					)}
				</div>
			</div>
		</aside>
	);
}

export function AlertsSidebar() {
	const pathname = usePathname();
	
	// /alerts sayfasında sidebar gösterilmez
	if (pathname === "/alerts") {
		return null;
	}
	
	return <AlertsSidebarContent />;
}
