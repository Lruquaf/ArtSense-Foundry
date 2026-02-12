"use client";

import { useState, useEffect } from "react";
import { useTxHistory } from "@/lib/hooks";
import type { TransactionHistoryItem } from "@/lib/tx-builder/types";

const ETHERSCAN_BASE = "https://sepolia.etherscan.io";
const MAX_DISPLAY_ITEMS = 5; // Show last 5 transactions

function shortenAddress(address: string): string {
	if (!address) return "";
	if (address.length < 10) return address;
	return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function formatTimeAgo(timestamp: number): string {
	const seconds = Math.floor((Date.now() - timestamp) / 1000);
	if (seconds < 60) return `${seconds}s ago`;
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return `${minutes}m ago`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours}h ago`;
	const days = Math.floor(hours / 24);
	return `${days}d ago`;
}

function getStatusIcon(status: TransactionHistoryItem["status"]): string {
	switch (status) {
		case "pending":
			return "⏳";
		case "success":
			return "✅";
		case "error":
			return "❌";
		default:
			return "⚪";
	}
}

function getStatusColor(status: TransactionHistoryItem["status"]): string {
	switch (status) {
		case "pending":
			return "text-amber-600 dark:text-amber-400";
		case "success":
			return "text-green-600 dark:text-green-400";
		case "error":
			return "text-red-600 dark:text-red-400";
		default:
			return "text-neutral-500 dark:text-neutral-400";
	}
}

export function TransactionHistoryWidget() {
	const { history } = useTxHistory();
	const [expanded, setExpanded] = useState(false);

	// Get recent transactions (last MAX_DISPLAY_ITEMS)
	const recentTransactions = history.slice(0, MAX_DISPLAY_ITEMS);
	const hasMore = history.length > MAX_DISPLAY_ITEMS;

	return (
		<div className="rounded-lg border border-neutral-200 bg-white dark:bg-neutral-950 dark:border-neutral-800 overflow-hidden shadow-sm">
			{history.length === 0 && (
				<div className="px-3 py-4 text-center">
					<p className="text-xs text-neutral-500 dark:text-neutral-400">
						No transaction history yet
					</p>
					<p className="text-[10px] text-neutral-400 dark:text-neutral-500 mt-0.5">
						Transactions will appear here
					</p>
				</div>
			)}
			{history.length > 0 && (
				<>
					{/* Header */}
					<div
						className="px-3 py-2 bg-neutral-50 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 cursor-pointer hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
						onClick={() => setExpanded(!expanded)}
					>
						<div className="flex items-center justify-between">
							<div className="flex items-center gap-1.5">
								<span className="text-xs">📜</span>
								<h3 className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
									Recent Transactions
								</h3>
								<span className="text-xs text-neutral-500 dark:text-neutral-400">
									({history.length})
								</span>
							</div>
							<span className="text-xs text-neutral-500 dark:text-neutral-400">
								{expanded ? "▲" : "▼"}
							</span>
						</div>
					</div>

					{/* Transaction List - Only show when expanded */}
					{expanded && (
						<div className="max-h-80 overflow-y-auto">
							{recentTransactions.map((tx) => (
								<a
									key={tx.id}
									href={`${ETHERSCAN_BASE}/tx/${tx.hash}`}
									target="_blank"
									rel="noreferrer"
									className="block px-3 py-1.5 border-b border-neutral-100 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-900 transition-colors last:border-b-0"
									onClick={(e) => e.stopPropagation()}
								>
									<div className="flex items-start justify-between gap-2">
										<div className="flex-1 min-w-0">
											<div className="flex items-center gap-1.5">
												<span className="text-xs">{getStatusIcon(tx.status)}</span>
												<span className="text-xs font-medium text-neutral-900 dark:text-neutral-100 truncate">
													{tx.functionName}
												</span>
											</div>
											<div className="mt-0.5 flex items-center gap-1.5">
												<span className="text-[10px] font-mono text-neutral-500 dark:text-neutral-400">
													{shortenAddress(tx.hash)}
												</span>
												<span className="text-[10px] text-neutral-400 dark:text-neutral-500">
													{formatTimeAgo(tx.timestamp)}
												</span>
											</div>
										</div>
										<span
											className={`text-[10px] font-medium ${getStatusColor(tx.status)} whitespace-nowrap`}
										>
											{tx.status}
										</span>
									</div>
								</a>
							))}
							{hasMore && (
								<div className="px-3 py-1.5 text-[10px] text-neutral-500 dark:text-neutral-400 text-center">
									+{history.length - MAX_DISPLAY_ITEMS} more
								</div>
							)}
						</div>
					)}
				</>
			)}
		</div>
	);
}
