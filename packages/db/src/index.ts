export { prisma } from "./client.js";
export { addEvent, addBatchEvents, getEvents, getEventsByTxHashes, getMinBlockNumber, getMaxBlockNumber } from "./events.js";
export { getEventStats, backfillEventStats } from "./event-stats.js";
export { serializeEventArgs } from "./serialize.js";
export {
	getSystemStatus,
	setWebhookError,
	clearWebhookError,
	setBackfillError,
	clearBackfillError,
} from "./system-status.js";
export { createAlert, getAlerts, markAlertAsRead, markAllAlertsAsRead } from "./alerts.js";
export {
	addKnownContract,
	getKnownContracts,
	getKnownContract,
	getKnownContractsList,
	getLastProcessedBlock,
	updateLastProcessedBlock,
} from "./contracts.js";
export { getLastBackfillBlock, setLastBackfillBlock } from "./backfill-state.js";
export {
	getAddressBook,
	getAddressBookEntry,
	createAddressBookEntry,
	updateAddressBookEntry,
	deleteAddressBookEntry,
	resolveAddresses,
} from "./address-book.js";
export type {
	AddressBookEntry,
	CreateAddressBookInput,
	UpdateAddressBookInput,
} from "./address-book.js";
export {
	createDeployIntent,
	linkDeployIntentToTx,
	findDeployIntentByTxHash,
	findDeployIntentBySafeTxHash,
	enqueueVerifyJob,
	getPendingVerifyJobs,
	getConstructorArgsForJob,
	updateVerifyJobStatus,
	getVerifyJobStatus,
	resetVerifyJob,
} from "./verify.js";
export type {
	VerifyStatus,
	VerifyJobRow,
	CreateDeployIntentInput,
} from "./verify.js";
export type {
	GetEventsFilters,
	GetEventsResult,
	AddBatchEventsOptions,
} from "./events.js";
export type {
	GetEventStatsFilters,
	EventStatsResult,
} from "./event-stats.js";
export type { EventType, ParsedEvent, EventGroupMetadata } from "./types.js";
export type { SystemStatusData } from "./system-status.js";
export type {
	CreateAlertInput,
	GetAlertsFilters,
	GetAlertsResult,
	AlertType,
	AlertSeverity,
} from "./alerts.js";
export {
	getActiveAdmins,
	getAdminByAddress,
	isActiveAdmin,
	getActiveAdminCount,
	addAdminWallet,
	deactivateAdminWallet,
	createSiweNonce,
	consumeSiweNonce,
	cleanExpiredNonces,
	bootstrapInitialAdmin,
} from "./auth.js";
export type { AdminWalletRow } from "./auth.js";
