"use client";

import { useEventStream } from "@/lib/hooks";
import { getFactoryAddress } from "@/lib/contracts";
import { EventGroups } from "@/app/events/EventGroups";

export function FactoryEventsList() {
	let factoryAddress: string | null = null;
	try {
		factoryAddress = getFactoryAddress();
	} catch {
		factoryAddress = null;
	}

	const {
		events,
		loading,
		error,
		fetchEvents,
	} = useEventStream({
		filterType: "ArtSenseCreated",
		filterAddress: "",
		includeSiblings: false,
		pollingIntervalMs: 8000,
	});

	if (!factoryAddress) {
		return (
			<div className="rounded-2xl border border-red-500 bg-red-50 p-4 text-sm text-red-800 dark:border-red-600 dark:bg-red-950/40 dark:text-red-200">
				<p className="font-medium mb-1">Factory address not found</p>
				<p>
					<code>ArtSenseFactory</code> address is missing in{" "}
					<code>LatestDeployment.json</code>. Factory events cannot be loaded.
				</p>
			</div>
		);
	}

	return (
		<div className="rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-950">
			<div className="mb-4 flex items-center justify-between gap-2">
				<div>
					<h2 className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">Factory Deployments</h2>
					<p className="text-xs text-neutral-500 dark:text-neutral-400">
						Veritabanındaki <code>ArtSenseCreated</code> eventleri (webhook + zincirden yükle). Events sekmesi ile aynı görünüm.
					</p>
				</div>
				<div className="flex items-center gap-2">
					<button
						type="button"
						onClick={() => fetchEvents()}
						disabled={loading}
						className="rounded-full border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-700 transition hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
						title="Veritabanındaki ArtSenseCreated eventlerini yenile"
					>
						{loading ? "Yükleniyor…" : "Yenile"}
					</button>
					<span className="rounded-full bg-neutral-100 px-3 py-1.5 text-sm text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
						Toplam: <b>{events.length}</b>
					</span>
				</div>
			</div>

			{error && (
				<div className="mb-4 rounded-xl border border-red-500 bg-red-50 p-4 text-red-800 dark:border-red-600 dark:bg-red-950/40 dark:text-red-200">
					<p className="font-semibold">Hata</p>
					<p className="text-sm">{error}</p>
				</div>
			)}

			{loading && events.length === 0 && (
				<div className="space-y-4">
					{Array.from({ length: 3 }).map((_, i) => (
						<div
							key={i}
							className="animate-pulse rounded-xl bg-neutral-200/60 p-6 dark:bg-neutral-800/60"
						>
							<div className="h-4 w-1/4 rounded bg-neutral-300 dark:bg-neutral-700" />
						</div>
					))}
				</div>
			)}

			{!loading && events.length === 0 && !error && (
				<div className="rounded-xl border border-neutral-200 bg-white p-8 text-center dark:border-neutral-800 dark:bg-neutral-950">
					<p className="text-neutral-500 dark:text-neutral-400">
						Henüz <code>ArtSenseCreated</code> eventi yok. Webhook ile eklenir.
					</p>
				</div>
			)}

			{events.length > 0 && <EventGroups events={events} />}

			{events.length > 0 && (
				<div className="mt-6 text-center text-sm text-neutral-500 dark:text-neutral-400">
					{events.length} event gösteriliyor
				</div>
			)}
		</div>
	);
}

