"use client";

import { useState, useEffect } from "react";
import { shortenAddress } from "@/lib/format";
import { type ParsedEvent } from "@/lib/events";
import { triggerGapBackfill, triggerStatsBackfill, triggerIncrementalBackfill, type IncrementalBackfillResponse } from "@/lib/api";
import { useEventStats, useEventStream } from "@/lib/hooks";

const BACKFILL_STORAGE_KEY = "incremental_backfill_state";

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
	const [filterType, setFilterType] = useState<string>("all");
	const [filterAddress, setFilterAddress] = useState<string>("");
	const [filterFromBlock, setFilterFromBlock] = useState<string>("");
	const [filterToBlock, setFilterToBlock] = useState<string>("");
	const [filterFromDate, setFilterFromDate] = useState<string>("");
	const [filterToDate, setFilterToDate] = useState<string>("");
	const [filterTxHash, setFilterTxHash] = useState<string>("");
	const [filterTokenId, setFilterTokenId] = useState<string>("");
	const [filterUser, setFilterUser] = useState<string>("");
	const [showAdvanced, setShowAdvanced] = useState(false);
	const [gapBackfillLoading, setGapBackfillLoading] = useState(false);
	const [gapBackfillError, setGapBackfillError] = useState<string | null>(null);
	const [statsBackfillLoading, setStatsBackfillLoading] = useState(false);
	const [statsBackfillError, setStatsBackfillError] = useState<string | null>(null);
	const [incrementalBackfillLoading, setIncrementalBackfillLoading] = useState(false);
	const [incrementalBackfillError, setIncrementalBackfillError] = useState<string | null>(null);
	const [incrementalBackfillProgress, setIncrementalBackfillProgress] = useState<{
		fromBlock: number;
		toBlock: number;
		currentBlock: number;
		added: number;
		total: number;
		targetBlock?: number;
	} | null>(null);

	// Sayfa yüklendiğinde localStorage'dan backfill state'ini kontrol et
	useEffect(() => {
		if (typeof window === "undefined") return;

		// Error state'ini temizle (sayfa yenilendiğinde veya geri dönüldüğünde)
		setIncrementalBackfillError(null);

		const savedState = localStorage.getItem(BACKFILL_STORAGE_KEY);
		if (savedState) {
			try {
				const state = JSON.parse(savedState);
				if (state.loading && state.nextFromBlock !== null && state.nextFromBlock !== undefined) {
					// Devam eden bir backfill var, devam ettir
					setIncrementalBackfillLoading(true);
					setIncrementalBackfillProgress({
						fromBlock: state.fromBlock || 0,
						toBlock: state.toBlock || 0,
						currentBlock: state.currentBlock || 0,
						added: state.added || 0,
						total: state.total || 0,
						targetBlock: state.targetBlock,
					});
					// Otomatik olarak devam ettir (async wrapper)
					handleIncrementalBackfillContinue(state.nextFromBlock, state.added || 0, state.total || 0).catch((err) => {
						console.error("[events] Failed to continue backfill:", err);
						setIncrementalBackfillLoading(false);
						setIncrementalBackfillError("Sayfa yenilendi, devam ederken hata oluştu");
						localStorage.removeItem(BACKFILL_STORAGE_KEY);
					});
				} else {
					// Loading false ama progress varsa, sadece progress'i göster (tamamlanmış)
					if (state.fromBlock !== undefined || state.toBlock !== undefined) {
						setIncrementalBackfillProgress({
							fromBlock: state.fromBlock || 0,
							toBlock: state.toBlock || 0,
							currentBlock: state.currentBlock || state.toBlock || 0,
							added: state.added || 0,
							total: state.total || 0,
							targetBlock: state.targetBlock,
						});
						// Birkaç saniye sonra temizle
						setTimeout(() => {
							setIncrementalBackfillProgress(null);
							localStorage.removeItem(BACKFILL_STORAGE_KEY);
						}, 5000);
					}
				}
			} catch (e) {
				console.error("[events] Failed to restore backfill state:", e);
				localStorage.removeItem(BACKFILL_STORAGE_KEY);
			}
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []); // Sadece mount'ta çalışmalı

	// Backfill state'ini localStorage'a kaydet
	const saveBackfillState = (state: {
		loading: boolean;
		nextFromBlock: number | null;
		fromBlock?: number;
		toBlock?: number;
		currentBlock?: number;
		added?: number;
		total?: number;
		targetBlock?: number;
	}) => {
		if (typeof window === "undefined") return;
		if (state.loading) {
			localStorage.setItem(BACKFILL_STORAGE_KEY, JSON.stringify(state));
		} else {
			localStorage.removeItem(BACKFILL_STORAGE_KEY);
		}
	};

	const { data: stats, isLoading: statsLoading, refetch: refetchStats } = useEventStats({
		address: filterAddress.trim() || undefined,
	});

	const {
		events,
		loading,
		error,
		connected,
		useSSE,
		fetchEvents,
	} = useEventStream({
		filterType,
		filterAddress,
		filterFromBlock:
			filterFromBlock && !isNaN(parseInt(filterFromBlock, 10))
				? parseInt(filterFromBlock, 10)
				: undefined,
		filterToBlock:
			filterToBlock && !isNaN(parseInt(filterToBlock, 10))
				? parseInt(filterToBlock, 10)
				: undefined,
		filterFromDate: filterFromDate || undefined,
		filterToDate: filterToDate || undefined,
		filterTxHash: filterTxHash || undefined,
		filterTokenId: filterTokenId || undefined,
		filterUser: filterUser || undefined,
		pollingIntervalMs: 5000,
		onNewEvent: refetchStats,
	});

	const handleIncrementalBackfillContinue = async (
		startFromBlock: number | undefined,
		initialAdded: number = 0,
		initialProcessed: number = 0,
	) => {
		setIncrementalBackfillError(null);
		setIncrementalBackfillLoading(true);
		
		let nextFromBlock: number | undefined = startFromBlock;
		let totalAdded = initialAdded;
		let totalProcessed = initialProcessed;
		let lastResult: IncrementalBackfillResponse | null = null;
		
		try {
			// Chunk'ları işle
			let result: IncrementalBackfillResponse;
			
			do {
				result = await triggerIncrementalBackfill({
					fromBlock: nextFromBlock,
					maxBlocks: 1000, // Her chunk'ta 1000 blok işle
				});
				
				lastResult = result;
				totalAdded += result.added;
				totalProcessed += result.processedBlocks;
				
				// Progress'i güncelle
				const progress = {
					fromBlock: result.fromBlock,
					toBlock: result.toBlock,
					currentBlock: result.toBlock,
					added: totalAdded,
					total: totalProcessed,
					targetBlock: result.targetBlock,
				};
				setIncrementalBackfillProgress(progress);
				
				// State'i localStorage'a kaydet
				saveBackfillState({
					loading: result.hasMore,
					nextFromBlock: result.nextFromBlock,
					fromBlock: result.fromBlock,
					toBlock: result.toBlock,
					currentBlock: result.toBlock,
					added: totalAdded,
					total: totalProcessed,
					targetBlock: result.targetBlock,
				});
				
				// Event'leri yenile (her chunk'tan sonra)
				await fetchEvents();
				
				// Eğer daha fazla varsa devam et
				if (result.hasMore && result.nextFromBlock !== null) {
					nextFromBlock = result.nextFromBlock;
					// Rate limit için kısa bir bekleme
					await new Promise((resolve) => setTimeout(resolve, 500));
				} else {
					break;
				}
			} while (result.hasMore);
			
			// İstatistikleri yenile
			refetchStats();
			
			// Başarı - state'i temizle
			if (lastResult) {
				setIncrementalBackfillProgress({
					fromBlock: lastResult.fromBlock,
					toBlock: lastResult.toBlock,
					currentBlock: lastResult.toBlock,
					added: totalAdded,
					total: totalProcessed,
					targetBlock: lastResult.targetBlock,
				});
			}
			saveBackfillState({ loading: false, nextFromBlock: null });
		} catch (err) {
			const errorMessage = (typeof err === "object" && err !== null && "message" in err 
				? String((err as Error).message) 
				: "Failed to load history incrementally");
			
			// 429 hatası durumunda state'i koru (tekrar denemek için)
			// Ancak error'ı localStorage'a kaydetme, sadece loading state'ini koru
			if (errorMessage.includes("429") || errorMessage.includes("rate limit") || errorMessage.includes("already in progress")) {
				// Rate limit veya lock hatası durumunda state'i koru, ama error'ı kaydetme
				saveBackfillState({
					loading: true,
					nextFromBlock: nextFromBlock ?? null,
					added: totalAdded,
					total: totalProcessed,
					fromBlock: lastResult?.fromBlock,
					toBlock: lastResult?.toBlock,
					currentBlock: lastResult?.toBlock,
					targetBlock: lastResult?.targetBlock,
				});
			} else {
				// Diğer hatalar için state'i temizle
				saveBackfillState({ loading: false, nextFromBlock: null });
			}
			
			setIncrementalBackfillError(errorMessage);
			console.error("[events] Incremental backfill error:", err);
		} finally {
			setIncrementalBackfillLoading(false);
			// Progress'i birkaç saniye sonra temizle (sadece tamamlandıysa)
			if (!incrementalBackfillError) {
				setTimeout(() => {
					setIncrementalBackfillProgress(null);
				}, 5000);
			}
		}
	};

	const handleIncrementalBackfill = async () => {
		// Eğer zaten devam eden bir backfill varsa, devam ettir
		const savedState = localStorage.getItem(BACKFILL_STORAGE_KEY);
		if (savedState) {
			try {
				const state = JSON.parse(savedState);
				if (state.loading && state.nextFromBlock !== null) {
					await handleIncrementalBackfillContinue(
						state.nextFromBlock,
						state.added || 0,
						state.total || 0,
					);
					return;
				}
			} catch (e) {
				console.error("[events] Failed to parse saved state:", e);
			}
		}
		
		// Yeni backfill başlat
		await handleIncrementalBackfillContinue(undefined, 0, 0);
	};

	const handleGapBackfill = async () => {
		setGapBackfillError(null);
		setGapBackfillLoading(true);
		try {
			const data = await triggerGapBackfill();
			if (data.success) {
				await fetchEvents();
				refetchStats();
			} else {
				throw new Error(data.error || "Gap backfill failed");
			}
		} catch (err) {
			setGapBackfillError(
				(typeof err === "object" && err !== null && "message" in err ? String((err as Error).message) : "Failed to fill gap"),
			);
			console.error("[events] Gap backfill error:", err);
		} finally {
			setGapBackfillLoading(false);
		}
	};

	const handleClearFilters = () => {
		setFilterType("all");
		setFilterAddress("");
		setFilterFromBlock("");
		setFilterToBlock("");
		setFilterFromDate("");
		setFilterToDate("");
		setFilterTxHash("");
		setFilterTokenId("");
		setFilterUser("");
	};

	const handleStatsBackfill = async () => {
		setStatsBackfillError(null);
		setStatsBackfillLoading(true);
		try {
			await triggerStatsBackfill();
			refetchStats();
		} catch (err) {
			setStatsBackfillError(
				(typeof err === "object" && err !== null && "message" in err ? String((err as Error).message) : "Stats backfill failed"),
			);
			console.error("[events] Stats backfill error:", err);
		} finally {
			setStatsBackfillLoading(false);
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
				<div className="flex items-center justify-between">
					<div>
						<div className="text-sm text-neutral-500 dark:text-neutral-400">
							ArtSenseV2 • Event Feed • Sepolia
						</div>
						<h1 className="mt-2 text-3xl font-semibold">Events</h1>
					</div>
					{connected ? (
						<span className="flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
							<span className="h-2 w-2 rounded-full bg-emerald-500" />
							Real-time (SSE)
						</span>
					) : !useSSE ? (
						<span className="rounded-full bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
							Polling (5s)
						</span>
					) : null}
				</div>
			</header>

			{/* Incremental Backfill Progress Banner - Sayfanın üst kısmında kalıcı gösterim */}
			{(incrementalBackfillLoading || incrementalBackfillProgress || incrementalBackfillError) && (
				<div className={`mb-6 rounded-xl border p-4 ${
					incrementalBackfillError 
						? "border-red-500 bg-red-50 dark:border-red-600 dark:bg-red-950/40"
						: "border-emerald-500 bg-emerald-50 dark:border-emerald-600 dark:bg-emerald-950/40"
				}`}>
					<div className="flex items-start justify-between gap-4">
						<div className="flex items-start gap-3 flex-1">
							{incrementalBackfillLoading && (
								<div className="mt-0.5 h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent dark:border-emerald-400" />
							)}
							<div className="flex-1">
								<div className={`font-semibold ${
									incrementalBackfillError
										? "text-red-900 dark:text-red-100"
										: "text-emerald-900 dark:text-emerald-100"
								}`}>
									{incrementalBackfillError 
										? "Geçmiş yükleme hatası" 
										: incrementalBackfillLoading 
											? "Geçmiş yükleniyor..." 
											: "Geçmiş yükleme tamamlandı"}
								</div>
								{incrementalBackfillProgress && !incrementalBackfillError && (
									<div className="mt-1 text-sm text-emerald-700 dark:text-emerald-300">
										Block {incrementalBackfillProgress.currentBlock.toLocaleString()} → {incrementalBackfillProgress.fromBlock.toLocaleString()}
										{incrementalBackfillProgress.targetBlock && (
											<span> (hedef: {incrementalBackfillProgress.targetBlock.toLocaleString()})</span>
										)}
										{" • "}
										{incrementalBackfillProgress.added.toLocaleString()} event eklendi
										{incrementalBackfillProgress.total > 0 && (
											<span> ({incrementalBackfillProgress.total.toLocaleString()} blok işlendi)</span>
										)}
									</div>
								)}
								{incrementalBackfillError && (
									<div className="mt-1 text-sm text-red-700 dark:text-red-300">
										{incrementalBackfillError}
										{incrementalBackfillProgress && (
											<span className="ml-2">
												• {incrementalBackfillProgress.added.toLocaleString()} event eklendi
											</span>
										)}
									</div>
								)}
							</div>
						</div>
						{incrementalBackfillError && (
							<button
								onClick={() => {
									setIncrementalBackfillError(null);
									if (incrementalBackfillProgress) {
										const savedState = localStorage.getItem(BACKFILL_STORAGE_KEY);
										if (savedState) {
											try {
												const state = JSON.parse(savedState);
												if (state.nextFromBlock !== null) {
													handleIncrementalBackfillContinue(state.nextFromBlock, state.added || 0, state.total || 0);
												}
											} catch (e) {
												console.error("[events] Failed to retry:", e);
											}
										}
									}
								}}
								className="shrink-0 rounded-full border border-red-600 bg-red-100 px-3 py-1.5 text-xs font-medium text-red-700 transition-colors hover:bg-red-200 dark:border-red-500 dark:bg-red-900/50 dark:text-red-300 dark:hover:bg-red-900/70"
							>
								Tekrar Dene
							</button>
						)}
					</div>
				</div>
			)}

			{/* Stats summary */}
			{!statsLoading && stats && (
				<div className="mb-6 rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-950">
					<div className="mb-2 flex items-center justify-between">
						<h2 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
							Event İstatistikleri
						</h2>
						<button
							onClick={handleStatsBackfill}
							disabled={statsBackfillLoading}
							className="rounded-full border border-amber-500 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-700 transition-colors hover:bg-amber-100 disabled:opacity-50 dark:border-amber-600 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-900/50"
							title="Mevcut event'lerden EventStats tablosunu doldur"
						>
							{statsBackfillLoading ? "Yükleniyor…" : "Stats Backfill"}
						</button>
					</div>
					{statsBackfillError && (
						<p className="mb-2 text-xs text-red-600 dark:text-red-400">
							{statsBackfillError}
						</p>
					)}
					<div className="flex flex-wrap gap-4 text-sm">
						<span className="rounded-full bg-neutral-100 px-3 py-1 dark:bg-neutral-800">
							Toplam: <b>{stats.total}</b>
						</span>
						{Object.entries(stats.byType).map(([type, count]) => (
							<span
								key={type}
								className="rounded-full bg-blue-50 px-3 py-1 dark:bg-blue-950/40"
							>
								{formatEventType(type)}: <b>{count}</b>
							</span>
						))}
					</div>
					{Object.keys(stats.byType).length === 0 && stats.total === 0 && (
						<p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">
							Henüz istatistik yok. Event eklendikçe veya &quot;Stats Backfill&quot;
							ile mevcut event'lerden oluşturulur.
						</p>
					)}
				</div>
			)}

			{/* Backfill + Filter */}
			<div className="mb-6 space-y-4">
				<div className="flex flex-wrap items-center gap-2">
					<input
						type="text"
						placeholder="Kontrat adresi"
						value={filterAddress}
						onChange={(e) => setFilterAddress(e.target.value)}
						className="rounded-full border border-neutral-200 bg-white px-4 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-200 w-64"
					/>
					<button
						type="button"
						onClick={() => setShowAdvanced(!showAdvanced)}
						className="rounded-full border border-neutral-200 bg-white px-4 py-2 text-sm text-neutral-600 transition-colors hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-400 dark:hover:bg-neutral-900"
					>
						{showAdvanced ? "Gelişmiş filtreleri gizle" : "Gelişmiş filtreler"}
					</button>
					<button
						type="button"
						onClick={handleClearFilters}
						className="rounded-full border border-neutral-300 bg-neutral-100 px-4 py-2 text-sm text-neutral-600 transition-colors hover:bg-neutral-200 dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-400 dark:hover:bg-neutral-700"
						title="Tüm filtreleri temizle"
					>
						Filtreleri sıfırla
					</button>
				<button
					onClick={handleIncrementalBackfill}
					disabled={incrementalBackfillLoading}
					className="rounded-full border border-emerald-500 bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-700 transition-colors hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/50"
					title="Rate limit'lere takılmadan peyderpey tüm geçmişi yükle"
				>
					{incrementalBackfillLoading ? "Yükleniyor…" : "Tüm geçmişi yükle"}
				</button>
				<button
					onClick={handleGapBackfill}
					disabled={gapBackfillLoading}
					className="rounded-full border border-blue-500 bg-blue-50 px-4 py-2 text-sm font-medium text-blue-700 transition-colors hover:bg-blue-100 disabled:opacity-50 dark:border-blue-600 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-900/50"
					title="Eksik event'leri doldur (DB'deki son block'tan güncel block'a kadar)"
				>
					{gapBackfillLoading ? "Yükleniyor…" : "Gap Backfill"}
				</button>
				{gapBackfillError && (
					<span className="text-sm text-red-600 dark:text-red-400">
						{gapBackfillError}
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

				{showAdvanced && (
					<div className="flex flex-wrap items-center gap-3 rounded-xl border border-neutral-200 bg-neutral-50/50 p-4 dark:border-neutral-800 dark:bg-neutral-900/30">
						<div className="flex items-center gap-2">
							<label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
								Block:
							</label>
							<input
								type="number"
								placeholder="From"
								value={filterFromBlock}
								onChange={(e) => setFilterFromBlock(e.target.value)}
								className="w-28 rounded border border-neutral-200 bg-white px-2 py-1.5 text-sm dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-200"
							/>
							<span className="text-neutral-400">–</span>
							<input
								type="number"
								placeholder="To"
								value={filterToBlock}
								onChange={(e) => setFilterToBlock(e.target.value)}
								className="w-28 rounded border border-neutral-200 bg-white px-2 py-1.5 text-sm dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-200"
							/>
						</div>
						<div className="flex items-center gap-2">
							<label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
								Tarih:
							</label>
							<input
								type="date"
								value={filterFromDate}
								onChange={(e) => setFilterFromDate(e.target.value)}
								className="rounded border border-neutral-200 bg-white px-2 py-1.5 text-sm dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-200"
							/>
							<span className="text-neutral-400">–</span>
							<input
								type="date"
								value={filterToDate}
								onChange={(e) => setFilterToDate(e.target.value)}
								className="rounded border border-neutral-200 bg-white px-2 py-1.5 text-sm dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-200"
							/>
						</div>
						<input
							type="text"
							placeholder="Tx hash"
							value={filterTxHash}
							onChange={(e) => setFilterTxHash(e.target.value)}
							className="w-56 rounded border border-neutral-200 bg-white px-2 py-1.5 text-sm font-mono dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-200"
						/>
						<input
							type="text"
							placeholder="Token ID"
							value={filterTokenId}
							onChange={(e) => setFilterTokenId(e.target.value)}
							className="w-24 rounded border border-neutral-200 bg-white px-2 py-1.5 text-sm dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-200"
						/>
						<input
							type="text"
							placeholder="User adresi (args: buyer, to, from, owner)"
							value={filterUser}
							onChange={(e) => setFilterUser(e.target.value)}
							className="w-72 rounded border border-neutral-200 bg-white px-2 py-1.5 text-sm font-mono dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-200"
						/>
					</div>
				)}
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
