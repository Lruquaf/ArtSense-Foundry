import { useState, useEffect, useCallback, useRef } from "react";
import { useActiveAccount, useActiveWalletChain } from "thirdweb/react";
import { waitForReceipt } from "thirdweb";
import { getClient } from "../web3";
import { getSafeServiceReadOnly } from "../safe/service";
import type { TransactionHistoryItem, OwnerFunction, TransactionMode } from "../tx-builder/types";

// Rate limiting for Safe transaction checks
const SAFE_TX_CHECK_CACHE_DURATION_MS = 30000; // 30 seconds cache per transaction
const SAFE_TX_CHECK_MIN_INTERVAL_MS = 5000; // Minimum 5 seconds between Safe API calls
const SAFE_TX_POLL_INTERVAL_MS = 60000; // Poll every 60 seconds (reduced frequency)
// Skip status check for Safe proposals younger than this (backend may not have indexed yet)
const SAFE_TX_INDEX_DELAY_MS = 15000; // 15 seconds

// Cache for Safe transaction status checks
const safeTxStatusCache = new Map<string, { status: "pending" | "executed"; executedHash?: string; timestamp: number }>();
let lastSafeApiCall = 0;
let rateLimitBackoffUntil = 0; // Timestamp until which we should back off due to rate limit

const STORAGE_KEY = "artsensev3_tx_history";
const STORAGE_EVENT_NAME = "artsensev3_tx_history_updated";
const MAX_HISTORY_ITEMS = 100; // Limit history size

/**
 * Hook to manage transaction history in localStorage
 */
