"use client";

import { useAuditLog } from "@/lib/hooks";
import type { AuditLog } from "@/lib/hooks/useAuditLog";
import { getFactoryAddress } from "@/lib/contracts";

const ETHERSCAN_BASE = "https://sepolia.etherscan.io";

function shortenAddress(address?: string | null): string {
	if (!address) return "";
	if (address.length < 10) return address;
	return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function formatTimeAgo(isoDate: string): string {
	const ts = new Date(isoDate).getTime();
	const seconds = Math.floor((Date.now() - ts) / 1000);
	if (seconds < 60) return `${seconds}s ago`;
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return `${minutes}m ago`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours}h ago`;
	const days = Math.floor(hours / 24);
	return `${days}d ago`;
}

function getStatusIcon(status: AuditLog["status"]): string {
	switch (status) {
		case "pending":
			return "⏳";
		case "success":
			return "✅";
		case "fail":
			return "❌";
		default:
			return "⚪";
	}
}

function getStatusColor(status: AuditLog["status"]): string {
	switch (status) {
		case "pending":
			return "text-amber-600 dark:text-amber-400";
		case "success":
			return "text-green-600 dark:text-green-400";
		case "fail":
			return "text-red-600 dark:text-red-400";
		default:
			return "text-neutral-500 dark:text-neutral-400";
	}
}

function isFactoryDeployLog(log: AuditLog): boolean {
	try {
		const factoryAddress = getFactoryAddress().toLowerCase();
		const contractAddress = log.contractAddress.toLowerCase();
		if (contractAddress !== factoryAddress) return false;
		// Factory deploy için en azından createArtSense fonksiyonu veya açıklaması aranır
		const fn = log.functionName?.toLowerCase?.() ?? "";
		const desc = log.description?.toLowerCase?.() ?? "";
		return fn === "createartsense" || desc.includes("createartsense");
	} catch {
		return false;
	}
}

function getTxLink(log: AuditLog): string | null {
	if (log.transactionHash) {
		return `${ETHERSCAN_BASE}/tx/${log.transactionHash}`;
	}
	return null;
}

export function TransactionHistoryWidget() {
	const { auditLogs, isLoading } = useAuditLog({
		limit: 20,
		orderBy: "createdAt",
		order: "desc",
	});

	const hasItems = auditLogs.length > 0;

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
						({auditLogs.length})
					</span>
				</div>
			</div>

			{/* Scrollable Transaction List */}
			<div className="flex-1 overflow-y-auto min-h-0">
				{isLoading && !hasItems ? (
					<div className="px-3 py-4 text-center">
						<p className="text-xs text-neutral-500 dark:text-neutral-400">
							Loading audit log...
						</p>
					</div>
				) : !hasItems ? (
					<div className="px-3 py-4 text-center">
						<p className="text-xs text-neutral-500 dark:text-neutral-400">
							No transactions yet
						</p>
						<p className="text-[10px] text-neutral-400 dark:text-neutral-500 mt-0.5">
							Transactions will appear here as they are executed
						</p>
					</div>
				) : (
					<div>
						{auditLogs.map((log) => {
							const txLink = getTxLink(log);
							const displayHash = log.transactionHash ?? log.safeTxHash ?? "";
							const contractLabel =
								log.contractName || log.contractSymbol
									? `${log.contractName ?? ""}${
											log.contractName && log.contractSymbol ? " " : ""
									  }${log.contractSymbol ? `(${log.contractSymbol})` : ""}`
									: shortenAddress(log.contractAddress);
							const factoryDeploy = isFactoryDeployLog(log);

							return (
								<div
									key={log.id}
									className="block px-3 py-1.5 border-b border-neutral-100 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-900 transition-colors last:border-b-0"
								>
									<div className="flex items-start justify-between gap-2">
										<div className="flex-1 min-w-0">
											<div className="flex items-center gap-1.5 flex-wrap">
												<span className="text-xs">{getStatusIcon(log.status)}</span>
												<span className="text-xs font-medium text-neutral-900 dark:text-neutral-100 truncate">
													{log.description || log.functionName}
												</span>
												{log.mode === "safe" && (
													<span className="text-[10px] px-1 py-0.5 rounded bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300">
														Safe{log.safeActionType ? ` · ${log.safeActionType}` : ""}
													</span>
												)}
												{factoryDeploy && (
													<span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300">
														Factory deploy
													</span>
												)}
											</div>

											<div className="mt-0.5 flex items-center gap-1.5 flex-wrap text-[10px]">
												<span className="text-neutral-700 dark:text-neutral-200">
													{contractLabel}
												</span>
												{displayHash && (
													<>
														<span className="text-neutral-400 dark:text-neutral-500">•</span>
														{txLink ? (
															<a
																href={txLink}
																target="_blank"
																rel="noreferrer"
																className="font-mono text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 underline"
																onClick={(e) => e.stopPropagation()}
															>
																{shortenAddress(displayHash)}
															</a>
														) : (
															<span className="font-mono text-neutral-500 dark:text-neutral-400">
																{shortenAddress(displayHash)}
															</span>
														)}
													</>
												)}
												{log.fromAddress && (
													<>
														<span className="text-neutral-400 dark:text-neutral-500">•</span>
														<span
															className="font-mono text-neutral-500 dark:text-neutral-400"
															title={log.fromAddress}
														>
															{shortenAddress(log.fromAddress)}
														</span>
													</>
												)}
												<span className="text-neutral-400 dark:text-neutral-500">
													{formatTimeAgo(log.createdAt)}
												</span>
											</div>

											{log.note && (
												<div className="mt-0.5 text-[10px] text-neutral-600 dark:text-neutral-300 line-clamp-2">
													“{log.note}”
												</div>
											)}
										</div>
										<span
											className={`text-[10px] font-medium ${getStatusColor(
												log.status,
											)} whitespace-nowrap capitalize`}
										>
											{log.status}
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
