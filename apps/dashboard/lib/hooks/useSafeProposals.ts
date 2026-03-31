/**
 * useSafeProposals Hook (E-5: React Query migration)
 *
 * Fetches pending Safe transactions from the Safe Transaction Service.
 * Uses React Query for cache, deduplication, and HMR-safe state.
 *
 * Features:
 * - React Query cache (no module-level state)
 * - Automatic polling (every 60 seconds)
 * - Rate limiting protection (429 → 5 min backoff, throws on refetch during backoff)
 * - Error handling with user-friendly messages
 * - Filters transactions to only show ArtSenseV3 contract calls
 * - Handles batched transactions (extracts ArtSense transaction)
 *
 * @returns {Object} Hook state and refresh function
 * @returns {SafeProposal[]} proposals - Array of pending Safe proposals
 * @returns {boolean} isLoading - Loading state
 * @returns {string | null} error - Error message if any
 * @returns {Function} refresh - Manual refresh function
 */

import { useEffect, useState } from "react";
import { useActiveWalletChain } from "thirdweb/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getSafeServiceReadOnly } from "../safe/service";
import { getSafeCurrentNonce } from "../safe/client";
import { getSafeAddress, SAFE_CONFIG, isSafeConfigured } from "../safe/config";
import { getSafeMetadataWithCache } from "./useFunctionAccessGuard";
import { parseArtSenseCalldata, decodeMultiSendTransactions } from "../tx-builder/parse-calldata";
import { useArtSenseContractList } from "./useArtSenseContractList";
import { getFactoryAddress } from "../contracts";
import type { OwnerFunction } from "../tx-builder/types";

export interface SafeProposalSignature {
	signer: string;
	signature: string;
	signedAt: string | null;
}

export interface SafeProposal {
	safeTxHash: string;
	functionName: OwnerFunction | string | null;
	params: Record<string, unknown>;
	proposer: string;
	signatures: SafeProposalSignature[];
	/** K-2: Safe threshold (API'den; env fallback) */
	threshold: number;
	canExecute: boolean;
	/** True if this proposal's nonce matches the Safe's current nonce (only this one can be executed). */
	isNextInLine: boolean;
	nonce: number;
	submissionDate: string;
	to: string;
	contractName?: string;
	contractSymbol?: string;
	data: string;
	value: string;
	executedTxHash?: string | null;
	isBatch?: boolean;
	contractCount?: number;
}

const SAFE_PROPOSALS_QUERY_KEY = "safeProposals";
/** Stable empty array to avoid new reference on every render when data is undefined */
const EMPTY_PROPOSALS: SafeProposal[] = [];
const STALE_TIME_MS = 45000;
const REFETCH_INTERVAL_MS = 60000;
const INITIAL_LOAD_DELAY_MS = 1000;
const RATE_LIMIT_BACKOFF_MS = 5 * 60 * 1000;

/** Rate limit backoff - only remaining module state for 429 cooldown (E-6: not cleared on refresh) */
let rateLimitBackoffUntil = 0;

function getErrorStatus(err: unknown): number | undefined {
	if (!err || typeof err !== "object") return undefined;
	const e = err as Record<string, unknown>;
	if (typeof e.status === "number") return e.status;
	if (e.cause && typeof e.cause === "object" && "status" in e.cause) {
		return (e.cause as { status?: number }).status;
	}
	if (e.response && typeof e.response === "object" && "status" in e.response) {
		return (e.response as { status?: number }).status;
	}
	return undefined;
}

function is429Error(err: unknown): boolean {
	const status = getErrorStatus(err);
	const msg = err instanceof Error ? err.message : String(err);
	return (
		status === 429 ||
		msg.includes("429") ||
		msg.includes("Too Many Requests") ||
		msg.includes("rate limit")
	);
}

function is404Error(err: unknown): boolean {
	const status = getErrorStatus(err);
	const msg = err instanceof Error ? err.message : String(err);
	return (
		status === 404 ||
		msg.includes("404") ||
		msg.includes("Not Found") ||
		(msg === "Error" && String(err).includes("404"))
	);
}

