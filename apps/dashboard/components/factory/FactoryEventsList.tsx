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
		filterAddress: factoryAddress ?? "",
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
		<div className="rounded-2xl border border-neutral-500 bg-neutral-100 p-4 dark:border-neutral-500 dark:bg-neutral-900 flex flex-col">
			<div className="mb-4 flex items-center justify-between gap-2">
				<div>
					<h2 className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
						Factory deployments
					</h2>
				</div>
				<div className="flex items-center gap-2">
					<span className="inline-flex items-center rounded-full bg-neutral-100 px-3 py-1.5 text-xs font-medium text-neutral-600 dark:bg-neutral-900 dark:text-neutral-300">
						Total: <span className="ml-1 font-semibold">{events.length}</span>
					</span>
					<button
						type="button"
						onClick={() => fetchEvents()}
						disabled={loading}
						className="inline-flex items-center gap-1 rounded-md border border-neutral-500 bg-neutral-100 px-3 py-1.5 text-xs font-medium text-neutral-700 transition hover:bg-neutral-200 disabled:opacity-50 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-700"
						title="Refresh ArtSenseCreated events"
					>
						{loading ? (
							<>
								<span className="h-3 w-3 animate-spin rounded-full border-[2px] border-neutral-400 border-t-transparent dark:border-neutral-300 dark:border-t-transparent" />
								<span>Loading…</span>
							</>
						) : (
							"Refresh"
						)}
					</button>
				</div>
			</div>

			<div className="flex-1 overflow-y-auto max-h-[520px] space-y-4 pr-1">
				{error && (
					<div className="rounded-xl border border-red-500 bg-red-50 p-4 text-red-800 dark:border-red-600 dark:bg-red-950/40 dark:text-red-200">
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
					<div className="rounded-xl border border-neutral-500 bg-neutral-100 p-8 text-center dark:border-neutral-500 dark:bg-neutral-900">
						<p className="text-neutral-500 dark:text-neutral-400">
							No <code>ArtSenseCreated</code> events yet. Added via webhook.
						</p>
					</div>
				)}

				{events.length > 0 && <EventGroups events={events} />}

				{events.length > 0 && (
					<div className="pt-2 text-center text-sm text-neutral-500 dark:text-neutral-400">
						{events.length} events shown
					</div>
				)}
			</div>
		</div>
	);
}

