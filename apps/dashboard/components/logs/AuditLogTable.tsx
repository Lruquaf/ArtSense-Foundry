"use client";

import { useState, Fragment } from "react";
import type { AuditLog } from "@/lib/hooks/useAuditLog";
import type { ArtSenseContractItem } from "@/lib/hooks/useArtSenseContractList";
import { getFactoryAddress } from "@/lib/contracts";
import { getSafeAddress, getSafeAppUrl } from "@/lib/safe/config";
import { getExplorerTxUrl } from "@/lib/config/explorer";
import { useResolveAddress } from "@/lib/context/AddressBookContext";

function shortenAddress(address?: string | null): string {
	if (!address) return "";
	if (address.length < 10) return address;
	return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function formatDateTime(isoDate: string): string {
	const d = new Date(isoDate);
	return d.toLocaleString("en-GB", {
		day: "2-digit",
		month: "short",
		year: "numeric",
		hour: "2-digit",
		minute: "2-digit",
	});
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
		const fn = log.functionName?.toLowerCase?.() ?? "";
		const desc = log.description?.toLowerCase?.() ?? "";
		return fn === "createartsense" || desc.includes("createartsense");
	} catch {
		return false;
	}
}

function getTxLink(log: AuditLog): string | null {
	if (log.transactionHash) {
		return getExplorerTxUrl(undefined, log.transactionHash);
	}
	return null;
}

function getSafeTxLink(log: AuditLog): string | null {
	if (log.mode !== "safe" || !log.safeTxHash) return null;
	const safeAddress = getSafeAddress();
	if (!safeAddress) return null;
	return getSafeAppUrl(safeAddress, "transaction", `multisig_${safeAddress}_${log.safeTxHash}`);
}

export interface AuditLogTableProps {
	contractList: ArtSenseContractItem[];
	auditLogs: AuditLog[];
	total: number;
	isLoading: boolean;
	error: Error | null;
	page: number;
	pageSize: number;
	totalPages: number;
	onPageChange: (page: number) => void;
	contractAddress: string;
	onContractAddressChange: (address: string) => void;
	fromDate: string;
	onFromDateChange: (date: string) => void;
	toDate: string;
	onToDateChange: (date: string) => void;
	statusFilter: string;
	onStatusFilterChange: (status: string) => void;
	modeFilter: string;
	onModeFilterChange: (mode: string) => void;
	hasFilters: boolean;
	onClearFilters: () => void;
	onRefresh: () => void;
}