function buildContractMap(contractList: { artsense: string; name: string; symbol: string }[]) {
	const map = new Map<string, { name: string; symbol: string }>();
	for (const c of contractList) {
		map.set(c.artsense.toLowerCase(), { name: c.name, symbol: c.symbol });
	}
	try {
		const factory = getFactoryAddress().toLowerCase();
		map.set(factory, { name: "ArtSenseFactory", symbol: "" });
	} catch {
		// Factory not configured
	}
	return map;
}

async function fetchSafeProposals(
	safeAddress: string,
	contractList: { artsense: string; name: string; symbol: string }[],
	chainId?: number
): Promise<SafeProposal[]> {
	const now = Date.now();
	if (now < rateLimitBackoffUntil) {
		throw new Error(
			`Rate limited. Retry after ${Math.ceil((rateLimitBackoffUntil - now) / 1000)}s`
		);
	}

	const contractMap = buildContractMap(contractList);
	const multiSendAddress = SAFE_CONFIG.CONTRACT_ADDRESSES.multiSendAddress.toLowerCase();
	const multiSendCallOnlyAddress = SAFE_CONFIG.CONTRACT_ADDRESSES.multiSendCallOnlyAddress.toLowerCase();

	// K-2: Threshold API'den; env fallback getSafeMetadataWithCache içinde
	const { threshold } = await getSafeMetadataWithCache(safeAddress, chainId);

	const safeService = getSafeServiceReadOnly();
	const [response, currentNonce] = await Promise.all([
		safeService.getPendingTransactions(safeAddress),
		getSafeCurrentNonce().catch(() => null),
	]);

	const results = response.results ?? [];

	const formatted: SafeProposal[] = results
		.filter((tx: { to?: string | null; data?: string | null; transactions?: Array<{ to?: string | null }> | null }) => {
			const txTo = (tx.to ?? "").toLowerCase();
			if (contractMap.has(txTo)) return true;
			if (tx.transactions?.length) {
				return tx.transactions.some((t) => contractMap.has((t.to ?? "").toLowerCase()));
			}
			if (txTo === multiSendAddress || txTo === multiSendCallOnlyAddress) {
				const inner = decodeMultiSendTransactions(tx.data ?? "0x");
				return inner.some((t) => contractMap.has((t.to ?? "").toLowerCase()));
			}
			return false;
		})
		.map((tx: {
			safeTxHash?: string | null;
			confirmations?: Array<{ owner: string; signature: string; submissionDate?: string | null }> | null;
			proposer?: string | null;
			creator?: string | null;
			safe?: string | null;
			nonce?: number | string | null;
			submissionDate?: string | null;
			to?: string | null;
			data?: string | null;
			value?: string | null;
			transactions?: Array<{ to: string; data: string; value: string }> | null;
			transactionHash?: string | null;
		}) => {
			let txData = tx.data ?? "0x";
			let txTo = tx.to ?? "";
			let txValue = tx.value ?? "0";
			let isBatch = false;
			let contractCount = 0;

			if (tx.transactions?.length) {
				const artSenseTxs = tx.transactions.filter((t) =>
					contractMap.has((t.to ?? "").toLowerCase())
				);
				contractCount = artSenseTxs.length;
				isBatch = contractCount > 1;
				const artSenseTx = artSenseTxs[0];
				if (artSenseTx) {
					txData = artSenseTx.data ?? "0x";
					txTo = artSenseTx.to ?? "";
					txValue = artSenseTx.value ?? "0";
				}
			} else {
				const txToLower = (tx.to ?? "").toLowerCase();
				if (txToLower === multiSendAddress || txToLower === multiSendCallOnlyAddress) {
					const inner = decodeMultiSendTransactions(tx.data ?? "0x");
					const artSenseInners = inner.filter((t) =>
						contractMap.has((t.to ?? "").toLowerCase())
					);
					contractCount = artSenseInners.length;
					isBatch = contractCount > 1;
					const artSenseInner = artSenseInners[0];
					if (artSenseInner) {
						txData = artSenseInner.data ?? "0x";
						txTo = artSenseInner.to ?? "";
						txValue = artSenseInner.value ?? "0";
					}
				}
			}

			const contractInfo = contractMap.get(txTo.toLowerCase());
			const { functionName, params } = parseArtSenseCalldata(txData);
			const confirmations = tx.confirmations ?? [];
			const nonce = typeof tx.nonce === "string" ? parseInt(tx.nonce, 10) : (tx.nonce ?? 0);
			const canExecute = confirmations.length >= threshold;
			const isNextInLine = currentNonce !== null && nonce === currentNonce;

			return {
				safeTxHash: tx.safeTxHash ?? "",
				functionName,
				params,
				proposer: tx.proposer ?? tx.creator ?? tx.safe ?? "",
				signatures: confirmations.map((c: { owner: string; signature: string; submissionDate?: string | null }) => ({
					signer: c.owner,
					signature: c.signature,
					signedAt: c.submissionDate ?? null,
				})),
				threshold,
				canExecute,
				isNextInLine,
				nonce,
				submissionDate: tx.submissionDate ?? "",
				to: txTo,
				contractName: contractInfo?.name,
				contractSymbol: contractInfo?.symbol,
				data: txData,
				value: txValue,
				executedTxHash: tx.transactionHash ?? null,
				...(isBatch && contractCount > 0 && { isBatch, contractCount }),
			};
		})
		.sort((a, b) => a.nonce - b.nonce);

	return formatted;
}

