"use client";

import { useV1ContractStatus } from "@/lib/hooks/useV1ContractStatus";
import { useV1StatusRefresh } from "@/lib/hooks/useV1ContractStatus";
import { StatCard } from "@/components/StatCard";
import { shortenAddress } from "@/lib/format";
import { getNetworkByChainId, getDefaultNetwork } from "@/lib/config/network";
import { useActiveWalletChain } from "thirdweb/react";
import { useState } from "react";

function ProgressBar({ percent, color = "blue" }: { percent: number; color?: "blue" | "emerald" | "amber" }) {
	const track = {
		blue: "bg-blue-100 dark:bg-blue-950/40",
		emerald: "bg-emerald-100 dark:bg-emerald-950/40",
		amber: "bg-amber-100 dark:bg-amber-950/40",
	}[color];
	const fill = {
		blue: "bg-blue-500",
		emerald: "bg-emerald-500",
		amber: "bg-amber-500",
	}[color];
	return (
		<div className={`mt-1.5 h-1.5 w-full rounded-full ${track}`}>
			<div
				className={`h-1.5 rounded-full ${fill} transition-all`}
				style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
			/>
		</div>
	);
}

function UriCell({ label, value }: { label: string; value: string }) {
	if (!value) return null;
	const display = value.length > 48 ? `${value.slice(0, 46)}…` : value;
	const isUrl = value.startsWith("http") || value.startsWith("ipfs://");
	return (
		<div className="flex items-start justify-between gap-2 text-xs">
			<span className="shrink-0 text-neutral-500 dark:text-neutral-400">{label}</span>
			{isUrl ? (
				<a
					href={value.startsWith("ipfs://") ? `https://ipfs.io/ipfs/${value.slice(7)}` : value}
					target="_blank"
					rel="noreferrer"
					className="break-all text-right font-mono text-blue-600 hover:underline dark:text-blue-400"
				>
					{display}
				</a>
			) : (
				<span className="break-all text-right font-mono text-neutral-700 dark:text-neutral-300">
					{display || "—"}
				</span>
			)}
		</div>
	);
}

