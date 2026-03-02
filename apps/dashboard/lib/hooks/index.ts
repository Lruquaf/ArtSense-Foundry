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

export { useRefundWindow } from "./useRefundWindow";
export { useSupplyInfo } from "./useSupplyInfo";
export { useTokenInfo } from "./useTokenInfo";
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
export { useGasEstimate } from "./useGasEstimate";
export { useAuditLog } from "./useAuditLog";
export { useTransactionCard } from "./useTransactionCard";
export { useContractState } from "./useContractState";
export { usePaymentToken } from "./usePaymentToken";
export { useWalletLimitExcluded, useWalletLimitExcludedBatch } from "./useWalletLimitExcluded";
export { useExcludedWallets } from "./useExcludedWallets";
export {
	useTokenInfoByTokenId,
	type TokenInfoResult,
} from "./useTokenInfoByTokenId";
export { useSafeWallet } from "./useSafeWallet";
export {
	useSafeProposals,
	type SafeProposal,
	type SafeProposalSignature,
} from "./useSafeProposals";
export { useSafeTransaction } from "./useSafeTransaction";
