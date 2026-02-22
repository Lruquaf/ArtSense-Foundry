"use client";

import { useTxHistory } from "@/lib/hooks";
import type { TransactionHistoryItem } from "@/lib/tx-builder/types";

const ETHERSCAN_BASE = "https://sepolia.etherscan.io";

function shortenAddress(address: string): string {
	if (!address) return "";
	if (address.length < 10) return address;
	return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function getTransactionLink(item: TransactionHistoryItem): string {
	// For Safe transactions, use executedTxHash if available, otherwise use Safe app link
	if (item.mode === "safe") {
		if (item.executedTxHash) {
			// Use on-chain transaction hash
			return `${ETHERSCAN_BASE}/tx/${item.executedTxHash}`;
		}
		// If not executed yet, link to Safe app (we'll handle this differently)
		// For now, return empty string - we'll show Safe link separately
		return "";
	}
	// For EOA transactions, use hash directly
	return `${ETHERSCAN_BASE}/tx/${item.hash}`;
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

	return (
		<div className="flex flex-col rounded-lg border border-neutral-200 bg-white dark:bg-neutral-950 dark:border-neutral-800 overflow-hidden shadow-sm box-border h-[300px] w-full">
			{/* Header */}
			<div className="px-3 py-2 bg-neutral-50 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 flex-shrink-0">
				<div className="flex items-center gap-1.5">
					<span className="text-xs">📜</span>
					<h3 className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
						Recent Transactions
					</h3>
					<span className="text-xs text-neutral-500 dark:text-neutral-400">
						({history.length})
					</span>
				</div>
			</div>

			{/* Scrollable Transaction List */}
			<div className="flex-1 overflow-y-auto min-h-0">
				{history.length === 0 ? (
					<div className="px-3 py-4 text-center">
						<p className="text-xs text-neutral-500 dark:text-neutral-400">
							No transaction history yet
						</p>
						<p className="text-[10px] text-neutral-400 dark:text-neutral-500 mt-0.5">
							Transactions will appear here
						</p>
					</div>
				) : (
					<div>
						{history.map((tx) => {
							const txLink = getTransactionLink(tx);
							const displayHash = tx.executedTxHash || tx.hash;
							
							return (
								<div
									key={tx.id}
									className="block px-3 py-1.5 border-b border-neutral-100 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-900 transition-colors last:border-b-0"
								>
									<div className="flex items-start justify-between gap-2">
										<div className="flex-1 min-w-0">
											<div className="flex items-center gap-1.5">
												<span className="text-xs">{getStatusIcon(tx.status)}</span>
												<span className="text-xs font-medium text-neutral-900 dark:text-neutral-100 truncate">
													{tx.functionName}
												</span>
												{tx.mode === "safe" && (
													<span className="text-[10px] px-1 py-0.5 rounded bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300">
														Safe
													</span>
												)}
											</div>
											<div className="mt-0.5 flex items-center gap-1.5 flex-wrap">
												{txLink ? (
													<a
														href={txLink}
														target="_blank"
														rel="noreferrer"
														className="text-[10px] font-mono text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 underline"
														onClick={(e) => e.stopPropagation()}
													>
														{shortenAddress(displayHash)}
													</a>
												) : (
													<span className="text-[10px] font-mono text-neutral-500 dark:text-neutral-400">
														{shortenAddress(displayHash)}
													</span>
												)}
												{tx.from && (
													<>
														<span className="text-[10px] text-neutral-400 dark:text-neutral-500">•</span>
														<span className="text-[10px] font-mono text-neutral-500 dark:text-neutral-400" title={tx.from}>
															{shortenAddress(tx.from)}
														</span>
													</>
												)}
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
								</div>
							);
						})}
					</div>
				)}
			</div>
		</div>
	);
}
