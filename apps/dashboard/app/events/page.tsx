"use client";

import { useState, useMemo } from "react";
import { useEventStats, useEventStream } from "@/lib/hooks";
import { EventGroups } from "./EventGroups";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";
import { ContractLabel } from "@/components/ContractLabel";

function formatEventType(type: string): string {
	return type.replace(/([A-Z])/g, " $1").trim();
}


export default function EventsPage() {
	const { selectedContract } = useSelectedContract();
	// Ana kontrat filtresi: context'ten; "Tüm kontratlar" seçeneği için boş
	const [filterAllContracts, setFilterAllContracts] = useState(false);
	const filterAddress = filterAllContracts ? "" : (selectedContract?.address?.toLowerCase() ?? "");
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

	// Factory ArtSenseCreated eventlerini genel Events sekmesinden gizle
	const filteredEvents = useMemo(
		() => events.filter((e) => e.type !== "ArtSenseCreated"),
		[events],
	);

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
		"OwnershipTransferred",
	];

	return (
		<main className="mx-auto max-w-6xl px-4 py-10">
			<header className="mb-6">
				<div className="flex items-center justify-between">
					<div>
						<div className="flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400">
							<span>ArtSenseV3 • Event Feed • Sepolia</span>
							{selectedContract && !filterAllContracts && (
								<ContractLabel
									address={selectedContract.address}
									name={selectedContract.name}
									symbol={selectedContract.symbol}
									compact
								/>
							)}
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

			{/* Stats summary */}
			{!statsLoading && stats && (
				<div className="mb-6 rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-950">
					<div className="mb-2">
						<h2 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
							Event İstatistikleri
						</h2>
					</div>
					<div className="flex flex-wrap gap-4 text-sm">
						<span className="rounded-full bg-neutral-100 px-3 py-1 dark:bg-neutral-800">
							Toplam: <b>{stats.total}</b>
						</span>
						{Object.entries(stats.byType)
							.filter(([type]) => type !== "ArtSenseCreated")
							.map(([type, count]) => (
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
							Henüz istatistik yok. Event eklendikçe otomatik oluşturulur.
						</p>
					)}
				</div>
			)}

			{/* Backfill + Filter */}
			<div className="mb-6 space-y-4">
				<div className="flex flex-wrap items-center gap-2">
					<div className="flex items-center gap-2">
						<span className="text-sm font-medium text-neutral-600 dark:text-neutral-400">
							Kontrat:
						</span>
						<div className="flex rounded-full border border-neutral-200 dark:border-neutral-700 overflow-hidden">
							<button
								type="button"
								onClick={() => setFilterAllContracts(false)}
								className={`px-4 py-2 text-sm transition-colors ${
									!filterAllContracts
										? "bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300"
										: "bg-white text-neutral-600 hover:bg-neutral-50 dark:bg-neutral-950 dark:text-neutral-400 dark:hover:bg-neutral-900"
								}`}
							>
								{selectedContract ? (
									<>
										{selectedContract.name} ({selectedContract.symbol})
									</>
								) : (
									"Seçili kontrat"
								)}
							</button>
							<button
								type="button"
								onClick={() => setFilterAllContracts(true)}
								className={`px-4 py-2 text-sm transition-colors ${
									filterAllContracts
										? "bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300"
										: "bg-white text-neutral-600 hover:bg-neutral-50 dark:bg-neutral-950 dark:text-neutral-400 dark:hover:bg-neutral-900"
								}`}
							>
								Tüm kontratlar
							</button>
						</div>
						{selectedContract && !filterAllContracts && (
							<ContractLabel
								address={selectedContract.address}
								name={selectedContract.name}
								symbol={selectedContract.symbol}
								compact
							/>
						)}
					</div>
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
					<span className="h-4 w-px shrink-0 bg-neutral-200 dark:bg-neutral-700" />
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
							placeholder="Event args'ta adres ara (buyer, to, from, owner)"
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
			{loading && filteredEvents.length === 0 && (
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
			{!loading && filteredEvents.length === 0 && (
				<div className="rounded-xl border border-neutral-200 bg-white p-8 text-center dark:border-neutral-800 dark:bg-neutral-950">
					<p className="text-neutral-500 dark:text-neutral-400">
						Henüz event yok. Kontrattan event yayıldıkça burada görünecek.
					</p>
				</div>
			)}

			{filteredEvents.length > 0 && <EventGroups events={filteredEvents} />}

			{/* Event Count */}
			{filteredEvents.length > 0 && (
				<div className="mt-6 text-center text-sm text-neutral-500 dark:text-neutral-400">
					Showing {filteredEvents.length} event
					{filteredEvents.length !== 1 ? "s" : ""}
				</div>
			)}
		</main>
	);
}