export function AuditLogTable({
	contractList,
	auditLogs,
	total,
	isLoading,
	error,
	page,
	pageSize,
	totalPages,
	onPageChange,
	contractAddress,
	onContractAddressChange,
	fromDate,
	onFromDateChange,
	toDate,
	onToDateChange,
	statusFilter,
	onStatusFilterChange,
	modeFilter,
	onModeFilterChange,
	hasFilters,
	onClearFilters,
	onRefresh,
}: AuditLogTableProps) {
	const resolveAddress = useResolveAddress();
	const [expandedId, setExpandedId] = useState<string | null>(null);
	const hasItems = auditLogs.length > 0;
	const start = total === 0 ? 0 : page * pageSize + 1;
	const end = Math.min((page + 1) * pageSize, total);

	const toggleExpand = (id: string) => {
		setExpandedId((prev) => (prev === id ? null : id));
	};

	return (
		<div className="flex flex-col gap-4">
			{/* Filters */}
			<div className="flex flex-wrap items-end gap-3 rounded-lg border border-neutral-500 bg-neutral-100 p-4 dark:border-neutral-500 dark:bg-neutral-900">
				<div className="flex flex-col gap-1">
					<label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
						Contract
					</label>
					<select
						value={contractAddress}
						onChange={(e) => {
							onContractAddressChange(e.target.value);
							onPageChange(0);
						}}
						className="rounded-md border border-neutral-500 bg-neutral-100 px-3 py-2 text-sm dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-100"
					>
						<option value="">All contracts</option>
						<option value={getFactoryAddress().toLowerCase()}>Factory</option>
						{contractList.map((c) => (
							<option key={c.artsense} value={c.artsense.toLowerCase()}>
								{c.name} ({c.symbol})
							</option>
						))}
					</select>
				</div>
				<div className="flex flex-col gap-1">
					<label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
						From
					</label>
					<input
						type="date"
						value={fromDate}
						onChange={(e) => {
							onFromDateChange(e.target.value);
							onPageChange(0);
						}}
						className="rounded-md border border-neutral-500 bg-neutral-100 px-3 py-2 text-sm dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-100"
					/>
				</div>
				<div className="flex flex-col gap-1">
					<label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
						To
					</label>
					<input
						type="date"
						value={toDate}
						onChange={(e) => {
							onToDateChange(e.target.value);
							onPageChange(0);
						}}
						className="rounded-md border border-neutral-500 bg-neutral-100 px-3 py-2 text-sm dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-100"
					/>
				</div>
				<div className="flex flex-col gap-1">
					<label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
						Status
					</label>
					<select
						value={statusFilter}
						onChange={(e) => {
							onStatusFilterChange(e.target.value);
							onPageChange(0);
						}}
						className="rounded-md border border-neutral-500 bg-neutral-100 px-3 py-2 text-sm dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-100"
					>
						<option value="">All</option>
						<option value="pending">Pending</option>
						<option value="success">Success</option>
						<option value="fail">Fail</option>
					</select>
				</div>
				<div className="flex flex-col gap-1">
					<label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
						Mode
					</label>
					<select
						value={modeFilter}
						onChange={(e) => {
							onModeFilterChange(e.target.value);
							onPageChange(0);
						}}
						className="rounded-md border border-neutral-500 bg-neutral-100 px-3 py-2 text-sm dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-100"
					>
						<option value="">All</option>
						<option value="eoa">EOA</option>
						<option value="safe">Safe</option>
						<option value="settings">Settings</option>
					</select>
				</div>
				<div className="flex items-center gap-2">
					<button
						type="button"
						onClick={onRefresh}
						disabled={isLoading}
						className="rounded-md border border-neutral-500 bg-neutral-100 px-3 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-200 disabled:opacity-50 dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-700"
					>
						{isLoading ? "Refreshing..." : "Refresh"}
					</button>
					{hasFilters && (
						<button
							type="button"
							onClick={onClearFilters}
							className="rounded-md border border-neutral-500 bg-neutral-100 px-3 py-2 text-sm font-medium text-neutral-600 hover:bg-neutral-200 dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-700"
						>
							Clear filters
						</button>
					)}
				</div>
			</div>

			{/* Table */}
			<div className="overflow-hidden rounded-lg border border-neutral-500 bg-neutral-100 dark:border-neutral-500 dark:bg-neutral-900">
				{error && (
					<div className="border-b border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
						{error.message}
					</div>
				)}
				<div className="overflow-x-auto">
					<table className="w-full min-w-[800px] text-sm">
						<thead>
							<tr className="border-b border-neutral-500 bg-neutral-100 dark:border-neutral-500 dark:bg-neutral-900">
								<th className="px-4 py-3 text-left text-xs font-semibold text-neutral-600 dark:text-neutral-400">
									Time
								</th>
								<th className="px-4 py-3 text-left text-xs font-semibold text-neutral-600 dark:text-neutral-400">
									Action
								</th>
								<th className="px-4 py-3 text-left text-xs font-semibold text-neutral-600 dark:text-neutral-400">
									Contract
								</th>
								<th className="px-4 py-3 text-left text-xs font-semibold text-neutral-600 dark:text-neutral-400">
									Hash
								</th>
								<th className="px-4 py-3 text-left text-xs font-semibold text-neutral-600 dark:text-neutral-400">
									Status
								</th>
								<th className="px-4 py-3 text-left text-xs font-semibold text-neutral-600 dark:text-neutral-400">
									Note
								</th>
							</tr>
						</thead>
						<tbody>
							{isLoading && !hasItems ? (
								<tr>
									<td colSpan={6} className="px-4 py-8 text-center text-neutral-500">
										Loading...
									</td>
								</tr>
							) : !hasItems ? (
								<tr>
									<td colSpan={6} className="px-4 py-8 text-center text-neutral-500">
										No logs found
									</td>
								</tr>
							) : (
								auditLogs.map((log) => {
									const txLink = getTxLink(log);
									const safeLink = getSafeTxLink(log);
									const displayHash = log.transactionHash ?? log.safeTxHash ?? "";
									const hashLink = txLink ?? safeLink;
									const contractLabel =
										log.contractName || log.contractSymbol
											? `${log.contractName ?? ""}${
													log.contractName && log.contractSymbol ? " " : ""
											  }${log.contractSymbol ? `(${log.contractSymbol})` : ""}`
											: shortenAddress(log.contractAddress);
									const factoryDeploy = isFactoryDeployLog(log);
									const isExpanded = expandedId === log.id;

									return (
										<Fragment key={log.id}>
											<tr
												onClick={() => toggleExpand(log.id)}
												className={`cursor-pointer border-b border-neutral-100 dark:border-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-900/50 ${isExpanded ? "bg-neutral-100 dark:bg-neutral-900/70" : ""}`}
											>
												<td className="whitespace-nowrap px-4 py-2 text-neutral-600 dark:text-neutral-400">
													<span className="mr-1 inline-block w-4 text-neutral-400">
														{isExpanded ? "▼" : "▶"}
													</span>
													{formatDateTime(log.createdAt)}
												</td>
												<td className="px-4 py-2">
													<div className="flex items-center gap-2">
														<span className="font-medium text-neutral-900 dark:text-neutral-100">
															{log.description || log.functionName}
														</span>
														{log.mode === "safe" && (
															<span className="rounded bg-green-100 px-1.5 py-0.5 text-[10px] text-green-700 dark:bg-green-900/40 dark:text-green-300">
																Safe{log.safeActionType ? ` · ${log.safeActionType}` : ""}
															</span>
														)}
														{(log.mode as string) === "settings" && (
															<span className="rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] text-neutral-600 dark:bg-neutral-900 dark:text-neutral-400">
																Settings
															</span>
														)}
														{factoryDeploy && (
															<span className="rounded bg-purple-100 px-1.5 py-0.5 text-[10px] text-purple-700 dark:bg-purple-900/40 dark:text-purple-300">
																Factory deploy
															</span>
														)}
													</div>
												</td>
												<td className="px-4 py-2 text-neutral-600 dark:text-neutral-400">
													{contractLabel}
												</td>
												<td className="px-4 py-2" onClick={(e) => e.stopPropagation()}>
													{displayHash &&
														(hashLink ? (
															<a
																href={hashLink}
																target="_blank"
																rel="noreferrer"
																className="font-mono text-blue-600 hover:underline dark:text-blue-400"
															>
																{shortenAddress(displayHash)}
															</a>
														) : (
															<span className="font-mono text-neutral-500">
																{shortenAddress(displayHash)}
															</span>
														))}
												</td>
												<td className="px-4 py-2">
													<span
														className={`font-medium capitalize ${getStatusColor(log.status)}`}
													>
														{log.status}
													</span>
												</td>
												<td className="max-w-[200px] truncate px-4 py-2 text-neutral-600 dark:text-neutral-400">
													{log.note ? (
														<span title={log.note}>
															{log.note.length > 40 ? `${log.note.slice(0, 40)}…` : log.note}
														</span>
													) : (
														"—"
													)}
												</td>
											</tr>
											{isExpanded && (
												<tr className="bg-neutral-100 dark:bg-neutral-900/50">
													<td colSpan={6} className="px-4 py-3">
														<div
															className="space-y-3 rounded-lg border border-neutral-500 bg-neutral-100 p-4 text-sm dark:border-neutral-500 dark:bg-neutral-900"
															onClick={(e) => e.stopPropagation()}
														>
															{/* Note + ID yan yana */}
															<div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-4">
																{log.note && (
																	<div className="min-w-0 flex-1">
																		<div className="mb-1 text-xs font-semibold text-neutral-500 dark:text-neutral-400">
																			NOTE
																		</div>
																		<p className="whitespace-pre-wrap break-words text-neutral-700 dark:text-neutral-300">
																			{log.note}
																		</p>
																	</div>
																)}
																<div className="shrink-0">
																	<div className="mb-1 text-xs font-semibold text-neutral-500 dark:text-neutral-400">
																		ID
																	</div>
																	<div
																		className="font-mono text-[10px] text-neutral-800 dark:text-neutral-200"
																		title={log.id}
																	>
																		{log.id}
																	</div>
																</div>
															</div>
															{log.params && Object.keys(log.params).length > 0 && (
																<div>
																	<div className="mb-1 text-xs font-semibold text-neutral-500 dark:text-neutral-400">
																		Params
																	</div>
																	<pre className="overflow-x-auto rounded bg-neutral-100 p-2 text-xs dark:bg-neutral-900 dark:text-neutral-300">
																		{JSON.stringify(log.params, null, 2)}
																	</pre>
																</div>
															)}
															{/* FROM, CONTRACT geniş; BLOCK NUMBER, BLOCK TIME dar */}
															<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_2fr_1fr_1fr]">
																{log.fromAddress && (
																	<div className="min-w-0">
																		<div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
																			FROM
																		</div>
																		<div
																			className="break-all font-mono text-xs text-neutral-800 dark:text-neutral-200"
																			title={log.fromAddress}
																		>
																			{resolveAddress(log.fromAddress, { fallback: "full" })}
																		</div>
																	</div>
																)}
																{log.contractAddress && (
																	<div className="min-w-0">
																		<div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
																			CONTRACT
																		</div>
																		<div
																			className="break-all font-mono text-xs text-neutral-800 dark:text-neutral-200"
																			title={log.contractAddress}
																		>
																			{log.contractAddress}
																		</div>
																	</div>
																)}
																{log.blockNumber && (
																	<div className="min-w-0">
																		<div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
																			BLOCK NUMBER
																		</div>
																		<div className="font-mono text-xs text-neutral-800 dark:text-neutral-200">
																			{String(log.blockNumber)}
																		</div>
																	</div>
																)}
																{log.blockTimestamp && (
																	<div className="min-w-0">
																		<div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
																			BLOCK TIME
																		</div>
																		<div className="text-xs text-neutral-800 dark:text-neutral-200">
																			{new Date(Number(log.blockTimestamp) * 1000).toLocaleString(undefined, {
																				dateStyle: "medium",
																				timeStyle: "short",
																			})}
																		</div>
																	</div>
																)}
															</div>
														</div>
													</td>
												</tr>
											)}
										</Fragment>
									);
								})
							)}
						</tbody>
					</table>
				</div>

				{/* Pagination */}
				{totalPages > 1 && (
					<div className="flex items-center justify-between border-t border-neutral-500 px-4 py-3 dark:border-neutral-500">
						<div className="text-sm text-neutral-500 dark:text-neutral-400">
							Showing {start}–{end} of {total}
						</div>
						<div className="flex items-center gap-2">
							<button
								type="button"
								onClick={() => onPageChange(page - 1)}
								disabled={page === 0}
								className="rounded-md border border-neutral-500 bg-neutral-100 px-3 py-1.5 text-sm font-medium text-neutral-700 hover:bg-neutral-200 disabled:opacity-50 disabled:cursor-not-allowed dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-700"
							>
								Previous
							</button>
							<span className="text-sm text-neutral-600 dark:text-neutral-300">
								Page {page + 1} of {totalPages}
							</span>
							<button
								type="button"
								onClick={() => onPageChange(page + 1)}
								disabled={page >= totalPages - 1}
								className="rounded-md border border-neutral-500 bg-neutral-100 px-3 py-1.5 text-sm font-medium text-neutral-700 hover:bg-neutral-200 disabled:opacity-50 disabled:cursor-not-allowed dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-700"
							>
								Next
							</button>
						</div>
					</div>
				)}
			</div>
		</div>
	);
}
