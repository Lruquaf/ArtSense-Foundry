/**
 * useSafeProposals Hook
 *
 * Fetches pending Safe transactions from the Safe Transaction Service.
 * Parses calldata to extract function name and params for display.
 * 
 * Features:
 * - Automatic polling (every 15 seconds)
 * - Rate limiting protection (5 second cache, 2 second throttle)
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

import { useEffect, useState, useCallback, useRef } from "react";
import { getSafeServiceReadOnly } from "../safe/service";
import { getSafeCurrentNonce } from "../safe/client";
import { getSafeAddress, SAFE_CONFIG, isSafeConfigured } from "../safe/config";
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
	canExecute: boolean;
	/** True if this proposal's nonce matches the Safe's current nonce (only this one can be executed). */
	isNextInLine: boolean;
	nonce: number;
	submissionDate: string;
	to: string; // Contract address (ilk hedef; batch'te temsili)
	contractName?: string; // Contract name (from Factory)
	contractSymbol?: string; // Contract symbol (from Factory)
	data: string;
	value: string;
	executedTxHash?: string | null; // On-chain transaction hash after Safe execution
	/** Batch (MultiSend): aynı fonksiyon birden fazla kontrata uygulanıyor */
	isBatch?: boolean;
	/** Batch'te etkilenen kontrat sayısı */
	contractCount?: number;
}

/**
 * Fetch and parse pending Safe proposals for the configured Safe
 */
// Rate limiting: Conservative values to avoid 429 from Safe API
const CACHE_DURATION_MS = 45000; // 45 seconds - use cache longer before refetch
const MIN_REQUEST_INTERVAL_MS = 10000; // 10 seconds minimum between any requests
const POLL_INTERVAL_MS = 60000; // 60 seconds - auto-refresh less often to avoid rate limits
const INITIAL_LOAD_DELAY_MS = 1000; // Delay before initial API call to show cache first

let lastRequestTime = 0;
let cachedProposals: SafeProposal[] | null = null;
let cacheTimestamp = 0;
let pendingRequest: Promise<SafeProposal[]> | null = null;
let rateLimitBackoffUntil = 0; // Timestamp until which we should back off due to rate limit

// Global listeners so all hook instances stay in sync with cachedProposals
type ProposalsListener = (proposals: SafeProposal[]) => void;
let proposalListeners: ProposalsListener[] = [];

function notifyProposalListeners(next: SafeProposal[]) {
	cachedProposals = next;
	cacheTimestamp = Date.now();
	for (const listener of proposalListeners) {
		listener(next);
	}
}