export function V1DashboardPanel() {
	const chain = useActiveWalletChain();
	const activeNetwork = chain ? getNetworkByChainId(chain.id) : getDefaultNetwork();
	const { status, isLoading, error, refetch } = useV1ContractStatus();
	const [isRefreshing, setIsRefreshing] = useState(false);
	const refreshStatus = useV1StatusRefresh();

	const handleRefresh = async () => {
		setIsRefreshing(true);
		try {
			await refreshStatus();
			await refetch();
		} finally {
			setIsRefreshing(false);
		}
	};

	const etherscanBase = activeNetwork.etherscanBaseUrl;

	return (
		<>
			{/* Header */}
			<header className="flex items-start justify-between gap-4">
				<div>
					<div className="flex items-center gap-2 text-xs font-medium text-neutral-400 dark:text-neutral-500">
						<span>ArtSenseV1 • Status Dashboard • {activeNetwork.label}</span>
						<span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
							V1
						</span>
					</div>
					<h1 className="mt-1 text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-50">
						Overview / Status
					</h1>
					{status && (
						<p className="mt-1 text-xs text-neutral-400 dark:text-neutral-500">
							{status.name}{" "}
							<span className="text-neutral-300 dark:text-neutral-600">({status.symbol})</span>
							{" • "}
							<a
								href={`${etherscanBase}/address/${status.contractAddress}`}
								target="_blank"
								rel="noreferrer"
								className="font-mono text-blue-500 hover:underline dark:text-blue-400"
							>
								{shortenAddress(status.contractAddress)}
							</a>
						</p>
					)}
				</div>
				<button
					onClick={handleRefresh}
					disabled={isRefreshing || isLoading}
					className="mt-1 flex shrink-0 items-center gap-1.5 rounded-lg border border-neutral-500 bg-neutral-100 px-3 py-1.5 text-xs font-medium text-neutral-600 hover:bg-neutral-200 disabled:opacity-50 disabled:cursor-not-allowed dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-700 transition-colors"
				>
					<svg
						xmlns="http://www.w3.org/2000/svg"
						className={`h-3.5 w-3.5 ${isRefreshing || isLoading ? "animate-spin" : ""}`}
						fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
					>
						<path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
					</svg>
					Refresh
				</button>
			</header>

			{/* Error state */}
			{error && (
				<div className="mt-8 rounded-2xl border border-red-500 bg-red-50 p-6 text-red-800 dark:bg-red-950/30 dark:text-red-200">
					<h2 className="text-lg font-semibold">Error Loading V1 Status</h2>
					<p className="mt-2 text-sm">{error}</p>
					<button
						onClick={() => refetch()}
						className="mt-4 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 transition-colors"
					>
						Retry
					</button>
				</div>
			)}

		{/* Stats grid */}
		{!error && (
			<section className="mt-6 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">

					{/* Settlement status */}
					<StatCard
						title="Settlement Status"
						loading={isLoading}
						value={
							status ? (
								<span className={status.auctionFullySettled
									? "text-emerald-600 dark:text-emerald-400 font-semibold"
									: "text-amber-600 dark:text-amber-400 font-semibold"
								}>
									{status.auctionFullySettled ? "✓ Fully Settled" : "⏳ Not Settled"}
								</span>
							) : "—"
						}
						subValue={
							status ? (
								<span className="text-xs text-neutral-500">
									Token URI: <b>{status.auctionFullySettled ? "settled" : "unsettled"}</b>
								</span>
							) : undefined
						}
					/>

					{/* Public mint */}
					<StatCard
						title="Public Minted"
						loading={isLoading}
						value={status ? `${status.publicMinted} / ${status.publicSupply}` : "—"}
						subValue={
							status ? (
						<>
								<ProgressBar percent={status.publicFillPercent} color="blue" />
								<div className="mt-1">
									{status.publicFillPercent}% filled •{" "}
									<b className="text-neutral-700 dark:text-neutral-200">{status.publicRemaining}</b> remaining
								</div>
							</>
							) : undefined
						}
					/>

					{/* Reserve mint */}
					<StatCard
						title="Reserve Minted"
						loading={isLoading}
						value={status ? `${status.reservedMinted} / ${status.reserveSupply}` : "—"}
						subValue={
							status ? (
						<>
								<ProgressBar percent={status.reserveFillPercent} color="emerald" />
								<div className="mt-1">
									{status.reserveFillPercent}% filled •{" "}
									<b className="text-neutral-700 dark:text-neutral-200">{status.reserveRemaining}</b> remaining
								</div>
							</>
							) : undefined
						}
					/>

					{/* Total supply */}
					<StatCard
						title="Total Supply"
						loading={isLoading}
						value={status ? status.totalMinted : "—"}
						subValue={
							status ? (
								<span className="text-xs text-neutral-500">
									MAX_SUPPLY: <b>{status.maxSupply}</b>
								</span>
							) : undefined
						}
					/>

					{/* Refund inventory */}
					<StatCard
						title="Refund Inventory"
						loading={isLoading}
						value={status ? status.refundedCount.toString() : "—"}
						subValue={
							status && status.refundedTokenIds.length > 0 ? (
								<div className="mt-2 text-xs">
									<div className="font-medium mb-1">
										Token IDs in contract ({status.refundedCount}):
									</div>
									<div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
										{status.refundedTokenIds.map((id) => (
											<a
												key={id}
												href={`${etherscanBase}/token/${status.contractAddress}?a=${id}`}
												target="_blank"
												rel="noreferrer"
												className="inline-block rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] hover:bg-neutral-200 dark:bg-neutral-900 dark:hover:bg-neutral-700 transition-colors"
											>
												#{id}
											</a>
										))}
									</div>
								</div>
							) : (
								<span className="text-xs text-neutral-500">No refunded tokens held</span>
							)
						}
					/>

					{/* Per-wallet limit */}
					<StatCard
						title="Max Per Wallet"
						loading={isLoading}
						value={status ? status.maxPerWallet : "—"}
					/>

					{/* Ownership */}
					<StatCard
						title="Ownership"
						loading={isLoading}
						value={
							status ? (
								<a
									href={`${etherscanBase}/address/${status.owner}`}
									target="_blank"
									rel="noreferrer"
									className="font-mono text-blue-600 hover:underline dark:text-blue-400"
								>
									{shortenAddress(status.owner)}
								</a>
							) : "—"
						}
						subValue={
							status ? (
								<span className="text-xs text-neutral-500">
									Pending:{" "}
									{status.pendingOwner ? (
										<a
											href={`${etherscanBase}/address/${status.pendingOwner}`}
											target="_blank"
											rel="noreferrer"
											className="font-mono text-amber-600 hover:underline dark:text-amber-400"
										>
											{shortenAddress(status.pendingOwner)}
										</a>
									) : (
										<b>none</b>
									)}
								</span>
							) : undefined
						}
					/>

				{/* URIs */}
				<div className="rounded-xl border border-neutral-500 bg-neutral-100 p-4 shadow-sm ring-1 ring-black/[0.03] dark:border-neutral-500 dark:bg-neutral-900 dark:ring-0 md:col-span-2">
			<p className="text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-3">
					Metadata URIs
				</p>
					{isLoading ? (
						<div className="text-xs text-neutral-400 animate-pulse">Loading…</div>
					) : status ? (
						<div className="space-y-2">
							<UriCell label="Contract URI" value={status.baseContractURI} />
							<UriCell label="Token URI (unsettled)" value={status.baseTokenURIUnsettled} />
							<UriCell label="Token URI (settled)" value={status.baseTokenURISettled} />
						</div>
					) : null}
				</div>

				</section>
			)}

		{/* Last fetched */}
		{status && (
			<p className="mt-3 text-right text-[11px] text-neutral-400 dark:text-neutral-600">
				Last fetched: {new Date(status.fetchedAt).toLocaleString()}
			</p>
		)}
		</>
	);
}
