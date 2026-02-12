import { useState, useEffect, useCallback, useRef } from "react";
import type { TransactionHistoryItem, OwnerFunction } from "../tx-builder/types";

const STORAGE_KEY = "artsensev2_tx_history";
const STORAGE_EVENT_NAME = "artsensev2_tx_history_updated";
const MAX_HISTORY_ITEMS = 100; // Limit history size

/**
 * Hook to manage transaction history in localStorage
 */
export function useTxHistory() {
	const [history, setHistory] = useState<TransactionHistoryItem[]>([]);
	const lastLoadedRef = useRef<string>(""); // Track last loaded value to prevent loops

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
			params?: Record<string, any>
		) => {
			const item: TransactionHistoryItem = {
				id: `${hash}-${Date.now()}`,
				functionName,
				hash,
				status: "pending",
				timestamp: Date.now(),
				params,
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
	 * Update transaction status
	 */
	const updateTransaction = useCallback(
		(hash: string, status: TransactionHistoryItem["status"]) => {
			setHistory((prev) =>
				prev.map((item) =>
					item.hash === hash ? { ...item, status } : item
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

	return {
		history,
		addTransaction,
		updateTransaction,
		clearHistory,
		removeTransaction,
	};
}