export function useTxHistory() {
	const [history, setHistory] = useState<TransactionHistoryItem[]>([]);
	const lastLoadedRef = useRef<string>(""); // Track last loaded value to prevent loops
	const account = useActiveAccount();
	const chain = useActiveWalletChain();

	// Function to load history from localStorage
	const loadHistory = useCallback(() => {
		try {
			const stored = localStorage.getItem(STORAGE_KEY);
			
			// Skip if this is the same value we already loaded
			if (stored === lastLoadedRef.current) {
				return;
			}
			
			if (stored) {
				const parsed = JSON.parse(stored) as TransactionHistoryItem[];
				// Validate and filter out invalid entries
				const valid = parsed.filter(
					(item) =>
						item.id &&
						item.functionName &&
						item.hash &&
						item.timestamp &&
						item.status
				);
				
				// Update last loaded reference
				lastLoadedRef.current = stored;
				
				// Only update if different to prevent infinite loops
				setHistory((prev) => {
					const prevStr = JSON.stringify(prev);
					const validStr = JSON.stringify(valid);
					if (prevStr !== validStr) {
						return valid;
					}
					return prev;
				});
			} else {
				lastLoadedRef.current = "";
				setHistory((prev) => {
					if (prev.length > 0) {
						return [];
					}
					return prev;
				});
			}
		} catch (error) {
			console.error("[useTxHistory] Failed to load history:", error);
			setHistory([]);
			lastLoadedRef.current = "";
		}
	}, []);

	// Load history from localStorage on mount only
	useEffect(() => {
		loadHistory();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []); // Only run on mount

	// Listen for storage changes (cross-tab and same-tab sync)
	useEffect(() => {
		const handleStorageChange = (e: StorageEvent) => {
			if (e.key === STORAGE_KEY && e.newValue !== null) {
				loadHistory();
			}
		};

		const handleCustomEvent = () => {
			loadHistory();
		};

		// Listen for cross-tab changes (storage event)
		window.addEventListener("storage", handleStorageChange);
		// Listen for same-tab changes (custom event)
		window.addEventListener(STORAGE_EVENT_NAME, handleCustomEvent);

		return () => {
			window.removeEventListener("storage", handleStorageChange);
			window.removeEventListener(STORAGE_EVENT_NAME, handleCustomEvent);
		};
	}, [loadHistory]);

	// Save history to localStorage whenever it changes
	useEffect(() => {
		// Skip if empty history on initial mount
		if (history.length === 0) {
			const stored = localStorage.getItem(STORAGE_KEY);
			if (!stored) {
				return; // Don't write empty history if nothing was stored
			}
		}

		try {
			const currentStored = localStorage.getItem(STORAGE_KEY);
			const newValue = JSON.stringify(history);
			
			// Only update if different to prevent infinite loops
			if (currentStored !== newValue) {
				// Update last loaded reference before saving (to prevent this instance from reloading)
				lastLoadedRef.current = newValue;
				localStorage.setItem(STORAGE_KEY, newValue);
				// Dispatch custom event for same-tab sync (other instances will reload)
				window.dispatchEvent(new CustomEvent(STORAGE_EVENT_NAME));
			}
		} catch (error) {
			console.error("[useTxHistory] Failed to save history:", error);
		}
	}, [history]);

	/**
	 * Add a new transaction to history
	 */
	const addTransaction = useCallback(
		(
			functionName: OwnerFunction,
			hash: string,
			params?: Record<string, any>,
			mode?: TransactionHistoryItem["mode"],
			safeTxHash?: string,
			from?: string
		) => {
			const item: TransactionHistoryItem = {
				id: `${hash}-${Date.now()}`,
				functionName,
				hash,
				status: "pending",
				timestamp: Date.now(),
				params,
				mode,
				safeTxHash,
				from,
			};

			setHistory((prev) => {
				// Add to beginning and limit size
				const updated = [item, ...prev].slice(0, MAX_HISTORY_ITEMS);
				return updated;
			});

			return item.id;
		},
		[]
	);

	/**
	 * Update transaction status and/or executed hash
	 */
	const updateTransaction = useCallback(
		(
			hash: string,
			updates: {
				status?: TransactionHistoryItem["status"];
				executedTxHash?: string;
			}
		) => {
			setHistory((prev) =>
				prev.map((item) =>
					item.hash === hash
						? { ...item, ...updates }
						: item
				)
			);
		},
		[]
	);

	/**
	 * Clear all history
	 */
	const clearHistory = useCallback(() => {
		setHistory([]);
		localStorage.removeItem(STORAGE_KEY);
	}, []);

	/**
	 * Remove a specific transaction
	 */
	const removeTransaction = useCallback((id: string) => {
		setHistory((prev) => prev.filter((item) => item.id !== id));
	}, []);

	// Poll pending transactions to update their status
	useEffect(() => {
		if (!account || !chain || history.length === 0) return;

		const pendingEoaTxns = history.filter(
			(item) => item.status === "pending" && item.mode === "eoa" && !item.executedTxHash
		);
		
		const pendingSafeTxns = history.filter(
			(item) => item.status === "pending" && item.mode === "safe" && item.safeTxHash && !item.executedTxHash
		);

		if (pendingEoaTxns.length === 0 && pendingSafeTxns.length === 0) return;

		const checkPendingTransactions = async () => {
			// Check EOA transactions
			for (const tx of pendingEoaTxns) {
				try {
					const client = getClient();
					
					// Check if transaction receipt exists
					const receiptPromise = waitForReceipt({
						client,
						chain,
						transactionHash: tx.hash as `0x${string}`,
					});

					// Add timeout (30 seconds for quick check)
					const timeoutPromise = new Promise((_, reject) => {
						setTimeout(() => reject(new Error("Timeout")), 30000);
					});

					try {
						const receipt = await Promise.race([receiptPromise, timeoutPromise]) as any;
						
						if (receipt.status === "success") {
							updateTransaction(tx.hash, { status: "success" });
						} else {
							updateTransaction(tx.hash, { status: "error" });
						}
					} catch (err) {
						// Timeout or not found - transaction might still be pending
						// Don't update status, keep as pending
						console.log(`[useTxHistory] EOA transaction ${tx.hash} still pending or not found`);
					}
				} catch (err) {
					console.error(`[useTxHistory] Error checking EOA transaction ${tx.hash}:`, err);
				}
			}

			// Check Safe transactions with rate limiting
			const now = Date.now();
			
			// Skip if we're in rate limit backoff period
			if (now < rateLimitBackoffUntil) {
				console.log(`[useTxHistory] Skipping Safe transaction checks due to rate limit backoff until ${new Date(rateLimitBackoffUntil).toISOString()}`);
				return;
			}

			// Throttle Safe API calls
			if (now - lastSafeApiCall < SAFE_TX_CHECK_MIN_INTERVAL_MS) {
				return; // Skip this check, wait for next interval
			}

			// Check Safe transactions one at a time with delays
			for (const tx of pendingSafeTxns) {
				if (!tx.safeTxHash) continue;

				// Skip very recently added proposals (backend may not have indexed yet → 404)
				if (tx.timestamp && now - tx.timestamp < SAFE_TX_INDEX_DELAY_MS) {
					continue;
				}

				// Check cache first
				const cached = safeTxStatusCache.get(tx.safeTxHash);
				if (cached && now - cached.timestamp < SAFE_TX_CHECK_CACHE_DURATION_MS) {
					// Use cached result
					if (cached.status === "executed" && cached.executedHash) {
						updateTransaction(tx.hash, {
							status: "success",
							executedTxHash: cached.executedHash,
						});
					}
					continue;
				}

				// Throttle: wait before making API call
				if (now - lastSafeApiCall < SAFE_TX_CHECK_MIN_INTERVAL_MS) {
					await new Promise(resolve => setTimeout(resolve, SAFE_TX_CHECK_MIN_INTERVAL_MS - (now - lastSafeApiCall)));
				}
				
				try {
					lastSafeApiCall = Date.now();
					const safeService = getSafeServiceReadOnly();
					const safeTx = await safeService.getTransaction(tx.safeTxHash);
					
					if (safeTx.isExecuted) {
						// Transaction has been executed
						const executedHash = (safeTx as any).transactionHash || (safeTx as any).txHash;
						
						// Cache the result
						safeTxStatusCache.set(tx.safeTxHash, {
							status: "executed",
							executedHash: executedHash || undefined,
							timestamp: Date.now(),
						});
						
						if (executedHash) {
							updateTransaction(tx.hash, {
								status: "success",
								executedTxHash: executedHash,
							});
						} else {
							updateTransaction(tx.hash, { status: "success" });
						}
					} else {
						// Cache pending status
						safeTxStatusCache.set(tx.safeTxHash, {
							status: "pending",
							timestamp: Date.now(),
						});
					}
				} catch (err: unknown) {
					const errorMessage = err instanceof Error ? err.message : String(err);
					const isRateLimit =
						errorMessage.includes("429") ||
						errorMessage.includes("Too Many Requests") ||
						errorMessage.includes("rate limit");

					if (isRateLimit) {
						rateLimitBackoffUntil = Date.now() + 5 * 60 * 1000;
						console.warn(`[useTxHistory] Rate limit hit, backing off until ${new Date(rateLimitBackoffUntil).toISOString()}`);
						break;
					}

					// 404 / "No MultisigTransaction" = proposal just created, not indexed yet (or wrong API base). Treat as pending.
					const is404 =
						errorMessage.includes("404") ||
						errorMessage.includes("Not Found") ||
						errorMessage.includes("No MultisigTransaction");
					if (is404) {
						safeTxStatusCache.set(tx.safeTxHash, { status: "pending", timestamp: Date.now() });
						continue;
					}

					console.error(`[useTxHistory] Error checking Safe transaction ${tx.safeTxHash}:`, err);
				}
			}
		};

		// Check immediately
		checkPendingTransactions();

		// Poll every 60 seconds for pending transactions (reduced frequency to avoid rate limits)
		const interval = setInterval(checkPendingTransactions, SAFE_TX_POLL_INTERVAL_MS);

		return () => clearInterval(interval);
	}, [history, account, chain, updateTransaction]);

	return {
		history,
		addTransaction,
		updateTransaction,
		clearHistory,
		removeTransaction,
	};
}
