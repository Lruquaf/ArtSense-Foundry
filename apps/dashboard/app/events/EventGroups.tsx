"use client";

import { useState } from "react";
import { shortenAddress } from "@/lib/format";
import { type ParsedEvent } from "@/lib/events";

const ETHERSCAN_BASE = "https://sepolia.etherscan.io";
const DEFAULT_ADMIN_ROLE =
	"0x0000000000000000000000000000000000000000000000000000000000000000";
const ADDRESS_ZERO = "0x0000000000000000000000000000000000000000";

function formatEventType(type: string): string {
	return type.replace(/([A-Z])/g, " $1").trim();
}

function formatTimestamp(timestamp: number): string {
	const ts = Number(timestamp);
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

const INTERNAL_EVENTS = new Set(["Transfer"]);

const BATCH_PRIMARY_TYPES = new Set([
	"Purchased",
	"Refunded",
	"ProceedsPaid",
	"RoleRevoked",
]);

function normalizeAddress(addr: unknown): string {
	if (addr == null) return "";
	return String(addr).toLowerCase().trim();
}

function normalizeUint(value: unknown): number | null {
	if (typeof value === "bigint") {
		return value > BigInt(Number.MAX_SAFE_INTEGER) ? null : Number(value);
	}
	if (typeof value === "number") {
		return Number.isFinite(value) ? value : null;
	}
	if (typeof value === "string" && value.trim() !== "") {
		const parsed = Number(value);
		return Number.isFinite(parsed) ? parsed : null;
	}
	return null;
}

function getQuantity(event: ParsedEvent): number | null {
	const quantity = normalizeUint((event.args as Record<string, unknown>).quantity);
	if (quantity == null || quantity <= 0) return null;
	return Math.floor(quantity);
}

function tokenIdMatches(event: ParsedEvent, tokenId: unknown): boolean {
	if (tokenId == null) return true;
	const eventTokenId = (event.args as Record<string, unknown>).tokenId;
	if (eventTokenId == null) return false;
	return String(eventTokenId) === String(tokenId);
}

function isDefaultAdminRole(role: unknown): boolean {
	if (role == null) return false;
	const value = String(role).toLowerCase();
	return value === "0x00" || value === DEFAULT_ADMIN_ROLE;
}

interface NestedEvent {
	event: ParsedEvent;
	children: NestedEvent[];
}

interface GroupedEvent {
	primary: ParsedEvent;
	related: NestedEvent[];
	groupOrder: number;
}

function sortNestedByLogIndexDesc(items: NestedEvent[]): NestedEvent[] {
	return [...items].sort((a, b) => b.event.logIndex - a.event.logIndex);
}

function identifyPrimaries(events: ParsedEvent[]): ParsedEvent[] {
	const sorted = [...events].sort((a, b) => a.logIndex - b.logIndex);
	const primaries: ParsedEvent[] = [];

	const roleGrantedEvents = sorted.filter((event) => event.type === "RoleGranted");
	const defaultAdminGrant = roleGrantedEvents.find((event) =>
		isDefaultAdminRole((event.args as Record<string, unknown>).role),
	);

	if (defaultAdminGrant) {
		const sameContract = defaultAdminGrant.contractAddress.toLowerCase();
		for (const event of roleGrantedEvents) {
			if (event.id === defaultAdminGrant.id) {
				primaries.push(event);
			} else if (event.contractAddress.toLowerCase() !== sameContract) {
				primaries.push(event);
			}
		}
	}

	for (const event of sorted) {
		if (!PRIMARY_EVENTS.has(event.type)) continue;
		if (event.type === "RoleGranted") {
			if (!primaries.some((primary) => primary.id === event.id) && !defaultAdminGrant) {
				primaries.push(event);
			}
			continue;
		}

		if (BATCH_PRIMARY_TYPES.has(event.type)) {
			primaries.push(event);
			continue;
		}

		primaries.push(event);
	}

	primaries.sort((a, b) => a.logIndex - b.logIndex);
	return primaries;
}

function getMatchingTransfers(
	primary: ParsedEvent,
	available: Map<string, ParsedEvent>,
	match: (event: ParsedEvent) => boolean,
	limit?: number | null,
): ParsedEvent[] {
	const candidates = [...available.values()]
		.filter(
			(event) =>
				event.type === "Transfer" &&
				event.logIndex < primary.logIndex &&
				match(event),
		)
		.sort((a, b) => b.logIndex - a.logIndex);

	const selected = limit && limit > 0 ? candidates.slice(0, limit) : candidates;
	return selected.sort((a, b) => a.logIndex - b.logIndex);
}

function findPurchasedTransfers(
	primary: ParsedEvent,
	available: Map<string, ParsedEvent>,
): ParsedEvent[] {
	const buyer = normalizeAddress((primary.args as Record<string, unknown>).buyer);
	if (!buyer) return [];

	const contractAddress = primary.contractAddress.toLowerCase();
	return getMatchingTransfers(
		primary,
		available,
		(event) => {
			const args = event.args as Record<string, unknown>;
			const to = normalizeAddress(args.to);
			const from = normalizeAddress(args.from);
			return to === buyer && (from === ADDRESS_ZERO || from === contractAddress);
		},
		getQuantity(primary),
	);
}

function findOwnerMintTransfers(
	primary: ParsedEvent,
	available: Map<string, ParsedEvent>,
): ParsedEvent[] {
	const toAddr = normalizeAddress((primary.args as Record<string, unknown>).to);
	if (!toAddr) return [];

	return getMatchingTransfers(
		primary,
		available,
		(event) => {
			const args = event.args as Record<string, unknown>;
			return (
				normalizeAddress(args.from) === ADDRESS_ZERO &&
				normalizeAddress(args.to) === toAddr
			);
		},
		getQuantity(primary),
	);
}

function findRefundTransfers(
	primary: ParsedEvent,
	available: Map<string, ParsedEvent>,
): ParsedEvent[] {
	const args = primary.args as Record<string, unknown>;
	const user =
		normalizeAddress(args.user) ||
		normalizeAddress(args.owner) ||
		normalizeAddress(args.buyer);
	if (!user) return [];

	const contractAddress = primary.contractAddress.toLowerCase();
	return getMatchingTransfers(
		primary,
		available,
		(event) => {
			const transferArgs = event.args as Record<string, unknown>;
			return (
				normalizeAddress(transferArgs.from) === user &&
				normalizeAddress(transferArgs.to) === contractAddress &&
				tokenIdMatches(event, args.tokenId)
			);
		},
		1,
	);
}

function findTransferChildrenForPrimary(
	primary: ParsedEvent,
	available: Map<string, ParsedEvent>,
): ParsedEvent[] {
	if (primary.type === "Purchased") return findPurchasedTransfers(primary, available);
	if (primary.type === "OwnerMinted") return findOwnerMintTransfers(primary, available);
	if (primary.type === "Refunded") return findRefundTransfers(primary, available);
	return [];
}

function belongsToPrimary(event: ParsedEvent, primary: ParsedEvent): boolean {
	if (event.type !== "Transfer" || event.logIndex >= primary.logIndex) return false;
	const available = new Map([[event.id, event]]);
	return findTransferChildrenForPrimary(primary, available).some(
		(candidate) => candidate.id === event.id,
	);
}

function defaultAdminInTx(events: ParsedEvent[]): boolean {
	return events.some(
		(event) =>
			event.type === "RoleGranted" &&
			isDefaultAdminRole((event.args as Record<string, unknown>).role),
	);
}

function computeGroupsForTx(eventsInTx: ParsedEvent[]): GroupedEvent[] {
	if (eventsInTx.length === 0) return [];

	const sorted = [...eventsInTx].sort((a, b) => a.logIndex - b.logIndex);
	const primaries = identifyPrimaries(sorted);
	const assignedToPrimary = new Map<string, string>();
	const groups: GroupedEvent[] = [];
	let groupOrder = 0;

	for (const primary of primaries) {
		const available = new Map<string, ParsedEvent>();
		for (const event of sorted) {
			if (event.id === primary.id) continue;
			if (primaries.some((candidate) => candidate.id === event.id)) continue;
			if (assignedToPrimary.has(event.id)) continue;
			available.set(event.id, event);
		}

		const related: NestedEvent[] = [];

		if (
			primary.type === "Purchased" ||
			primary.type === "OwnerMinted" ||
			primary.type === "Refunded"
		) {
			const transfers = findTransferChildrenForPrimary(primary, available);
			for (const transfer of transfers) {
				assignedToPrimary.set(transfer.id, primary.id);
				available.delete(transfer.id);
			}

			related.push(
				...sortNestedByLogIndexDesc(
					transfers.map((event) => ({
						event,
						children: [],
					})),
				),
			);
		} else if (primary.type === "RoleGranted" && defaultAdminInTx(sorted)) {
			const sameContract = primary.contractAddress.toLowerCase();
			for (const event of sorted) {
				if (event.type !== "RoleGranted") continue;
				if (event.id === primary.id) continue;
				if (event.contractAddress.toLowerCase() !== sameContract) continue;
				if (assignedToPrimary.has(event.id)) continue;
				assignedToPrimary.set(event.id, primary.id);
				available.delete(event.id);
				related.push({
					event,
					children: [],
				});
			}
		}

		for (const event of [...available.values()]) {
			const belongsToOther = primaries.some(
				(candidate) => candidate.id !== primary.id && belongsToPrimary(event, candidate),
			);
			if (belongsToOther) continue;

			const nearestPrimary = primaries.reduce((nearest, candidate) => {
				const currentDistance = Math.abs(event.logIndex - nearest.logIndex);
				const candidateDistance = Math.abs(event.logIndex - candidate.logIndex);
				return candidateDistance < currentDistance ? candidate : nearest;
			}, primaries[0]!);

			if (nearestPrimary.id !== primary.id) continue;

			assignedToPrimary.set(event.id, primary.id);
			related.push({
				event,
				children: [],
			});
		}

		groups.push({
			primary,
			related: sortNestedByLogIndexDesc(related),
			groupOrder: groupOrder++,
		});
	}

	if (groups.length === 0) {
		const lastPrimary = sorted[sorted.length - 1];
		if (lastPrimary) {
			groups.push({
				primary: lastPrimary,
				related: sortNestedByLogIndexDesc(
					sorted
						.filter((event) => event.id !== lastPrimary.id)
						.map((event) => ({
							event,
							children: [],
						})),
				),
				groupOrder: 0,
			});
		}
	}

	return groups;
}

function groupEventsByTxHash(events: ParsedEvent[]): GroupedEvent[] {
	const byTx = new Map<string, ParsedEvent[]>();
	for (const event of events) {
		const txHash = event.transactionHash.toLowerCase();
		if (!byTx.has(txHash)) byTx.set(txHash, []);
		byTx.get(txHash)!.push(event);
	}

	const grouped: GroupedEvent[] = [];
	for (const [, groupEvents] of byTx.entries()) {
		grouped.push(...computeGroupsForTx(groupEvents));
	}

	grouped.sort((a, b) => {
		const ts = Number(b.primary.blockTimestamp) - Number(a.primary.blockTimestamp);
		if (ts !== 0) return ts;
		const block = b.primary.blockNumber - a.primary.blockNumber;
		if (block !== 0) return block;
		const logIndex = b.primary.logIndex - a.primary.logIndex;
		if (logIndex !== 0) return logIndex;
		return a.groupOrder - b.groupOrder;
	});

	return grouped;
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
