"use client";

import { useMemo } from "react";
import { shortenAddress, formatEventType, getEtherscanBase } from "@/lib/format";
import { type ParsedEvent } from "@/lib/events";
import { computeGroupsForTx, type GroupedEvent } from "@fragmented-art/event-grouping";

function formatTimestamp(timestamp: number): string {
	const date = new Date(Number(timestamp) * 1000);
	return date.toLocaleString(undefined, {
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

function EventCard({
	event,
	isPrimary = false,
	depth = 0,
}: {
	event: ParsedEvent;
	isPrimary?: boolean;
	depth?: number;
}) {
	const indentStyle =
		depth === 0
			? {}
			: {
					marginLeft: `${depth * 1.5}rem`,
					borderLeft: "3px solid rgb(148 163 184)",
					paddingLeft: "1rem",
					paddingTop: "0.5rem",
					paddingBottom: "0.5rem",
				};

	return (
		<div
			className={depth === 0 ? "" : "dark:border-neutral-600"}
			style={indentStyle}
		>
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
					href={`${getEtherscanBase()}/address/${event.contractAddress}`}
					target="_blank"
					rel="noreferrer"
					className="text-blue-600 hover:underline dark:text-blue-400"
				>
					{shortenAddress(event.contractAddress as `0x${string}`)}
				</a>
			</div>

			{isPrimary && (
				<>
					<div className="mb-1 text-sm text-neutral-600 dark:text-neutral-400">
						<strong>Transaction:</strong>{" "}
						<a
							href={`${getEtherscanBase()}/tx/${event.transactionHash}`}
							target="_blank"
							rel="noreferrer"
							className="text-blue-600 hover:underline dark:text-blue-400"
						>
							{shortenAddress(event.transactionHash as `0x${string}`)}
						</a>
					</div>
					{(event.fromAddress ??
						(typeof event.args?.deployer === "string" ? event.args.deployer : undefined)) && (
						<div className="mb-2 text-sm text-neutral-600 dark:text-neutral-400">
							<strong>Executor:</strong>{" "}
							<a
								href={`${getEtherscanBase()}/address/${
									(event.fromAddress ??
										(typeof event.args?.deployer === "string" ? event.args.deployer : undefined)) as string
								}`}
								target="_blank"
								rel="noreferrer"
								className="text-blue-600 hover:underline dark:text-blue-400"
							>
								{shortenAddress(
									(
										event.fromAddress ??
										(typeof event.args?.deployer === "string" ? event.args.deployer : undefined)
									) as `0x${string}`
								)}
							</a>
						</div>
					)}
				</>
			)}

			{Object.keys(event.args).length > 0 && (
				<div className="mt-3 rounded-lg bg-neutral-100 p-3 text-xs text-neutral-700 dark:bg-neutral-900 dark:text-neutral-300">
					<strong>Args:</strong> {formatArgs(event.args)}
				</div>
			)}
		</div>
	);
}

function EventGroup({ group }: { group: GroupedEvent }) {
	return (
		<div className="rounded-xl border border-neutral-500 bg-neutral-100 p-6 transition-shadow hover:shadow-lg dark:border-neutral-500 dark:bg-neutral-900">
			<div className="flex flex-col gap-4">
				<EventCard event={group.primary} isPrimary={true} />
				{group.related.length > 0 && (
					<details className="group border-t border-neutral-500 pt-4 dark:border-neutral-500">
						<summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-medium text-neutral-500 transition-colors hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-300 [&::-webkit-details-marker]:hidden">
							<svg
								className="size-4 shrink-0 transition-transform group-open:rotate-90"
								fill="none"
								stroke="currentColor"
								viewBox="0 0 24 24"
							>
								<path
									strokeLinecap="round"
									strokeLinejoin="round"
									strokeWidth={2}
									d="M9 5l7 7-7 7"
								/>
							</svg>
							Related events ({group.related.length})
						</summary>
						<div className="mt-3 space-y-3 pl-6">
							{group.related.map((event) => (
								<EventCard
									key={event.id}
									event={event}
									isPrimary={false}
									depth={1}
								/>
							))}
						</div>
					</details>
				)}
			</div>
		</div>
	);
}

/**
 * DB'den gelen metadata (groupPrimaryId, parentEventId, groupOrder) ile bir tx'in gruplarını oluşturur.
 * Yalnızca tüm eventlerin metadata'sı tam olan tx'ler için kullanılır.
 * Sadece tek seviye: primary + direkt child'lar (parentEventId === primaryId).
 */
function buildGroupsFromMetadata(txEvents: ParsedEvent[]): GroupedEvent[] {
	const byPrimaryId = new Map<string, ParsedEvent[]>();
	for (const e of txEvents) {
		const pid = e.groupPrimaryId ?? e.id;
		if (!byPrimaryId.has(pid)) byPrimaryId.set(pid, []);
		byPrimaryId.get(pid)!.push(e);
	}

	const groups: GroupedEvent[] = [];
	for (const [primaryId, groupEvents] of byPrimaryId) {
		const primary = groupEvents.find((e) => e.id === primaryId);
		if (!primary) continue;

		const related = groupEvents
			.filter((e) => e.id !== primaryId && e.parentEventId === primaryId)
			.sort((a, b) => b.logIndex - a.logIndex);

		groups.push({
			primary,
			related,
			groupOrder: primary.groupOrder ?? 0,
		});
	}

	return groups;
}

/**
 * Per-tx hibrit gruplama:
 * - Tx'teki tüm eventler metadata taşıyorsa → buildGroupsFromMetadata (hızlı, sıfır hesaplama)
 * - Herhangi bir event metadata taşımıyorsa → computeGroupsForTx (deterministik algoritma)
 *
 * Bu yaklaşım sayesinde yalnızca yeni SSE event'lerin tx'i algoritmadan geçer;
 * mevcut DB eventleri her zaman hızlı yoldan gider.
 */
/** Event listesini blockNumber DESC, logIndex DESC sıralar (en son event en üstte). Batch / multi-contract tx'lerde tutarlı sıra için. */
function sortEventsByBlockAndLogIndex(events: ParsedEvent[]): ParsedEvent[] {
	return [...events].sort(
		(a, b) =>
			b.blockNumber - a.blockNumber || b.logIndex - a.logIndex,
	);
}

function buildGroupsMixed(events: ParsedEvent[]): GroupedEvent[] {
	if (events.length === 0) return [];

	const sorted = sortEventsByBlockAndLogIndex(events);
	const byTx = new Map<string, ParsedEvent[]>();
	for (const e of sorted) {
		const tx = e.transactionHash.toLowerCase();
		if (!byTx.has(tx)) byTx.set(tx, []);
		byTx.get(tx)!.push(e);
	}

	const groups: GroupedEvent[] = [];

	for (const [, txEvents] of byTx) {
		const allHaveMeta = txEvents.every(
			(e) => e.groupPrimaryId != null && e.groupPrimaryId !== "" && e.groupOrder != null,
		);

		if (allHaveMeta) {
			groups.push(...buildGroupsFromMetadata(txEvents));
		} else {
			groups.push(...computeGroupsForTx(txEvents));
		}
	}

	// En yeni block/timestamp en üstte; aynı block/tx içinde logIndex yüksek olan en üstte (batch: en son event önce)
	groups.sort((a, b) => {
		const ts = Number(b.primary.blockTimestamp) - Number(a.primary.blockTimestamp);
		if (ts !== 0) return ts;
		const block = b.primary.blockNumber - a.primary.blockNumber;
		if (block !== 0) return block;
		const logIndex = b.primary.logIndex - a.primary.logIndex;
		if (logIndex !== 0) return logIndex;
		return (a.groupOrder ?? 0) - (b.groupOrder ?? 0);
	});

	return groups;
}

export function EventGroups({ events }: { events: ParsedEvent[] }) {
	const grouped = useMemo(() => buildGroupsMixed(events), [events]);

	return (
		<div className="space-y-4">
			{grouped.map((group) => (
				<EventGroup key={group.primary.id} group={group} />
			))}
		</div>
	);
}
