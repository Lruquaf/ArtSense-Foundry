"use client";

import { useState } from "react";
import { shortenAddress } from "@/lib/format";
import { type ParsedEvent, type EventType } from "@/lib/events";

const ETHERSCAN_BASE = "https://sepolia.etherscan.io";

function formatEventType(type: string): string {
	return type.replace(/([A-Z])/g, " $1").trim();
}

function formatTimestamp(timestamp: number): string {
	const ts = Number(timestamp);
	// Eski kayıtlarda block number yanlışlıkla timestamp olarak saklanmış olabilir (1970 görünür)
	if (ts >= 5e6 && ts <= 2e7) {
		return `Block #${ts.toLocaleString()}`;
	}
	const date = new Date(ts * 1000);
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

// Ana aksiyon eventleri (primary olabilirler)
const PRIMARY_EVENTS = new Set([
	"ArtSenseCreated",
	"Purchased",
	"Refunded",
	"ProceedsPaid",
	"OwnerMinted",
	"Withdraw",
	"Deposit",
	"ContractURIUpdated",
	"SaleEnabledUpdated",
	"MaxPerWalletUpdated",
	"PaymentTokenUpdated",
	"SaleQuantitiesUpdated",
	"SalePricesUpdated",
	"RefundParamsUpdated",
	"DueDateUpdated",
	"AuctionProceedsPerTokenUpdated",
	"OwnershipTransferred",
	"WalletLimitExclusionUpdated",
	"RoleGranted",
	"RoleRevoked",
	"RoleAdminChanged",
]);

// Internal eventler (her zaman alt kademede, asla primary olamazlar)
const INTERNAL_EVENTS = new Set([
	"Minted",
	"BoughtRefunded",
	"Transfer",
]);

// Event type öncelik sırası (primary event seçimi için)
const EVENT_PRIORITY: Record<string, number> = {
	ArtSenseCreated: 0,
	Purchased: 1,
	Refunded: 2,
	ProceedsPaid: 3,
	OwnerMinted: 4,
	Withdraw: 5,
	Deposit: 6,
	ContractURIUpdated: 7,
	SaleEnabledUpdated: 8,
	MaxPerWalletUpdated: 9,
	PaymentTokenUpdated: 10,
	SaleQuantitiesUpdated: 11,
	SalePricesUpdated: 12,
	RefundParamsUpdated: 13,
	DueDateUpdated: 14,
	AuctionProceedsPerTokenUpdated: 15,
	OwnershipTransferred: 16,
	WalletLimitExclusionUpdated: 17,
	RoleGranted: 18,
	RoleRevoked: 19,
	RoleAdminChanged: 20,
	// Internal eventler (sadece primary event yoksa kullanılır)
	Minted: 100,
	BoughtRefunded: 101,
	Transfer: 102,
};

interface NestedEvent {
	event: ParsedEvent;
	children: NestedEvent[];
}

interface GroupedEvent {
	primary: ParsedEvent;
	related: NestedEvent[];
}

// Eventleri transaction hash'e göre grupla
function groupEventsByTxHash(events: ParsedEvent[]): GroupedEvent[] {
	const groups = new Map<string, ParsedEvent[]>();

	// Eventleri tx hash'e göre grupla
	for (const event of events) {
		const txHash = event.transactionHash.toLowerCase();
		if (!groups.has(txHash)) {
			groups.set(txHash, []);
		}
		groups.get(txHash)!.push(event);
	}

	// Her grup için primary event seç ve nested yapı oluştur
	const grouped: GroupedEvent[] = [];
	for (const [txHash, groupEvents] of groups.entries()) {
		// Tüm eventleri log index'e göre sırala (emit sırası)
		const sortedEvents = [...groupEvents].sort((a, b) => a.logIndex - b.logIndex);

		// Primary eventleri ve internal eventleri ayır
		const primaryEvents = sortedEvents.filter((e) => PRIMARY_EVENTS.has(e.type));
		const internalEvents = sortedEvents.filter((e) => INTERNAL_EVENTS.has(e.type));
		const otherEvents = sortedEvents.filter(
			(e) => !PRIMARY_EVENTS.has(e.type) && !INTERNAL_EVENTS.has(e.type),
		);

		// Primary event seç: önce primary eventlerden, yoksa internal eventlerden, yoksa diğerlerinden
		let primary: ParsedEvent;
		let relatedEvents: ParsedEvent[];

		if (primaryEvents.length > 0) {
			// En son emit edilen primary event'i seç (log index en yüksek)
			primary = primaryEvents[primaryEvents.length - 1]!;
			relatedEvents = sortedEvents.filter((e) => e.id !== primary.id);
		} else if (internalEvents.length > 0) {
			// Sadece internal eventler varsa (nadir durum), en son emit edileni primary yap
			primary = internalEvents[internalEvents.length - 1]!;
			relatedEvents = sortedEvents.filter((e) => e.id !== primary.id);
		} else {
			// Sadece diğer eventler varsa
			primary = otherEvents[otherEvents.length - 1]!;
			relatedEvents = sortedEvents.filter((e) => e.id !== primary.id);
		}

		// Nested yapı oluştur: Transfer eventlerini en yakın Minted/BoughtRefunded'e bağla
		const nested = buildNestedStructure(relatedEvents);

		grouped.push({ primary, related: nested });
	}

	// Grupları primary event'in timestamp'ine göre sırala (en yeni üstte)
	grouped.sort((a, b) => {
		const timeA = Number(a.primary.blockTimestamp);
		const timeB = Number(b.primary.blockTimestamp);
		return timeB - timeA;
	});

	return grouped;
}

// Nested yapı oluştur: Transfer eventlerini kendinden SONRAKİ en yakın Minted/BoughtRefunded'e bağla
function buildNestedStructure(events: ParsedEvent[]): NestedEvent[] {
	// Eventleri log index'e göre sırala (emit sırası)
	const sortedEvents = [...events].sort((a, b) => a.logIndex - b.logIndex);
	const nested: NestedEvent[] = [];
	const usedTransferIds = new Set<string>();

	// İlk geçiş: Transfer eventlerini bul ve kendilerinden SONRAKİ en yakın Minted/BoughtRefunded'e bağla
	for (const event of sortedEvents) {
		if (event.type === "Transfer" && !usedTransferIds.has(event.id)) {
			// Bu Transfer'den SONRAKİ Minted/BoughtRefunded eventlerini bul
			const nextMintedOrBoughtRefunded = sortedEvents.find(
				(e) =>
					(e.type === "Minted" || e.type === "BoughtRefunded") &&
					e.logIndex > event.logIndex,
			);

			if (nextMintedOrBoughtRefunded) {
				// Bu Minted/BoughtRefunded zaten nested'de var mı kontrol et
				const existingNested = nested.find((n) => n.event.id === nextMintedOrBoughtRefunded.id);
				if (existingNested) {
					// Zaten varsa, Transfer'i children'a ekle
					existingNested.children.push({ event, children: [] });
					usedTransferIds.add(event.id);
				} else {
					// Yoksa yeni nested event oluştur
					nested.push({
						event: nextMintedOrBoughtRefunded,
						children: [{ event, children: [] }],
					});
					usedTransferIds.add(event.id);
				}
			}
		}
	}

	// İkinci geçiş: Transfer'e bağlanmayan Minted/BoughtRefunded eventlerini ekle
	for (const event of sortedEvents) {
		if ((event.type === "Minted" || event.type === "BoughtRefunded") && !nested.some((n) => n.event.id === event.id)) {
			nested.push({
				event,
				children: [],
			});
		}
	}

	// Üçüncü geçiş: Kullanılmayan Transfer'leri ve diğer eventleri ekle
	for (const event of sortedEvents) {
		if (event.type === "Transfer" && !usedTransferIds.has(event.id)) {
			// Parent event bulunamayan Transfer'ler
			nested.push({ event, children: [] });
		} else if (
			event.type !== "Minted" &&
			event.type !== "BoughtRefunded" &&
			event.type !== "Transfer"
		) {
			// Diğer eventler
			nested.push({ event, children: [] });
		}
	}

	// Nested yapıyı log index'e göre sırala
	nested.sort((a, b) => a.event.logIndex - b.event.logIndex);

	return nested;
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
					href={`${ETHERSCAN_BASE}/address/${event.contractAddress}`}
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
						href={`${ETHERSCAN_BASE}/tx/${event.transactionHash}`}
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

export function EventGroups({ events }: { events: ParsedEvent[] }) {
	const grouped = groupEventsByTxHash(events);

	return (
		<div className="space-y-4">
			{grouped.map((group) => (
				<EventGroup key={group.primary.id} group={group} />
			))}
		</div>
	);
}