export function useSafeProposals() {
	const { list: contractList } = useArtSenseContractList();
	const [proposals, setProposals] = useState<SafeProposal[]>([]);
	const [isLoading, setIsLoading] = useState(true); // Start with true for initial load
	const [error, setError] = useState<string | null>(null);
	const isMountedRef = useRef(true);
	const hasInitialLoadRef = useRef(false); // Track if we've done initial load

	// Register this hook instance as a listener so it updates whenever any fetch refreshes cachedProposals
	useEffect(() => {
		const listener: ProposalsListener = (next) => {
			if (isMountedRef.current) {
				setProposals(next);
			}
		};
		proposalListeners.push(listener);
		// If we already have cached data, sync immediately
		if (cachedProposals) {
			setProposals(cachedProposals);
			setIsLoading(false);
			setError(null);
		}
		return () => {
			proposalListeners = proposalListeners.filter((l) => l !== listener);
		};
	}, []);

	const fetchProposals = useCallback(async (skipCache = false) => {
		if (!isSafeConfigured()) {
			if (isMountedRef.current) {
				setProposals([]);
				setIsLoading(false);
				setError(null);
			}
			return;
		}

		const safeAddress = getSafeAddress();

		if (!safeAddress) {
			if (isMountedRef.current) {
				setProposals([]);
				setIsLoading(false);
				setError(null);
			}
			return;
		}

		// Build a map of contract addresses to names/symbols for quick lookup
		const contractMap = new Map<string, { name: string; symbol: string }>();
		for (const contract of contractList) {
			contractMap.set(contract.artsense.toLowerCase(), {
				name: contract.name,
				symbol: contract.symbol,
			});
		}

		// Include factory address so factory proposals (createArtSense) are surfaced.
		// This ensures hasPendingSafeProposal is accurate on the Factory page.
		let factoryAddressLower: string | null = null;
		try {
			factoryAddressLower = getFactoryAddress().toLowerCase();
			contractMap.set(factoryAddressLower, { name: "ArtSenseFactory", symbol: "" });
		} catch {
			// Factory not configured — skip
		}

		const multiSendAddress = SAFE_CONFIG.CONTRACT_ADDRESSES.multiSendAddress.toLowerCase();
		const multiSendCallOnlyAddress = SAFE_CONFIG.CONTRACT_ADDRESSES.multiSendCallOnlyAddress.toLowerCase();

		const now = Date.now();

		// Check rate limit backoff
		if (now < rateLimitBackoffUntil) {
			// Use cached data if available
			if (cachedProposals && isMountedRef.current) {
				setProposals(cachedProposals);
				setIsLoading(false);
				setError(`Rate limited. Showing cached data. Retry after ${Math.ceil((rateLimitBackoffUntil - now) / 1000)}s`);
			}
			return;
		}

		// Check cache first (unless explicitly skipped)
		if (!skipCache && cachedProposals && now - cacheTimestamp < CACHE_DURATION_MS) {
			if (isMountedRef.current) {
				setProposals(cachedProposals);
				setIsLoading(false);
				setError(null);
			}
			// Still refresh in background if cache is getting old
			if (now - cacheTimestamp > CACHE_DURATION_MS / 2) {
				// Cache is more than half expired, refresh in background
				setTimeout(() => fetchProposals(true), 0);
			}
			return;
		}

		// Throttle requests
		const timeSinceLastRequest = now - lastRequestTime;
		if (timeSinceLastRequest < MIN_REQUEST_INTERVAL_MS) {
			// If we have cached data, use it
			if (cachedProposals && isMountedRef.current) {
				setProposals(cachedProposals);
				setIsLoading(false);
			}
			return;
		}

		// If there's a pending request, wait for it
		if (pendingRequest) {
			try {
				const result = await pendingRequest;
				if (isMountedRef.current) {
					setProposals(result);
					setIsLoading(false);
				}
				return;
			} catch {
				// If pending request fails, continue with new request
			}
		}

		lastRequestTime = now;
		if (isMountedRef.current) {
			// Only set loading if we don't have cached data to show
			if (!cachedProposals || skipCache) {
				setIsLoading(true);
			}
			setError(null);
		}

		// Create pending request promise
		pendingRequest = (async () => {
			try {
				const safeService = getSafeServiceReadOnly();
				const [response, currentNonce] = await Promise.all([
					safeService.getPendingTransactions(safeAddress),
					getSafeCurrentNonce().catch(() => null),
				]);

			const results = response.results ?? [];

			const formatted: SafeProposal[] = results
				.filter((tx: { to?: string | null; data?: string | null; transactions?: Array<{ to?: string | null }> | null }) => {
					// Show transactions to any ArtSense contract (not just selected one)
					const txTo = (tx.to ?? "").toLowerCase();
					const hasArtSenseTarget = contractMap.has(txTo);
					if (hasArtSenseTarget) return true;
					// Check batched transactions (API decoded)
					if (tx.transactions?.length) {
						return tx.transactions.some((t) => contractMap.has((t.to ?? "").toLowerCase()));
					}
					// Batch (MultiSend): tx.to = MultiSend, decode tx.data to find ArtSense targets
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
					isExecuted?: boolean | null;
				}) => {
					// Safe can have batched transactions - find first ArtSense transaction
					let txData = tx.data ?? "0x";
					let txTo = tx.to ?? "";
					let txValue = tx.value ?? "0";
					let isBatch = false;
					let contractCount = 0;

					if (tx.transactions?.length) {
						const artSenseTxs = tx.transactions.filter(
							(t) => contractMap.has((t.to ?? "").toLowerCase())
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
						// MultiSend batch: decode tx.data to get ArtSense inner txs
						const txToLower = (tx.to ?? "").toLowerCase();
						if (txToLower === multiSendAddress || txToLower === multiSendCallOnlyAddress) {
							const inner = decodeMultiSendTransactions(tx.data ?? "0x");
							const artSenseInners = inner.filter((t) => contractMap.has((t.to ?? "").toLowerCase()));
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

					// Get contract info from map
					const contractInfo = contractMap.get(txTo.toLowerCase());

					const { functionName, params } = parseArtSenseCalldata(txData);
					const confirmations = tx.confirmations ?? [];
					const threshold = SAFE_CONFIG.THRESHOLD;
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
				// Sort by nonce ascending so the next-in-line (execution order) proposal appears first
				.sort((a, b) => a.nonce - b.nonce);

				// Cache the results and notify all listeners
				notifyProposalListeners(formatted);
				return formatted;
			} catch (err: unknown) {
				// Handle rate limiting (429)
				const status =
					err && typeof err === "object" && "status" in err
						? (err as { status?: number }).status
						: err && typeof err === "object" && "cause" in err && (err as { cause?: { status?: number } }).cause
							? (err as { cause: { status?: number } }).cause.status
							: undefined;
				const msg = err instanceof Error ? err.message : String(err);
				const is404 =
					status === 404 ||
					msg.includes("404") ||
					msg.includes("Not Found") ||
					(msg === "Error" && String(err).includes("404"));
				const is429 =
					status === 429 ||
					msg.includes("429") ||
					msg.includes("Too Many Requests") ||
					msg.includes("rate limit");

				if (is404) {
					if (isMountedRef.current) {
						setError(null);
						setProposals([]);
					}
					return [];
				} else if (is429) {
					// Rate limited - set backoff period (5 minutes)
					rateLimitBackoffUntil = Date.now() + 5 * 60 * 1000;
					
					// Use cached data if available, otherwise show error
					if (cachedProposals && isMountedRef.current) {
						setProposals(cachedProposals);
						setIsLoading(false);
						setError(`Rate limited. Showing cached data. Retry after ${Math.ceil((rateLimitBackoffUntil - Date.now()) / 1000)}s`);
					} else if (isMountedRef.current) {
						setIsLoading(false);
						setError("Too many requests. Please wait a moment and try again.");
						setProposals([]);
					}
					return cachedProposals || [];
				} else {
					console.error("[useSafeProposals] Failed to fetch:", err);
					if (isMountedRef.current) {
						setError(msg || "Failed to fetch proposals");
						setProposals([]);
					}
					return [];
				}
			} finally {
				pendingRequest = null;
				if (isMountedRef.current) {
					setIsLoading(false);
				}
			}
		})();

		// Wait for the request
		try {
			await pendingRequest;
		} catch {
			// Error already handled in promise
		}
	}, [contractList]);

	useEffect(() => {
		isMountedRef.current = true;
		return () => {
			isMountedRef.current = false;
		};
	}, []);

	useEffect(() => {
		// On initial mount, show cached data immediately if available
		if (!hasInitialLoadRef.current && cachedProposals) {
			setProposals(cachedProposals);
			setIsLoading(false);
		}

		// Proposal oluşturulduğunda (batch dahil) pending listesini kısa bir gecikmeyle yenile
		const onProposalCreated = () => {
			// Safe Transaction Service'in yeni işlemi indekslemesi için küçük bir bekleme
			setTimeout(() => {
				fetchProposals(true);
			}, 1500);
		};
		if (typeof window !== "undefined") {
			window.addEventListener("safe_proposal_created", onProposalCreated);
		}

		// Initial load: delay API call to show cache first, then refresh in background
		const initialLoadTimer = setTimeout(() => {
			hasInitialLoadRef.current = true;
			fetchProposals();
		}, INITIAL_LOAD_DELAY_MS);

		// Poll at 60s interval to avoid 429; skip if in backoff
		const interval = setInterval(() => {
			if (Date.now() >= rateLimitBackoffUntil) {
				fetchProposals();
			}
		}, POLL_INTERVAL_MS);

		return () => {
			if (typeof window !== "undefined") {
				window.removeEventListener("safe_proposal_created", onProposalCreated);
			}
			clearTimeout(initialLoadTimer);
			clearInterval(interval);
			// Do NOT set isMountedRef.current = false here: this cleanup runs when
			// fetchProposals identity changes (e.g. selectedContract changes). If we set
			// isMountedRef to false, the in-flight or next request's finally block would
			// skip setIsLoading(false), leaving the UI stuck on "Loading/Refreshing".
			// Only the unmount effect (empty deps) should set isMountedRef = false.
		};
	}, [fetchProposals]);

	const refresh = useCallback(() => {
		// Clear rate limit backoff for manual refresh
		rateLimitBackoffUntil = 0;
		// Force refresh by skipping cache
		fetchProposals(true);
	}, [fetchProposals]);

	return {
		proposals,
		isLoading,
		error,
		refresh,
	};
}
