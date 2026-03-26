"use client";

import { useState, useCallback } from "react";
import { useAuditLog, useArtSenseContractList } from "@/lib/hooks";
import { AuditLogTable } from "@/components/logs/AuditLogTable";
import { getNetworkByChainId } from "@/lib/config/network";
import { SAFE_CONFIG } from "@/lib/safe/config";

const PAGE_SIZE = 25;

export default function LogsPage() {
	const expectedNetwork = getNetworkByChainId(SAFE_CONFIG.CHAIN_ID);
	const { list: contractList } = useArtSenseContractList();

	const [contractAddress, setContractAddress] = useState<string>("");
	const [fromDate, setFromDate] = useState<string>("");
	const [toDate, setToDate] = useState<string>("");
	const [statusFilter, setStatusFilter] = useState<string>("");
	const [modeFilter, setModeFilter] = useState<string>("");
	const [page, setPage] = useState(0);

	const from = fromDate ? `${fromDate}T00:00:00.000Z` : undefined;
	const to = toDate ? `${toDate}T23:59:59.999Z` : undefined;

	const {
		auditLogs,
		total,
		isLoading,
		error,
		refresh,
	} = useAuditLog({
		contractAddress: contractAddress || undefined,
		limit: PAGE_SIZE,
		offset: page * PAGE_SIZE,
		from,
		to,
		status: (statusFilter || undefined) as "pending" | "success" | "fail" | undefined,
		mode: (modeFilter || undefined) as "eoa" | "safe" | undefined,
		orderBy: "createdAt",
		order: "desc",
		enablePolling: false,
	});

	const totalPages = Math.ceil(total / PAGE_SIZE);
	const hasFilters = !!(contractAddress || fromDate || toDate || statusFilter || modeFilter);

	const clearFilters = useCallback(() => {
		setContractAddress("");
		setFromDate("");
		setToDate("");
		setStatusFilter("");
		setModeFilter("");
		setPage(0);
	}, []);

	return (
		<main className="mx-auto max-w-7xl px-4 py-10">
			<header className="mb-6">
				<div className="flex items-center justify-between">
					<div>
						<div className="text-sm text-neutral-500 dark:text-neutral-400">
							ArtSenseV3 • {expectedNetwork.label}
						</div>
						<h1 className="mt-2 text-3xl font-semibold">Logs</h1>
						<p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
							App-wide audit log: actions, factory deploys, and other changes
						</p>
					</div>
				</div>
			</header>

			<AuditLogTable
				contractList={contractList}
				auditLogs={auditLogs}
				total={total}
				isLoading={isLoading}
				error={error}
				page={page}
				pageSize={PAGE_SIZE}
				totalPages={totalPages}
				onPageChange={setPage}
				contractAddress={contractAddress}
				onContractAddressChange={setContractAddress}
				fromDate={fromDate}
				onFromDateChange={setFromDate}
				toDate={toDate}
				onToDateChange={setToDate}
				statusFilter={statusFilter}
				onStatusFilterChange={setStatusFilter}
				modeFilter={modeFilter}
				onModeFilterChange={setModeFilter}
				hasFilters={hasFilters}
				onClearFilters={clearFilters}
				onRefresh={refresh}
			/>
		</main>
	);
}
