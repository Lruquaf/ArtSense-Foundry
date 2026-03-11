/**
 * Event Gruplama Algoritması Unit Testleri
 *
 * Senaryolar:
 * - Batch Purchased (2 Purchased, her biri kendi Transfer'leriyle)
 * - Purchased akışında inventory + mint transferlerinin birlikte gruplanması
 * - OwnerMinted → Transfer (2 aşama)
 * - RoleGranted constructor (DEFAULT_ADMIN + OPERATOR, tek primary)
 * - RoleGranted multi-contract (her kontrat ayrı primary)
 * - Refunded → Transfer (2 aşama)
 * - ProceedsPaid (tek başına primary)
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import type { ParsedEvent } from "@fragmented-art/db";
import {
	computeGroups,
	computeGroupsForTx,
	INTERNAL_EVENTS,
	PRIMARY_EVENTS,
} from "@fragmented-art/event-grouping";

const TX = "0xabc123";
const CONTRACT = "0xcontract1";
const BLOCK = 100000;
const TS = 1700000000;
const ADDRESS_ZERO = "0x0000000000000000000000000000000000000000";

function ev(
	id: string,
	type: ParsedEvent["type"],
	args: Record<string, unknown> = {},
	logIndex: number,
): ParsedEvent {
	return {
		id: `${TX}-${logIndex}`,
		type,
		contractAddress: CONTRACT,
		transactionHash: TX,
		blockNumber: BLOCK,
		blockTimestamp: TS,
		logIndex,
		args,
	};
}

describe("event-grouping", () => {
	describe("PRIMARY_EVENTS / INTERNAL_EVENTS", () => {
		it("PRIMARY_EVENTS contains expected types", () => {
			assert.ok(PRIMARY_EVENTS.has("Purchased"));
			assert.ok(PRIMARY_EVENTS.has("Refunded"));
			assert.ok(PRIMARY_EVENTS.has("RoleGranted"));
			assert.ok(PRIMARY_EVENTS.has("OwnerMinted"));
			assert.ok(PRIMARY_EVENTS.has("ProceedsPaid"));
		});

		it("INTERNAL_EVENTS contains only Transfer", () => {
			assert.ok(INTERNAL_EVENTS.has("Transfer"));
			assert.strictEqual(INTERNAL_EVENTS.size, 1);
		});
	});

	describe("Batch Purchased", () => {
		it("creates 2 groups for 2 Purchased with their direct Transfer children", () => {
			const buyerA = "0xbuyera";
			const buyerB = "0xbuyerb";
			const events: ParsedEvent[] = [
				ev("t1", "Transfer", { from: ADDRESS_ZERO, to: buyerA, tokenId: 1 }, 24),
				ev("t2", "Transfer", { from: ADDRESS_ZERO, to: buyerA, tokenId: 2 }, 25),
				ev("p1", "Purchased", { buyer: buyerA, quantity: 2 }, 30),
				ev("t3", "Transfer", { from: ADDRESS_ZERO, to: buyerB, tokenId: 3 }, 31),
				ev("p2", "Purchased", { buyer: buyerB, quantity: 1 }, 35),
			].map((event) => ({ ...event, id: `${TX}-${event.logIndex}` }));

			const { groups } = computeGroups(events);

			assert.strictEqual(groups.length, 2, "2 Purchased = 2 groups");

			const g1 = groups[0]!;
			assert.strictEqual(g1.primary.type, "Purchased");
			assert.strictEqual((g1.primary.args as Record<string, unknown>).buyer, buyerA);
			assert.strictEqual(g1.related.length, 2);
			assert.deepStrictEqual(
				g1.related.map((nested) => nested.event.type),
				["Transfer", "Transfer"],
			);

			const g2 = groups[1]!;
			assert.strictEqual(g2.primary.type, "Purchased");
			assert.strictEqual((g2.primary.args as Record<string, unknown>).buyer, buyerB);
			assert.strictEqual(g2.related.length, 1);
			assert.strictEqual(g2.related[0]!.event.type, "Transfer");
		});

		it("matches both inventory and fresh mint transfers under Purchased", () => {
			const buyer = "0xbuyer";
			const events: ParsedEvent[] = [
				ev("t1", "Transfer", { from: CONTRACT, to: buyer, tokenId: 17 }, 40),
				ev("t2", "Transfer", { from: ADDRESS_ZERO, to: buyer, tokenId: 18 }, 41),
				ev("p1", "Purchased", { buyer, quantity: 2 }, 42),
			].map((event) => ({ ...event, id: `${TX}-${event.logIndex}` }));

			const { groups } = computeGroups(events);

			assert.strictEqual(groups.length, 1);
			assert.strictEqual(groups[0]!.primary.type, "Purchased");
			assert.strictEqual(groups[0]!.related.length, 2);
			assert.deepStrictEqual(
				groups[0]!.related.map((nested) => String((nested.event.args as Record<string, unknown>).tokenId)),
				["18", "17"],
			);
		});
	});

	describe("OwnerMinted → Transfer (2 aşama)", () => {
		it("OwnerMinted primary with Transfer children", () => {
			const to = "0xowner";
			const events: ParsedEvent[] = [
				ev("t1", "Transfer", { from: ADDRESS_ZERO, to, tokenId: 1 }, 10),
				ev("om", "OwnerMinted", { to, quantity: 1 }, 11),
			].map((event) => ({ ...event, id: `${TX}-${event.logIndex}` }));

			const { groups } = computeGroups(events);

			assert.strictEqual(groups.length, 1);
			assert.strictEqual(groups[0]!.primary.type, "OwnerMinted");
			assert.strictEqual(groups[0]!.related.length, 1);
			assert.strictEqual(groups[0]!.related[0]!.event.type, "Transfer");
			assert.strictEqual(groups[0]!.related[0]!.parentEventId, groups[0]!.primary.id);
		});
	});

	describe("RoleGranted constructor (DEFAULT_ADMIN + OPERATOR)", () => {
		it("single primary when role=0x00 exists, same-contract other RoleGranted as related", () => {
			const DEFAULT_ADMIN =
				"0x0000000000000000000000000000000000000000000000000000000000000000";
			const OPERATOR =
				"0x123456789abcdef0000000000000000000000000000000000000000000000001";
			const events: ParsedEvent[] = [
				ev("rg1", "RoleGranted", { role: DEFAULT_ADMIN, account: "0xadmin" }, 20),
				ev("rg2", "RoleGranted", { role: OPERATOR, account: "0xop1" }, 21),
				ev("rg3", "RoleGranted", { role: OPERATOR, account: "0xop2" }, 22),
			].map((event) => ({ ...event, id: `${TX}-${event.logIndex}` }));

			const { groups } = computeGroups(events);

			assert.strictEqual(groups.length, 1, "DEFAULT_ADMIN primary, others related");
			assert.strictEqual(groups[0]!.primary.type, "RoleGranted");
			assert.strictEqual(
				String((groups[0]!.primary.args as Record<string, unknown>).role),
				DEFAULT_ADMIN,
			);
			assert.strictEqual(groups[0]!.related.length, 2, "2 OPERATOR RoleGranted as related");
		});
	});

	describe("RoleGranted multi-contract", () => {
		it("each contract RoleGranted is separate primary when no DEFAULT_ADMIN", () => {
			const OPERATOR =
				"0x123456789abcdef0000000000000000000000000000000000000000000000001";
			const events: ParsedEvent[] = [
				{
					...ev("rg1", "RoleGranted", { role: OPERATOR, account: "0xop1" }, 20),
					contractAddress: "0xcontract1",
				},
				{
					...ev("rg2", "RoleGranted", { role: OPERATOR, account: "0xop2" }, 21),
					contractAddress: "0xcontract2",
				},
			].map((event) => ({ ...event, id: `${TX}-${event.logIndex}` }));

			const { groups } = computeGroups(events);

			assert.strictEqual(groups.length, 2, "2 contracts = 2 primaries");
		});
	});

	describe("Refunded → Transfer (2 aşama)", () => {
		it("Refunded primary with Transfer children", () => {
			const user = "0xuser";
			const events: ParsedEvent[] = [
				ev("t1", "Transfer", { from: user, to: CONTRACT, tokenId: 1 }, 40),
				ev("rf", "Refunded", { user, tokenId: 1 }, 41),
			].map((event) => ({ ...event, id: `${TX}-${event.logIndex}` }));

			const { groups } = computeGroups(events);

			assert.strictEqual(groups.length, 1);
			assert.strictEqual(groups[0]!.primary.type, "Refunded");
			assert.strictEqual(groups[0]!.related.length, 1);
			assert.strictEqual(groups[0]!.related[0]!.event.type, "Transfer");
		});
	});

	describe("ProceedsPaid", () => {
		it("single primary, no children", () => {
			const events: ParsedEvent[] = [
				ev("pp", "ProceedsPaid", { to: "0xrecipient", amount: "1000" }, 50),
			].map((event) => ({ ...event, id: `${TX}-${event.logIndex}` }));

			const { groups } = computeGroups(events);

			assert.strictEqual(groups.length, 1);
			assert.strictEqual(groups[0]!.primary.type, "ProceedsPaid");
			assert.strictEqual(groups[0]!.related.length, 0);
		});
	});

	describe("Sibling ordering (logIndex DESC)", () => {
		it("related events sorted by logIndex descending", () => {
			const buyer = "0xbuyer";
			const events: ParsedEvent[] = [
				ev("t1", "Transfer", { from: ADDRESS_ZERO, to: buyer, tokenId: 1 }, 10),
				ev("t2", "Transfer", { from: ADDRESS_ZERO, to: buyer, tokenId: 2 }, 12),
				ev("p1", "Purchased", { buyer, quantity: 2 }, 13),
			].map((event) => ({ ...event, id: `${TX}-${event.logIndex}` }));

			const { groups } = computeGroups(events);

			assert.strictEqual(groups.length, 1);
			const related = groups[0]!.related;
			assert.deepStrictEqual(
				related.map((nested) => nested.event.logIndex),
				[12, 10],
			);
		});
	});

	describe("Metadata", () => {
		it("metadataByEventId has groupPrimaryId and parentEventId for all events", () => {
			const buyer = "0xbuyer";
			const events: ParsedEvent[] = [
				ev("t1", "Transfer", { from: ADDRESS_ZERO, to: buyer, tokenId: 1 }, 1),
				ev("p1", "Purchased", { buyer, quantity: 1 }, 3),
			].map((event) => ({ ...event, id: `${TX}-${event.logIndex}` }));

			const { groups, metadataByEventId } = computeGroups(events);

			const primaryId = groups[0]!.primary.id;
			for (const event of events) {
				const meta = metadataByEventId.get(event.id);
				assert.ok(meta, `metadata for ${event.id}`);
				assert.strictEqual(meta!.groupPrimaryId, primaryId);
			}

			const transferMeta = metadataByEventId.get(`${TX}-1`);
			assert.strictEqual(transferMeta!.parentEventId, primaryId);
		});
	});

	describe("computeGroupsForTx", () => {
		it("handles empty array", () => {
			const groups = computeGroupsForTx([]);
			assert.strictEqual(groups.length, 0);
		});

		it("fallback when no primary events", () => {
			const events: ParsedEvent[] = [
				ev("t1", "Transfer", { from: ADDRESS_ZERO, to: "0xb", tokenId: 1 }, 1),
				ev("t2", "Transfer", { from: ADDRESS_ZERO, to: "0xb", tokenId: 2 }, 2),
			].map((event) => ({ ...event, id: `${TX}-${event.logIndex}` }));

			const groups = computeGroupsForTx(events);

			assert.strictEqual(groups.length, 1, "fallback group");
			assert.strictEqual(groups[0]!.primary.type, "Transfer", "last event as primary");
		});
	});
});
