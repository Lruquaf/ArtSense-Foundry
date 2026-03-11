import type { ParsedEvent } from "@fragmented-art/db";

/** Primary eventler – grup başlatabilir */
export const PRIMARY_EVENTS = new Set<string>([
	"ArtSenseCreated",
	"Purchased",
	"Refunded",
	"ProceedsPaid",
	"OwnerMinted",
	"Withdraw",
	"Deposit",
	"TokenURIsUpdated",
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

/** Internal eventler – asla primary değil, uygun primary'ye bağlanır */
export const INTERNAL_EVENTS = new Set<string>(["Transfer"]);

/** Batch tipler – her biri ayrı primary/group oluşturur */
const BATCH_PRIMARY_TYPES = new Set<string>([
	"Purchased",
	"Refunded",
	"ProceedsPaid",
	"RoleRevoked",
	"RoleGranted",
]);

/** DEFAULT_ADMIN_ROLE bytes32 değeri (0x00...00, 66 karakter) */
const DEFAULT_ADMIN_ROLE =
	"0x0000000000000000000000000000000000000000000000000000000000000000";

/** Mint/contract inventory transfer kaynakları */
const ADDRESS_ZERO = "0x0000000000000000000000000000000000000000";

function isDefaultAdminRole(role: unknown): boolean {
	if (role == null) return false;
	const s = String(role).toLowerCase();
	return s === "0x00" || s === DEFAULT_ADMIN_ROLE.toLowerCase();
}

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

function tokenIdMatches(event: ParsedEvent, tokenId: unknown): boolean {
	if (tokenId == null) return true;
	const eventTokenId = (event.args as Record<string, unknown>).tokenId;
	if (eventTokenId == null) return false;
	return String(eventTokenId) === String(tokenId);
}

function getQuantity(event: ParsedEvent): number | null {
	const quantity = normalizeUint(
		(event.args as Record<string, unknown>).quantity,
	);
	if (quantity == null || quantity <= 0) return null;
	return Math.floor(quantity);
}

// ---------------------------------------------------------------------------
// Çıktı Tipleri
// ---------------------------------------------------------------------------

export interface NestedEvent {
	event: ParsedEvent;
	children: NestedEvent[];
	/** Doğrudan parent event id (root related için primary id) */
	parentEventId: string | null;
}

export interface GroupedEvent {
	primary: ParsedEvent;
	related: NestedEvent[];
	groupOrder: number;
}

export interface EventGroupMetadata {
	groupPrimaryId: string;
	parentEventId: string | null;
	groupOrder: number;
}

/** computeGroups sonucu + her event için metadata (backfill/ingest için) */
export interface ComputeGroupsResult {
	groups: GroupedEvent[];
	metadataByEventId: Map<string, EventGroupMetadata>;
}

// ---------------------------------------------------------------------------
// Primary Seçim
// ---------------------------------------------------------------------------

function identifyPrimaries(events: ParsedEvent[]): ParsedEvent[] {
	const sorted = [...events].sort((a, b) => a.logIndex - b.logIndex);
	const primaries: ParsedEvent[] = [];

	const roleGrantedEvents = sorted.filter((e) => e.type === "RoleGranted");
	const defaultAdminGrant = roleGrantedEvents.find((e) =>
		isDefaultAdminRole((e.args as Record<string, unknown>).role),
	);

	if (defaultAdminGrant) {
		const sameContract = defaultAdminGrant.contractAddress.toLowerCase();
		for (const e of roleGrantedEvents) {
			if (e.id === defaultAdminGrant.id) {
				primaries.push(e);
			} else if (e.contractAddress.toLowerCase() !== sameContract) {
				primaries.push(e);
			}
		}
	}

	for (const e of sorted) {
		if (!PRIMARY_EVENTS.has(e.type)) continue;
		if (e.type === "RoleGranted") {
			if (!primaries.some((p) => p.id === e.id) && !defaultAdminGrant) {
				primaries.push(e);
			}
			continue;
		}

		if (BATCH_PRIMARY_TYPES.has(e.type)) {
			primaries.push(e);
			continue;
		}

		primaries.push(e);
	}

	primaries.sort((a, b) => a.logIndex - b.logIndex);
	return primaries;
}

// ---------------------------------------------------------------------------
// Parent-Child Eşleştirme
// ---------------------------------------------------------------------------

function getMatchingTransfers(
	primary: ParsedEvent,
	available: Map<string, ParsedEvent>,
	match: (event: ParsedEvent) => boolean,
	limit?: number | null,
): ParsedEvent[] {
	const candidates = [...available.values()]
		.filter(
			(e) =>
				e.type === "Transfer" &&
				e.logIndex < primary.logIndex &&
				match(e),
		)
		.sort((a, b) => b.logIndex - a.logIndex);

	const selected =
		limit && limit > 0 ? candidates.slice(0, limit) : candidates;
	return selected.sort((a, b) => a.logIndex - b.logIndex);
}

function findPurchasedTransfers(
	primary: ParsedEvent,
	available: Map<string, ParsedEvent>,
): ParsedEvent[] {
	const buyer = normalizeAddress(
		(primary.args as Record<string, unknown>).buyer,
	);
	if (!buyer) return [];

	const contractAddress = primary.contractAddress.toLowerCase();
	return getMatchingTransfers(
		primary,
		available,
		(event) => {
			const args = event.args as Record<string, unknown>;
			const to = normalizeAddress(args.to);
			const from = normalizeAddress(args.from);
			return (
				to === buyer &&
				(from === ADDRESS_ZERO || from === contractAddress)
			);
		},
		getQuantity(primary),
	);
}

function findOwnerMintTransfers(
	primary: ParsedEvent,
	available: Map<string, ParsedEvent>,
): ParsedEvent[] {
	const toAddr = normalizeAddress(
		(primary.args as Record<string, unknown>).to,
	);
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
	const tokenId = args.tokenId;

	return getMatchingTransfers(
		primary,
		available,
		(event) => {
			const transferArgs = event.args as Record<string, unknown>;
			return (
				normalizeAddress(transferArgs.from) === user &&
				normalizeAddress(transferArgs.to) === contractAddress &&
				tokenIdMatches(event, tokenId)
			);
		},
		1,
	);
}

function findTransferChildrenForPrimary(
	primary: ParsedEvent,
	available: Map<string, ParsedEvent>,
): ParsedEvent[] {
	if (primary.type === "Purchased") {
		return findPurchasedTransfers(primary, available);
	}
	if (primary.type === "OwnerMinted") {
		return findOwnerMintTransfers(primary, available);
	}
	if (primary.type === "Refunded") {
		return findRefundTransfers(primary, available);
	}
	return [];
}

function belongsToPrimary(event: ParsedEvent, primary: ParsedEvent): boolean {
	if (event.type !== "Transfer" || event.logIndex >= primary.logIndex)
		return false;
	const available = new Map([[event.id, event]]);
	return findTransferChildrenForPrimary(primary, available).some(
		(e) => e.id === event.id,
	);
}

function defaultAdminInTx(events: ParsedEvent[]): boolean {
	return events.some(
		(e) =>
			e.type === "RoleGranted" &&
			isDefaultAdminRole((e.args as Record<string, unknown>).role),
	);
}

function sortSiblingsByLogIndexDesc<T extends { event: ParsedEvent }>(
	items: T[],
): T[] {
	return [...items].sort((a, b) => b.event.logIndex - a.event.logIndex);
}

// ---------------------------------------------------------------------------
// Ana Algoritma
// ---------------------------------------------------------------------------

export function computeGroupsForTx(eventsInTx: ParsedEvent[]): GroupedEvent[] {
	if (eventsInTx.length === 0) return [];

	const sorted = [...eventsInTx].sort((a, b) => a.logIndex - b.logIndex);
	const primaries = identifyPrimaries(sorted);
	const assignedToPrimary = new Map<string, string>();

	const groups: GroupedEvent[] = [];
	let groupOrder = 0;

	for (const primary of primaries) {
		const available = new Map<string, ParsedEvent>();
		for (const e of sorted) {
			if (e.id === primary.id) continue;
			if (primaries.some((p) => p.id === e.id)) continue;
			if (assignedToPrimary.has(e.id)) continue;
			available.set(e.id, e);
		}

		const related: NestedEvent[] = [];

		if (
			primary.type === "Purchased" ||
			primary.type === "OwnerMinted" ||
			primary.type === "Refunded"
		) {
			const transfers = findTransferChildrenForPrimary(
				primary,
				available,
			);
			for (const t of transfers) {
				assignedToPrimary.set(t.id, primary.id);
				available.delete(t.id);
			}

			related.push(
				...sortSiblingsByLogIndexDesc(
					transfers.map((event) => ({
						event,
						children: [],
						parentEventId: primary.id,
					})),
				),
			);
		} else if (primary.type === "RoleGranted" && defaultAdminInTx(sorted)) {
			const sameContract = primary.contractAddress.toLowerCase();
			for (const e of sorted) {
				if (e.type !== "RoleGranted") continue;
				if (e.id === primary.id) continue;
				if (e.contractAddress.toLowerCase() !== sameContract) continue;
				if (assignedToPrimary.has(e.id)) continue;
				assignedToPrimary.set(e.id, primary.id);
				available.delete(e.id);
				related.push({
					event: e,
					children: [],
					parentEventId: primary.id,
				});
			}
		}

		for (const e of [...available.values()]) {
			const belongsToOther = primaries.some(
				(p) => p.id !== primary.id && belongsToPrimary(e, p),
			);
			if (belongsToOther) continue;

			const nearestPrimary = primaries.reduce((nearest, candidate) => {
				const currentDistance = Math.abs(e.logIndex - nearest.logIndex);
				const candidateDistance = Math.abs(
					e.logIndex - candidate.logIndex,
				);
				return candidateDistance < currentDistance
					? candidate
					: nearest;
			}, primaries[0]!);

			if (nearestPrimary.id !== primary.id) continue;

			assignedToPrimary.set(e.id, primary.id);
			available.delete(e.id);
			related.push({
				event: e,
				children: [],
				parentEventId: primary.id,
			});
		}

		groups.push({
			primary,
			related: sortSiblingsByLogIndexDesc(related),
			groupOrder: groupOrder++,
		});
	}

	if (groups.length === 0) {
		const lastPrimary = sorted[sorted.length - 1];
		if (lastPrimary) {
			groups.push({
				primary: lastPrimary,
				related: sortSiblingsByLogIndexDesc(
					sorted
						.filter((e) => e.id !== lastPrimary.id)
						.map((event) => ({
							event,
							children: [],
							parentEventId: lastPrimary.id,
						})),
				),
				groupOrder: 0,
			});
		}
	}

	return groups;
}

export function computeGroups(events: ParsedEvent[]): ComputeGroupsResult {
	const byTx = new Map<string, ParsedEvent[]>();
	for (const e of events) {
		const tx = e.transactionHash.toLowerCase();
		if (!byTx.has(tx)) byTx.set(tx, []);
		byTx.get(tx)!.push(e);
	}

	const allGroups: GroupedEvent[] = [];
	const metadataByEventId = new Map<string, EventGroupMetadata>();

	for (const [, eventsInTx] of byTx) {
		const groups = computeGroupsForTx(eventsInTx);
		for (const g of groups) {
			allGroups.push(g);
			const primaryId = g.primary.id;
			const groupOrder = g.groupOrder;

			metadataByEventId.set(primaryId, {
				groupPrimaryId: primaryId,
				parentEventId: null,
				groupOrder,
			});

			function addMetadata(nested: NestedEvent): void {
				metadataByEventId.set(nested.event.id, {
					groupPrimaryId: primaryId,
					parentEventId: nested.parentEventId,
					groupOrder,
				});
				for (const child of nested.children) addMetadata(child);
			}

			for (const nested of g.related) addMetadata(nested);
		}
	}

	return { groups: allGroups, metadataByEventId };
}

// ---------------------------------------------------------------------------
// UI için yardımcı: Tx bazlı grouping ve sıralama
// ---------------------------------------------------------------------------

export function groupEventsByTxHash(events: ParsedEvent[]): GroupedEvent[] {
	const byTx = new Map<string, ParsedEvent[]>();
	for (const event of events) {
		const txHash = event.transactionHash.toLowerCase();
		if (!byTx.has(txHash)) byTx.set(txHash, []);
		byTx.get(txHash)!.push(event);
	}

	const grouped: GroupedEvent[] = [];
	for (const [, eventsInTx] of byTx.entries()) {
		grouped.push(...computeGroupsForTx(eventsInTx));
	}

	grouped.sort((a, b) => {
		const ts =
			Number(b.primary.blockTimestamp) - Number(a.primary.blockTimestamp);
		if (ts !== 0) return ts;
		const block = b.primary.blockNumber - a.primary.blockNumber;
		if (block !== 0) return block;
		const logIndex = b.primary.logIndex - a.primary.logIndex;
		if (logIndex !== 0) return logIndex;
		return a.groupOrder - b.groupOrder;
	});

	return grouped;
}
