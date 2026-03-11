// Thin re-export of the shared event grouping core.
// All logic lives in @fragmented-art/event-grouping so that
// worker (backfill/webhook) ve dashboard aynı algoritmayı kullanır.

export {
	PRIMARY_EVENTS,
	INTERNAL_EVENTS,
	type NestedEvent,
	type GroupedEvent,
	type EventGroupMetadata,
	type ComputeGroupsResult,
	computeGroupsForTx,
	computeGroups,
} from "@fragmented-art/event-grouping";
