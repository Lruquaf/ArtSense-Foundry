export { prisma } from "./client.js";
export { addEvent, addBatchEvents, getEvents, getEventsByTxHashes, addBatchFromBackfill, getMinBlockNumber, getMaxBlockNumber } from "./events.js";
export { getEventStats, backfillEventStats } from "./event-stats.js";
export { serializeEventArgs } from "./serialize.js";
export {
	getSystemStatus,
	setWebhookError,
	clearWebhookError,
	setBackfillError,
	clearBackfillError,
} from "./system-status.js";
export { createAlert, getAlerts } from "./alerts.js";
export {
	addKnownContract,
	getKnownContracts,
	getKnownContract,
	getKnownContractsList,
	getLastProcessedBlock,
	updateLastProcessedBlock,
} from "./contracts.js";
export { getLastBackfillBlock, setLastBackfillBlock } from "./backfill-state.js";
export type {
	GetEventsFilters,
	GetEventsResult,
	AddBatchEventsOptions,
	AddBatchFromBackfillOptions,
} from "./events.js";
export type {
	GetEventStatsFilters,
	EventStatsResult,
} from "./event-stats.js";
export type { EventType, ParsedEvent } from "./types.js";
export type { SystemStatusData } from "./system-status.js";
export type {
	CreateAlertInput,
	GetAlertsFilters,
	GetAlertsResult,
	AlertType,
	AlertSeverity,
} from "./alerts.js";
