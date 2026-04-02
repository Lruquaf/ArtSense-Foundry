"use client";

import { useState, useMemo, useEffect } from "react";
import { useEventStats, useEventStream } from "@/lib/hooks";
import { EventGroups } from "./EventGroups";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";
import { getNetworkByChainId } from "@/lib/config/network";
import { SAFE_CONFIG } from "@/lib/safe/config";
import { ContractLabel } from "@/components/ContractLabel";
import { formatEventType, shortenAddress } from "@/lib/format";

// Tüm 23 event tipi, kategorilere göre gruplandırılmış
const EVENT_TYPE_GROUPS = [
	{
		label: "Finansal",
		types: ["Purchased", "Refunded", "ProceedsPaid", "Withdraw", "Deposit"],
	},
	{
		label: "Mint / Transfer",
		types: ["OwnerMinted", "Transfer"],
	},
	{
		label: "Configuration",
		types: [
			"SaleEnabledUpdated",
			"MaxPerWalletUpdated",
			"PaymentTokenUpdated",
			"SaleQuantitiesUpdated",
			"SalePricesUpdated",
			"RefundParamsUpdated",
			"DueDateUpdated",
			"AuctionProceedsPerTokenUpdated",
			"WalletLimitExclusionUpdated",
		],
	},
	{
		label: "Kontrat Metadata",
		types: ["TokenURIsUpdated", "ContractURIUpdated"],
	},
	{
		label: "Ownership / Access",
		types: ["OwnershipTransferred", "RoleGranted", "RoleRevoked", "RoleAdminChanged"],
	},
] as const;

