"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type AlertItem } from "@/lib/api";
import { useAlertStream } from "@/lib/hooks";
import { shortenAddress } from "@/lib/format";
import { ContractLabel } from "@/components/ContractLabel";

const ETHERSCAN_BASE = "https://sepolia.etherscan.io";

const SIDEBAR_GLOW_DURATION_MS = 10_000;

const SEVERITY_CONFIG: Record<
	string,
	{ label: string; className: string; borderColor: string }
> = {
	critical: {
		label: "Kritik",
		className: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-200",
		borderColor: "border-red-500",
	},
	high: {
		label: "Yüksek",
		className: "bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-200",
		borderColor: "border-orange-500",
	},
	medium: {
		label: "Orta",
		className: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-200",
		borderColor: "border-yellow-500",
	},
	low: {
		label: "Bilgi",
		className: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-200",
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

	// Tüm seviyelerdeki son alert'leri göster (en son 10 alert)
	const recentAlerts = alertsItems.slice(0, 10);
	const unreadCount = recentAlerts.filter((a) => a.readAt === null).length;

	// Yeni, okunmamış alert geldiğinde yanıp sönme efekti – her yeni id için tetiklenir
	useEffect(() => {
		const currentIds = new Set(alertsItems.map((a) => a.id));
		const previousIds = previousItemsRef.current;
		const unreadIds = new Set(
			alertsItems.filter((a) => a.readAt === null).map((a) => a.id),
		);

		// Yeni ve okunmamış alert var mı kontrol et
		for (const alert of alertsItems) {
			if (!previousIds.has(alert.id) && unreadIds.has(alert.id)) {
				setFlashSeverity(alert.severity);
				setIsFlashing(true);

				// Önceki timeout'u temizle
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
			className={`fixed right-0 top-[var(--nav-height)] bottom-0 w-80 border-l bg-white dark:border-neutral-800 dark:bg-neutral-900 transition-all duration-300 z-30 ${
				isFlashing ? "animate-pulse" : ""
			}`}
			style={{
				borderLeftWidth: isFlashing ? "4px" : "1px",
				borderLeftColor: borderColor || (isFlashing ? undefined : "rgb(229 231 235)"),
				boxShadow: isFlashing && borderColor 
					? `0 0 30px ${borderColor}60, inset 0 0 20px ${borderColor}20` 
					: undefined,
			}}
		>
			<div className="h-full overflow-y-auto">
				{/* Header with badge */}
				<div className="sticky top-0 z-10 border-b border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900 px-4 py-3 backdrop-blur-sm bg-opacity-95 dark:bg-opacity-95">
					<div className="flex items-center justify-between mb-2">
					<div className="flex items-center gap-2">
						<h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
							Latest Alerts
						</h2>
						{recentAlerts.length > 0 && (
							<span className={`inline-flex items-center justify-center rounded-full px-2 py-0.5 text-xs font-semibold ${
								isFlashing && flashSeverity
									? SEVERITY_CONFIG[flashSeverity]?.className || "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-200"
									: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-200"
							}`}>
								{recentAlerts.length}
							</span>
						)}
						{unreadCount > 0 && (
							<span className="inline-flex items-center justify-center rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700 dark:bg-red-900/30 dark:text-red-300">
								{unreadCount} yeni
							</span>
						)}
					</div>
						<Link
							href="/alerts"
							className="text-sm font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 transition-colors"
						>
							Tümü →
						</Link>
					</div>
					<p className="text-xs text-neutral-500 dark:text-neutral-400">
						Son 10 alert (tüm seviyeler)
					</p>
				</div>
				
				{/* Alerts list */}
				<div className="p-4">
					{recentAlerts.length === 0 ? (
						<div className="rounded-lg border border-neutral-200 bg-neutral-50 p-6 text-center dark:border-neutral-700 dark:bg-neutral-800/50">
							<p className="text-sm text-neutral-500 dark:text-neutral-400">
								Henüz alert yok
							</p>
						</div>
					) : (
						<ul className="space-y-3">
							{recentAlerts.map((alert) => {
								const severityConfig = SEVERITY_CONFIG[alert.severity] ?? {
									label: alert.severity,
									className: "bg-neutral-100 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200",
									borderColor: "border-neutral-500",
								};
								const contractInfo = getContractInfo(alert);
								const meta = alert.metadata as Record<string, unknown> | null;
								const txHash = meta?.txHash as string | undefined;

								return (
									<li
										key={alert.id}
										className="group rounded-lg border-2 border-neutral-200 bg-white p-3 shadow-sm transition-all hover:border-neutral-300 hover:shadow-md dark:border-neutral-700 dark:bg-neutral-800/80 dark:hover:border-neutral-600"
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
											<div className="space-y-1.5 border-t border-neutral-200 pt-2 dark:border-neutral-700">
												{contractInfo.address && (
													<div className="flex items-start gap-2 text-xs">
														<span className="font-semibold text-neutral-600 dark:text-neutral-400 shrink-0">
															Kontrat:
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
															href={`${ETHERSCAN_BASE}/tx/${txHash}`}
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