export function useSafeProposals() {
	const { list: contractList } = useArtSenseContractList();
	const queryClient = useQueryClient();
	const chain = useActiveWalletChain();
	const [ready, setReady] = useState(false);

	const safeAddress = isSafeConfigured() ? getSafeAddress() : null;
	const enabled = !!safeAddress && ready;

	// INITIAL_LOAD_DELAY: wait 1s before first fetch
	useEffect(() => {
		const t = setTimeout(() => setReady(true), INITIAL_LOAD_DELAY_MS);
		return () => clearTimeout(t);
	}, []);

	const contractListKey = contractList
		.map((c) => c.artsense.toLowerCase())
		.sort()
		.join(",");
	const queryKey = [
		SAFE_PROPOSALS_QUERY_KEY,
		safeAddress?.toLowerCase(),
		contractListKey,
		chain?.id ?? "no-chain",
	] as const;

	const {
		data: proposals = EMPTY_PROPOSALS,
		isFetching,
		isError,
		error,
		refetch,
		dataUpdatedAt,
	} = useQuery({
		queryKey,
		queryFn: async () => {
			if (!safeAddress) return [];
			try {
				return await fetchSafeProposals(safeAddress, contractList, chain?.id);
			} catch (err) {
				if (is429Error(err)) {
					rateLimitBackoffUntil = Date.now() + RATE_LIMIT_BACKOFF_MS;
					throw new Error(
						`Rate limited. Retry after ${Math.ceil(RATE_LIMIT_BACKOFF_MS / 1000)}s`
					);
				}
				if (is404Error(err)) {
					return [];
				}
				throw err;
			}
		},
		enabled,
		staleTime: STALE_TIME_MS,
		refetchInterval: (query) => {
			if (Date.now() < rateLimitBackoffUntil) return false;
			return REFETCH_INTERVAL_MS;
		},
		retry: (failureCount, err) => !is429Error(err) && failureCount < 2,
		retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 10000),
		placeholderData: (previousData) => previousData,
	});

	// safe_proposal_created: invalidate after delay for Safe API indexing
	useEffect(() => {
		if (typeof window === "undefined") return;
		const handler = () => {
			setTimeout(() => {
				queryClient.invalidateQueries({ queryKey: [SAFE_PROPOSALS_QUERY_KEY] });
			}, 1500);
		};
		window.addEventListener("safe_proposal_created", handler);
		return () => window.removeEventListener("safe_proposal_created", handler);
	}, [queryClient]);

	const errorMessage =
		isError && error instanceof Error ? error.message : isError ? "Failed to fetch proposals" : null;

	// isInitialLoading: true until first successful fetch (includes initial delay + fetch)
	const isInitialLoading =
		(!ready || isFetching) && dataUpdatedAt === 0 && proposals.length === 0;

	// When not configured or no safe address, return empty (query is disabled)
	if (!isSafeConfigured() || !safeAddress) {
		return {
			proposals: EMPTY_PROPOSALS,
			isLoading: false,
			isInitialLoading: false,
			error: null,
			refresh: () => {},
		};
	}

	return {
		proposals,
		isLoading: isFetching,
		isInitialLoading,
		error: errorMessage,
		refresh: refetch,
	};
}