export default function EventsPage() {
	const { selectedContract } = useSelectedContract();
	const expectedNetwork = getNetworkByChainId(SAFE_CONFIG.CHAIN_ID);

	const [filterAllContracts, setFilterAllContracts] = useState(false);
	const filterAddress = filterAllContracts ? "" : (selectedContract?.address?.toLowerCase() ?? "");

	// Reset "all contracts" mode when selected contract changes
	useEffect(() => {
		setFilterAllContracts(false);
	}, [selectedContract?.address]);

	const [filterType, setFilterType] = useState<string>("all");
	const [filterFromBlock, setFilterFromBlock] = useState<string>("");
	const [filterToBlock, setFilterToBlock] = useState<string>("");
	const [filterFromDate, setFilterFromDate] = useState<string>("");
	const [filterToDate, setFilterToDate] = useState<string>("");
	const [filterTxHash, setFilterTxHash] = useState<string>("");
	const [filterTokenId, setFilterTokenId] = useState<string>("");
	const [filterUser, setFilterUser] = useState<string>("");
	const [showAdvanced, setShowAdvanced] = useState(false);

	const { data: stats, isLoading: statsLoading, refetch: refetchStats } = useEventStats({
		address: filterAddress.trim() || undefined,
		fromDate: filterFromDate || undefined,
		toDate: filterToDate || undefined,
		type: filterType !== "all" ? filterType : undefined,
	});

	const {
		events,
		loading,
		loadingMore,
		error,
		connected,
		useSSE,
		fetchEvents,
		loadMore,
		totalEvents,
		hasMore,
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

	// Stats totalden ArtSenseCreated hariç tutulan gerçek toplam
	const displayTotal = useMemo(() => {
		if (!stats) return 0;
		return Object.entries(stats.byType)
			.filter(([type]) => type !== "ArtSenseCreated")
			.reduce((sum, [, count]) => sum + count, 0);
	}, [stats]);

	const handleClearFilters = () => {
		setFilterType("all");
		setFilterAllContracts(false);
		setFilterFromBlock("");
		setFilterToBlock("");
		setFilterFromDate("");
		setFilterToDate("");
		setFilterTxHash("");
		setFilterTokenId("");
		setFilterUser("");
	};

	const hasAdvancedFilters =
		filterFromBlock || filterToBlock || filterFromDate || filterToDate ||
		filterTxHash || filterTokenId || filterUser;

	const hasActiveFilters =
		filterType !== "all" || filterAllContracts || !!hasAdvancedFilters;

	const inputCls =
		"rounded-md border border-neutral-500 bg-neutral-100 px-2.5 py-1.5 text-sm dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-blue-500/40";

	return (
		<main className="mx-auto max-w-6xl px-4 py-10">
			{/* Header */}
			<header className="mb-5">
				<div className="flex items-center justify-between">
					<div>
						<div className="flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400">
							<span>ArtSenseV3 • Event Feed • {expectedNetwork.label}</span>
							{selectedContract && !filterAllContracts && (
								<ContractLabel
									address={selectedContract.address}
									name={selectedContract.name}
									symbol={selectedContract.symbol}
									compact
								/>
							)}
						</div>
						<h1 className="mt-1.5 text-3xl font-semibold">Events</h1>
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

			{/* ─── Filtre Barı ─── */}
			<div className="mb-5 space-y-3">

				{/* Ana filtre satırı — compact */}
				<div className="flex flex-wrap items-center gap-2">

					{/* Kontrat toggle */}
					<div className="flex overflow-hidden rounded-md border border-neutral-500 text-sm dark:border-neutral-500">
						<button
							type="button"
							onClick={() => setFilterAllContracts(false)}
							title={selectedContract?.address}
							className={`px-3 py-1.5 transition-colors ${
								!filterAllContracts
									? "bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300"
									: "bg-neutral-100 text-neutral-600 hover:bg-neutral-200 dark:bg-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-900"
							}`}
						>
							{selectedContract
								? `${selectedContract.symbol ?? selectedContract.name}`
								: "Selected"}
						</button>
						<button
							type="button"
							onClick={() => setFilterAllContracts(true)}
							className={`border-l border-neutral-500 px-3 py-1.5 transition-colors dark:border-neutral-500 ${
								filterAllContracts
									? "bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300"
									: "bg-neutral-100 text-neutral-600 hover:bg-neutral-200 dark:bg-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-900"
							}`}
						>
							All
						</button>
					</div>

					{/* Divider */}
					<span className="h-5 w-px bg-neutral-100 dark:bg-neutral-700" />

					{/* Event tipi — select dropdown (tüm 23 tip) */}
					<select
						value={filterType}
						onChange={(e) => setFilterType(e.target.value)}
						className={`${inputCls} cursor-pointer pr-7`}
					>
						<option value="all">All Events</option>
						{EVENT_TYPE_GROUPS.map((group) => (
							<optgroup key={group.label} label={group.label}>
								{group.types.map((type) => (
									<option key={type} value={type}>
										{formatEventType(type)}
									</option>
								))}
							</optgroup>
						))}
					</select>

					{/* Gelişmiş filtreler toggle */}
					<button
						type="button"
						onClick={() => setShowAdvanced((v) => !v)}
						className={`flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm transition-colors ${
							hasAdvancedFilters
								? "border-blue-400 bg-blue-50 text-blue-700 dark:border-blue-600 dark:bg-blue-950/40 dark:text-blue-300"
								: "border-neutral-500 bg-neutral-100 text-neutral-600 hover:bg-neutral-200 dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-900"
						}`}
					>
						<svg
							className={`h-3.5 w-3.5 transition-transform ${showAdvanced ? "rotate-180" : ""}`}
							fill="none"
							viewBox="0 0 24 24"
							stroke="currentColor"
							strokeWidth={2.5}
						>
							<path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
						</svg>
						Filtreler
						{hasAdvancedFilters && (
							<span className="ml-0.5 h-1.5 w-1.5 rounded-full bg-blue-500" />
						)}
					</button>

					{/* Reset — sadece aktif filtre varsa */}
					{hasActiveFilters && (
						<button
							type="button"
							onClick={handleClearFilters}
							className="flex items-center gap-1 rounded-md border border-neutral-500 bg-neutral-100 px-3 py-1.5 text-sm text-neutral-500 transition-colors hover:border-neutral-300 hover:text-neutral-700 dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-200"
						>
							<svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
								<path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
							</svg>
							Reset
						</button>
					)}

					{/* Aktif filtre özet chip'leri */}
					{filterType !== "all" && (
						<span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-medium text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">
							{formatEventType(filterType)}
						</span>
					)}
					{filterTxHash && (
						<span className="rounded-full bg-neutral-100 px-2.5 py-0.5 font-mono text-xs text-neutral-600 dark:bg-neutral-900 dark:text-neutral-300">
							Tx: {shortenAddress(filterTxHash, 4, 4)}
						</span>
					)}
					{filterTokenId && (
						<span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs text-neutral-600 dark:bg-neutral-900 dark:text-neutral-300">
							Token #{filterTokenId}
						</span>
					)}
					{filterUser && (
						<span className="rounded-full bg-neutral-100 px-2.5 py-0.5 font-mono text-xs text-neutral-600 dark:bg-neutral-900 dark:text-neutral-300">
							{shortenAddress(filterUser, 4, 4)}
						</span>
					)}
				</div>

				{/* Gelişmiş filtreler paneli */}
				{showAdvanced && (
					<div className="grid grid-cols-1 gap-3 rounded-xl border border-neutral-500 bg-neutral-50/50 p-4 dark:border-neutral-500 dark:bg-neutral-900/30 sm:grid-cols-2 lg:grid-cols-3">
						{/* Blok aralığı */}
						<div className="flex flex-col gap-1">
							<label className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
								Block Range
							</label>
							<div className="flex items-center gap-1.5">
								<input
									type="number"
									placeholder="Start"
									value={filterFromBlock}
									onChange={(e) => setFilterFromBlock(e.target.value)}
									className={`${inputCls} w-full`}
								/>
								<span className="shrink-0 text-neutral-400">–</span>
								<input
									type="number"
									placeholder="End"
									value={filterToBlock}
									onChange={(e) => setFilterToBlock(e.target.value)}
									className={`${inputCls} w-full`}
								/>
							</div>
						</div>

						{/* Tarih aralığı */}
						<div className="flex flex-col gap-1">
							<label className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
								Date Range
							</label>
							<div className="flex items-center gap-1.5">
								<input
									type="date"
									value={filterFromDate}
									onChange={(e) => setFilterFromDate(e.target.value)}
									className={`${inputCls} w-full`}
								/>
								<span className="shrink-0 text-neutral-400">–</span>
								<input
									type="date"
									value={filterToDate}
									onChange={(e) => setFilterToDate(e.target.value)}
									className={`${inputCls} w-full`}
								/>
							</div>
						</div>

						{/* Tx Hash */}
						<div className="flex flex-col gap-1">
							<label className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
								Transaction Hash
							</label>
							<input
								type="text"
								placeholder="0x..."
								value={filterTxHash}
								onChange={(e) => setFilterTxHash(e.target.value)}
								className={`${inputCls} font-mono`}
							/>
						</div>

						{/* Token ID */}
						<div className="flex flex-col gap-1">
							<label className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
								Token ID
							</label>
							<input
								type="text"
								placeholder="e.g. 42"
								value={filterTokenId}
								onChange={(e) => setFilterTokenId(e.target.value)}
								className={inputCls}
							/>
						</div>

						{/* User address */}
						<div className="flex flex-col gap-1 sm:col-span-2">
							<label className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
								Adres Ara
								<span className="ml-1 font-normal text-neutral-400">(buyer, to, from, owner)</span>
							</label>
							<input
								type="text"
								placeholder="0x..."
								value={filterUser}
								onChange={(e) => setFilterUser(e.target.value)}
								className={`${inputCls} font-mono`}
							/>
						</div>
					</div>
				)}
			</div>

			{/* Stats — aktif filtrelere göre dinamik */}
			{statsLoading && (
				<div className="mb-5 animate-pulse rounded-xl bg-neutral-100 p-4 dark:bg-neutral-900">
					<div className="h-4 w-40 rounded bg-neutral-300 dark:bg-neutral-700" />
				</div>
			)}
			{!statsLoading && stats && (
				<div className="mb-5 rounded-xl border border-neutral-500 bg-neutral-100 p-4 dark:border-neutral-500 dark:bg-neutral-900">
					<div className="mb-2 flex items-center justify-between gap-2">
						<h2 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
							Statistics
						</h2>
						{(filterType !== "all" || filterFromDate || filterToDate) && (
							<span className="flex items-center gap-1 text-xs text-neutral-400 dark:text-neutral-500">
								{filterType !== "all" && (
									<span className="rounded-full bg-blue-50 px-2 py-0.5 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400">
										{formatEventType(filterType)}
									</span>
								)}
								{filterFromDate && <span>{filterFromDate}</span>}
								{filterFromDate && filterToDate && <span>–</span>}
								{filterToDate && <span>{filterToDate}</span>}
							</span>
						)}
					</div>
					<div className="flex flex-wrap gap-2 text-sm">
						<span className="rounded-full bg-neutral-100 px-3 py-1 font-medium dark:bg-neutral-900">
							Toplam: <b>{displayTotal.toLocaleString()}</b>
						</span>
						{Object.entries(stats.byType)
							.filter(([type]) => type !== "ArtSenseCreated")
							.sort(([, a], [, b]) => b - a)
							.map(([type, count]) => (
								<button
									key={type}
									type="button"
									onClick={() => setFilterType(type === filterType ? "all" : type)}
									className={`rounded-full px-3 py-1 text-xs transition-colors ${
										filterType === type
											? "bg-blue-100 font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
											: "bg-blue-50 text-blue-600 hover:bg-blue-100 dark:bg-blue-950/30 dark:text-blue-400 dark:hover:bg-blue-950/50"
									}`}
								>
									{formatEventType(type)}: <b>{count}</b>
								</button>
							))}
					</div>
					{displayTotal === 0 && (
						<p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">
							No statistics for these filters yet.
						</p>
					)}
				</div>
			)}

			{/* Hata */}
			{error && (
				<div className="mb-5 rounded-xl border border-red-500 bg-red-50 p-4 text-red-800 dark:bg-red-950/30 dark:text-red-200">
					<p className="font-semibold">Connection Error</p>
					<p className="text-sm">{error}</p>
					<button
						type="button"
						onClick={() => fetchEvents()}
						className="mt-2 rounded border border-red-300 px-3 py-1 text-xs transition-colors hover:bg-red-100 dark:border-red-700 dark:hover:bg-red-900/30"
					>
						Retry
					</button>
				</div>
			)}

			{/* Loading */}
			{loading && events.length === 0 && (
				<div className="space-y-3">
					{Array.from({ length: 5 }).map((_, i) => (
						<div
							key={i}
							className="animate-pulse rounded-xl bg-neutral-200/60 p-6 dark:bg-neutral-800/60"
						>
							<div className="h-4 w-1/4 rounded bg-neutral-300 dark:bg-neutral-700" />
						</div>
					))}
				</div>
			)}

			{/* Boş durum */}
			{!loading && events.length === 0 && !error && (
				<div className="rounded-xl border border-neutral-500 bg-neutral-100 p-8 text-center dark:border-neutral-500 dark:bg-neutral-900">
					<p className="text-neutral-500 dark:text-neutral-400">
						{hasActiveFilters
							? "No events match these filters."
							: "No events yet. Events will appear here as they are emitted from the contract."}
					</p>
				</div>
			)}

			{/* Event listesi */}
			{events.length > 0 && <EventGroups events={events} />}

			{/* Pagination */}
			{events.length > 0 && (
				<div className="mt-6 flex flex-col items-center gap-3">
					<p className="text-sm text-neutral-500 dark:text-neutral-400">
						{events.length.toLocaleString()}
						{totalEvents > 0 && ` / ${totalEvents.toLocaleString()}`} events shown
					</p>
					{hasMore && (
						<button
							type="button"
							onClick={loadMore}
							disabled={loadingMore}
							className="rounded-full border border-neutral-500 bg-neutral-100 px-6 py-2.5 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-200 disabled:opacity-50 dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-700"
						>
							{loadingMore
								? "Loading…"
								: `Load more${totalEvents - events.length > 0 ? ` (${(totalEvents - events.length).toLocaleString()} remaining)` : ""}`}
						</button>
					)}
				</div>
			)}
		</main>
	);
}
