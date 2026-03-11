"use client";

import { useState, useMemo } from "react";
import { shortenAddress, formatEventType, getEtherscanBase } from "@/lib/format";
import { type ParsedEvent } from "@/lib/events";
import { computeGroupsForTx, type GroupedEvent, type NestedEvent } from "@fragmented-art/event-grouping";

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
				<span className="text-xs text-neutral-400 dark:text-neutral-500">
					(logIndex: {event.logIndex})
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
				<div className="mb-2 text-sm text-neutral-600 dark:text-neutral-400">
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
			)}

			{Object.keys(event.args).length > 0 && (
				<div className="mt-3 rounded-lg bg-neutral-50 p-3 text-xs text-neutral-700 dark:bg-neutral-900 dark:text-neutral-300">
					<strong>Args:</strong> {formatArgs(event.args)}
				</div>
			)}
		</div>
	);
}

function NestedEventCard({ nested, depth = 0 }: { nested: NestedEvent; depth?: number }) {
	return (
		<div>
			<EventCard event={nested.event} isPrimary={false} depth={depth} />
			{nested.children.length > 0 && (
				<div className="mt-2">
					{nested.children.map((child) => (
						<NestedEventCard key={child.event.id} nested={child} depth={depth + 1} />
					))}
				</div>
			)}
		</div>
	);
}

function EventGroup({ group }: { group: GroupedEvent }) {
	const [expanded, setExpanded] = useState(false);
	const hasRelated = group.related.length > 0;

	return (
		<div className="rounded-xl border border-neutral-200 bg-white p-6 transition-shadow hover:shadow-lg dark:border-neutral-800 dark:bg-neutral-950">
			<div className="flex items-start justify-between">
				<div className="flex-1">
					<EventCard event={group.primary} isPrimary={true} />

					{hasRelated && (
						<div className="mt-4">
							<button
								onClick={() => setExpanded(!expanded)}
								className="flex items-center gap-2 text-sm font-medium text-neutral-600 transition-colors hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-200"
							>
								<svg
									xmlns="http://www.w3.org/2000/svg"
									className={`h-4 w-4 transition-transform ${expanded ? "rotate-90" : ""}`}
									fill="none"
									viewBox="0 0 24 24"
									stroke="currentColor"
									strokeWidth={2}
								>
									<path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
								</svg>
								<span>
									{group.related.length} ilgili event {expanded ? "(gizle)" : "(göster)"}
								</span>
							</button>

							{expanded && (
								<div className="mt-3 space-y-4">
									{group.related.map((nested) => (
										<NestedEventCard key={nested.event.id} nested={nested} depth={1} />
									))}
								</div>
							)}
						</div>
					)}
				</div>
			</div>
		</div>
	);
}

/**
 * DB'den gelen metadata (groupPrimaryId, parentEventId, groupOrder) ile bir tx'in gruplarını oluşturur.
 * Yalnızca tüm eventlerin metadata'sı tam olan tx'ler için kullanılır.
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

		// Direkt child'lar (parentEventId === primaryId)
		const directChildren = groupEvents
			.filter((e) => e.id !== primaryId && e.parentEventId === primaryId)
			.sort((a, b) => b.logIndex - a.logIndex);

		// Grandchildren ve daha derin: parentEventId başka bir child'ı gösteriyor
		const childById = new Map<string, NestedEvent>();
		for (const child of directChildren) {
			childById.set(child.id, { event: child, children: [], parentEventId: primaryId });
		}
		// Kalan eventleri (derin hiyerarşi) ata
		for (const e of groupEvents) {
			if (e.id === primaryId) continue;
			if (e.parentEventId && e.parentEventId !== primaryId) {
				const parentNested = childById.get(e.parentEventId);
				if (parentNested) {
					parentNested.children.push({ event: e, children: [], parentEventId: e.parentEventId });
				}
			}
		}

		const related = [...childById.values()].sort((a, b) => b.event.logIndex - a.event.logIndex);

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
function buildGroupsMixed(events: ParsedEvent[]): GroupedEvent[] {
	if (events.length === 0) return [];

	const byTx = new Map<string, ParsedEvent[]>();
	for (const e of events) {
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

	groups.sort((a, b) => {
		const ts = Number(b.primary.blockTimestamp) - Number(a.primary.blockTimestamp);
		if (ts !== 0) return ts;
		const block = b.primary.blockNumber - a.primary.blockNumber;
		if (block !== 0) return block;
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
