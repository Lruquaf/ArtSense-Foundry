/**
 * Centralized contract state hooks
 *
 * All hooks use React Query caching to prevent duplicate RPC calls.
 * Multiple components can use these hooks without causing additional network requests.
 */

export { useContractStates } from "./useContractStates";
export type { ContractStates } from "./useContractStates";
export {
	useArtSenseContractList,
	SELECTED_CONTRACT_STORAGE_KEY,
} from "./useArtSenseContractList";
export type { ArtSenseContractItem } from "./useArtSenseContractList";

export { useSystemStatus } from "./useSystemStatus";
export { useEventStats } from "./useEventStats";
export type { UseEventStatsParams } from "./useEventStats";
export { useEventStream } from "./useEventStream";
export type { UseEventStreamParams } from "./useEventStream";
export { useAlerts } from "./useAlerts";
export type { UseAlertsParams } from "./useAlerts";
export { useAlertStream } from "./useAlertStream";
export type { UseAlertStreamParams } from "./useAlertStream";
export { useTxBuilder } from "./useTxBuilder";
export { useBatchTxBuilder } from "./useBatchTxBuilder";
export { useTransactionStatus } from "./useTransactionStatus";
export { useAuditLog } from "./useAuditLog";
export type { AuditLog, UseAuditLogOptions } from "./useAuditLog";
export { useFunctionAccessGuard } from "./useFunctionAccessGuard";
export { useTransactionMode } from "./useTransactionMode";
export { useTransactionCard } from "./useTransactionCard";
export {
	useContractState,
	contractStateQueryKey,
	type ContractState,
	type ContractStateValue,
} from "./useContractState";
export { usePaymentToken } from "./usePaymentToken";
export { useWalletMintCapacity } from "./useWalletMintCapacity";
export { useTokenDetails } from "./useTokenDetails";

export { useSafeWallet } from "./useSafeWallet";
export { useSafeMetadata } from "./useSafeMetadata";
export {
	useSafeProposals,
	type SafeProposal,
	type SafeProposalSignature,
} from "./useSafeProposals";
export { useSafeTransaction } from "./useSafeTransaction";

export { useAuth } from "./useAuth";
export type { AuthAdmin } from "./useAuth";

export { useAdminWallets } from "./useAdminWallets";
export type { AdminWallet } from "./useAdminWallets";
