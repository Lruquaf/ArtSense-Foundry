"use client";

// Force dynamic rendering - this page needs runtime environment variables
export const dynamic = "force-dynamic";

import { useState, useEffect, useRef } from "react";

import { useActiveWalletChain } from "thirdweb/react";

import { useSelectedContract } from "@/lib/context/SelectedContractContext";
import { StatCard } from "@/components/StatCard";
import { V1DashboardPanel } from "@/components/V1DashboardPanel";
import {
	shortenAddress,
	formatBool,
	formatBps,
	secondsToHuman,
	formatToken,
} from "@/lib/format";
import {
	useContractStates,
	type ContractStates,
} from "@/lib/hooks/useContractStates";
import { useTokenDetails } from "@/lib/hooks/useTokenDetails";
import {
	exportContractStatesToCSV,
	exportContractStatesToJSON,
} from "@/lib/utils/export";
import {
	getNetworkByChainId,
	getDefaultNetwork,
	SUPPORTED_CHAIN_IDS,
	getSupportedNetworkLabels,
} from "@/lib/config/network";

function nowSec() {
	return Math.floor(Date.now() / 1000);
}

function resolveUri(uri?: string | null) {
	if (!uri) return null;
	if (uri.startsWith("ipfs://")) return `https://ipfs.io/ipfs/${uri.slice(7)}`;
	if (uri.startsWith("https://") || uri.startsWith("http://")) return uri;
	return null; // desteklenmeyen (data:, ar:// vb.) formatlarda render denemiyoruz
}

/** Matches V1 dashboard overview progress indicators */
function ProgressBar({
	percent,
	color = "blue",
}: {
	percent: number;
	color?: "blue" | "emerald" | "amber";
}) {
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

function pctFilled(minted: bigint, supply: bigint): number {
	if (supply <= 0n) return 0;
	return Math.min(
		100,
		Math.max(0, (Number(minted) / Number(supply)) * 100),
	);
}

function ChainGuard({ children }: { children: React.ReactNode }) {
	const chain = useActiveWalletChain();

	// Wallet bağlı değilse (read-only) bloklamıyoruz
	if (!chain) return <>{children}</>;

	const allowed = SUPPORTED_CHAIN_IDS.includes(chain.id);

	if (!allowed) {
		return (
			<div className="mt-8 rounded-2xl border border-red-500 bg-red-50 p-6 text-red-800 dark:bg-red-950/30 dark:text-red-200">
				<h2 className="text-lg font-semibold">Wrong Network</h2>
				<p className="mt-2 text-sm">
					Please switch your wallet to <b>{getSupportedNetworkLabels()}</b>.
				</p>
			</div>
		);
	}

	return <>{children}</>;
}

export default function Page() {
	const [exportMenuOpen, setExportMenuOpen] = useState(false);
	const exportMenuRef = useRef<HTMLDivElement>(null);
	const [selectedTokenId, setSelectedTokenId] = useState<number | null>(null);

	const { selectedContract } = useSelectedContract();
	const chain = useActiveWalletChain();
	const activeNetwork = chain ? getNetworkByChainId(chain.id) : getDefaultNetwork();

	const isV1 = selectedContract?.contractType === "v1";

	// Multicall ile tüm state'leri tek seferde oku
	const {
		data: states,
		isLoading,
		error,
		isRefetching,
		refetch,
	} = useContractStates();

	const {
		data: tokenDetails,
		isLoading: tokenDetailsLoading,
		error: tokenDetailsError,
		refetch: refetchTokenDetails,
	} = useTokenDetails(selectedTokenId);

	// Export menu'yu dışarı tıklandığında kapat
	useEffect(() => {
		function handleClickOutside(event: MouseEvent) {
			if (
				exportMenuRef.current &&
				!exportMenuRef.current.contains(event.target as Node)
			) {
				setExportMenuOpen(false);
			}
		}

		if (exportMenuOpen) {
			document.addEventListener("mousedown", handleClickOutside);
		}

		return () => {
			document.removeEventListener("mousedown", handleClickOutside);
		};
	}, [exportMenuOpen]);

	// Close token modal when chain or contract changes
	useEffect(() => {
		setSelectedTokenId(null);
	}, [activeNetwork, selectedContract?.address]);

	// Escape ile token modalını kapat
	useEffect(() => {
		if (selectedTokenId === null) return;

		function handleKeyDown(event: KeyboardEvent) {
			if (event.key === "Escape") {
				setSelectedTokenId(null);
			}
		}

		window.addEventListener("keydown", handleKeyDown);
		return () => {
			window.removeEventListener("keydown", handleKeyDown);
		};
	}, [selectedTokenId]);

	if (!selectedContract) {
		return (
			<main className="mx-auto max-w-6xl px-4 py-10">
				<header className="mb-6">
					<div className="flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400">
						<span>ArtSenseV3 • Status Dashboard</span>
						<span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
							V3
						</span>
					</div>
					<h1 className="mt-1 text-3xl font-semibold">
						Overview / Status
					</h1>
				</header>
				<div className="rounded-2xl border border-amber-500 bg-amber-50 p-6 text-amber-800 dark:border-amber-600 dark:bg-amber-950/30 dark:text-amber-200">
					<p className="font-medium">
						Please select a contract from the navbar.
					</p>
					<p className="mt-2 text-sm opacity-90">
						Contract list is loading or no contract has been selected yet.
					</p>
				</div>
			</main>
		);
	}

	// V1 contract selected – show dedicated V1 dashboard
	if (isV1) {
		return (
			<main className="mx-auto max-w-6xl px-4 py-10">
				<V1DashboardPanel />
			</main>
		);
	}

	if (error) {
		return (
			<main className="mx-auto max-w-6xl px-4 py-10">
				<header className="mb-6">
					<div className="flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400">
						<span>ArtSenseV3 • Status Dashboard • {activeNetwork.label}</span>
						<span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
							V3
						</span>
					</div>
					<h1 className="mt-1 text-3xl font-semibold">
						Overview / Status
					</h1>
				</header>
				<div className="mt-8 rounded-2xl border border-red-500 bg-red-50 p-6 text-red-800 dark:bg-red-950/30 dark:text-red-200">
					<h2 className="text-lg font-semibold">
						Error Loading Contract States
					</h2>
					<p className="mt-2 text-sm">
						{typeof error === "object" &&
						error !== null &&
						"message" in error
							? String((error as Error).message)
							: "Failed to read contract states"}
					</p>
					<div className="mt-4 flex gap-2">
						<button
							onClick={() => refetch()}
							className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 transition-colors"
						>
							Retry
						</button>
						<button
							onClick={() => window.location.reload()}
							className="rounded-lg border border-red-600 bg-transparent px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
						>
							Reload Page
						</button>
					</div>
				</div>
			</main>
		);
	}

	if (!states) {
		return null;
	}

	const s = states as ContractStates;
	const excludedWallets = s.excludedWallets ?? [];
	const dueSec = s.dueDate ? Number(s.dueDate) : undefined;
	const refundOpen = dueSec !== undefined ? nowSec() < dueSec : undefined;
	const remaining =
		dueSec !== undefined ? Math.max(0, dueSec - nowSec()) : undefined;

	const dec = s.tokenDecimals ?? 18;
	const sym = s.tokenSymbol;
	const etherscanBase = activeNetwork.etherscanBaseUrl;
	const publicFillPct = pctFilled(s.publicMinted, s.PUBLIC_SUPPLY);
	const reserveFillPct = pctFilled(s.reservedMinted, s.RESERVE_SUPPLY);
	const publicRemaining =
		s.PUBLIC_SUPPLY > s.publicMinted
			? s.PUBLIC_SUPPLY - s.publicMinted
			: 0n;
	const reserveRemaining =
		s.RESERVE_SUPPLY > s.reservedMinted
			? s.RESERVE_SUPPLY - s.reservedMinted
			: 0n;
	const totalMinted = Number(s.totalSupply ?? 0n);
	const MAX_TOKEN_DISPLAY = 500;
	const displayTokenIds = Array.from(
		{ length: Math.min(totalMinted, MAX_TOKEN_DISPLAY) },
		(_, i) => i,
	);
	const tokensTruncated = totalMinted > MAX_TOKEN_DISPLAY;
	const tokenPreviewSrc = resolveUri(tokenDetails?.tokenURI ?? null);

	return (
		<main className="mx-auto max-w-6xl px-4 py-10">
			<header className="flex items-start justify-between gap-4">
				<div>
					<div className="flex items-center gap-2 text-xs font-medium text-neutral-400 dark:text-neutral-500">
						<span>ArtSenseV3 • Status Dashboard • {activeNetwork.label}</span>
						<span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
							V3
						</span>
					</div>
					<h1 className="mt-1 text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-50">
						Overview / Status
					</h1>
					<p className="mt-1 text-xs text-neutral-400 dark:text-neutral-500">
						{selectedContract.name}{" "}
						<span className="text-neutral-300 dark:text-neutral-600">({selectedContract.symbol})</span>
						{" • "}
						<a
							href={`${etherscanBase}/address/${selectedContract.address}`}
							target="_blank"
							rel="noreferrer"
							className="font-mono text-blue-500 hover:underline dark:text-blue-400"
						>
							{shortenAddress(selectedContract.address)}
						</a>
					</p>
				</div>
				<div className="mt-1 flex shrink-0 items-center gap-2">
					{isRefetching && (
						<span className="text-[11px] text-neutral-400 dark:text-neutral-500">
							Refreshing…
						</span>
					)}
					<button
						onClick={() => refetch()}
						disabled={isRefetching || isLoading}
						className="flex items-center gap-1.5 rounded-lg border border-neutral-500 bg-neutral-100 px-3 py-1.5 text-xs font-medium text-neutral-600 hover:bg-neutral-200 disabled:opacity-50 disabled:cursor-not-allowed dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-700 transition-colors"
						title="Refresh contract states"
					>
						<svg
							xmlns="http://www.w3.org/2000/svg"
							className={`h-3.5 w-3.5 ${
								isRefetching || isLoading ? "animate-spin" : ""
							}`}
							fill="none"
							viewBox="0 0 24 24"
							stroke="currentColor"
							strokeWidth={2}
						>
							<path
								strokeLinecap="round"
								strokeLinejoin="round"
								d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
							/>
						</svg>
						Refresh
					</button>
					<div className="relative" ref={exportMenuRef}>
						<button
							onClick={() => setExportMenuOpen(!exportMenuOpen)}
							className="flex items-center gap-1.5 rounded-lg border border-neutral-500 bg-neutral-100 px-3 py-1.5 text-xs font-medium text-neutral-600 hover:bg-neutral-200 dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-700 transition-colors"
							title="Export contract states"
						>
							<svg
								xmlns="http://www.w3.org/2000/svg"
								className="h-3.5 w-3.5"
								fill="none"
								viewBox="0 0 24 24"
								stroke="currentColor"
								strokeWidth={2}
							>
								<path
									strokeLinecap="round"
									strokeLinejoin="round"
									d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
								/>
							</svg>
							Export
							<svg
								xmlns="http://www.w3.org/2000/svg"
								className={`h-3 w-3 transition-transform ${
									exportMenuOpen ? "rotate-180" : ""
								}`}
								fill="none"
								viewBox="0 0 24 24"
								stroke="currentColor"
								strokeWidth={2}
							>
								<path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
							</svg>
						</button>
						{exportMenuOpen && (
							<div className="absolute right-0 top-full mt-1 z-10">
								<div className="rounded-lg border border-neutral-500 bg-neutral-100 shadow-lg dark:border-neutral-500 dark:bg-neutral-900 overflow-hidden min-w-[160px]">
									<button
										onClick={() => {
											exportContractStatesToCSV(s);
											setExportMenuOpen(false);
										}}
										className="block w-full px-4 py-2 text-left text-xs text-neutral-700 hover:bg-neutral-200 dark:text-neutral-200 dark:hover:bg-neutral-700 transition-colors"
									>
										Export as CSV
									</button>
									<button
										onClick={() => {
											exportContractStatesToJSON(s);
											setExportMenuOpen(false);
										}}
										className="block w-full px-4 py-2 text-left text-xs text-neutral-700 hover:bg-neutral-200 dark:text-neutral-200 dark:hover:bg-neutral-700 transition-colors"
									>
										Export as JSON
									</button>
								</div>
							</div>
						)}
					</div>
				</div>
			</header>

			<ChainGuard>
				<section className="mt-6 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
					<StatCard
						title="Sale Enabled"
						loading={isLoading}
						value={
							s.saleEnabled === undefined ? (
								"-"
							) : (
								<span
									className={
										s.saleEnabled
											? "text-emerald-600 dark:text-emerald-400 font-semibold"
											: "text-rose-600 dark:text-rose-400 font-semibold"
									}
								>
									{formatBool(s.saleEnabled)}
								</span>
							)
						}
						error={error}
						right={
							s.paused === undefined ? undefined : (
								<span className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
									s.paused
										? "bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
										: "bg-neutral-100 text-neutral-500 dark:bg-neutral-900 dark:text-neutral-400"
								}`}>
									{s.paused ? "Paused" : "Active"}
								</span>
							)
						}
					/>

					<StatCard
						title="Refund Window"
						loading={isLoading}
						value={
							refundOpen === undefined ? (
								"-"
							) : refundOpen ? (
								<span className="text-emerald-600 dark:text-emerald-400 font-semibold">
									OPEN
								</span>
							) : (
								<span className="text-amber-600 dark:text-amber-400 font-semibold">
									CLOSED
								</span>
							)
						}
						error={error}
						subValue={
							dueSec === undefined ? (
								"-"
							) : (
								<div className="space-y-0.5">
									<div>Due: <b className="text-neutral-700 dark:text-neutral-200">{new Date(dueSec * 1000).toLocaleString()}</b></div>
									<div>Remaining: <b className="text-neutral-700 dark:text-neutral-200">{secondsToHuman(remaining)}</b></div>
								</div>
							)
						}
					/>

					<StatCard
						title="Inventory Size"
						loading={isLoading}
						value={s.refundedTokens.length.toString()}
						error={error}
						subValue={
							s.refundedTokens.length > 0 ? (
								<div>
									<div className="font-medium mb-1 text-neutral-600 dark:text-neutral-300">
										Refunded token IDs ({s.refundedTokens.length}):
									</div>
									<div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
											{s.refundedTokens.map(
												(tokenId, idx) => (
													<a
														key={idx}
														href={`${etherscanBase}/token/${
															selectedContract.address
														}?a=${tokenId.toString()}`}
													target="_blank"
													rel="noreferrer"
													className="inline-block rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] hover:bg-neutral-200 dark:bg-neutral-900 dark:hover:bg-neutral-700 transition-colors"
													title={`View token #${tokenId.toString()} on Etherscan`}
												>
													#{tokenId.toString()}
												</a>
											),
										)}
									</div>
								</div>
							) : (
								<span className="text-xs text-neutral-500">
									No refunded tokens in inventory
								</span>
							)
						}
					/>

					<StatCard
						title="Excluded Wallets"
						loading={isLoading}
						value={excludedWallets?.length.toString() ?? "0"}
						error={error}
						subValue={
							excludedWallets && excludedWallets.length > 0 ? (
								<div>
									<div className="font-medium mb-1 text-neutral-600 dark:text-neutral-300">
										Wallet limit excluded ({excludedWallets.length}):
									</div>
									<div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
											{excludedWallets.map((address, idx) => (
												<a
													key={idx}
													href={`${etherscanBase}/address/${address}`}
													target="_blank"
													rel="noreferrer"
												className="inline-block rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] hover:bg-emerald-200 dark:bg-emerald-900/50 dark:hover:bg-emerald-800/50 transition-colors font-mono"
												title={`View ${address} on Etherscan`}
											>
												{shortenAddress(address)}
											</a>
										))}
									</div>
								</div>
							) : (
								<span className="text-xs text-neutral-500">
									No excluded wallets
								</span>
							)
						}
					/>

					<StatCard
						title="Total Supply"
						loading={isLoading}
						value={s.totalSupply.toString()}
						error={error}
						subValue={
							<>
								MAX_SUPPLY: <b>{s.MAX_SUPPLY.toString()}</b>
							</>
						}
					/>

					<StatCard
						title="Public Minted"
						loading={isLoading}
						value={`${s.publicMinted} / ${s.PUBLIC_SUPPLY}`}
						error={error}
						subValue={
							<>
								<ProgressBar percent={publicFillPct} color="blue" />
								<div className="mt-1">
									{Math.round(publicFillPct)}% filled •{" "}
									<b className="text-neutral-700 dark:text-neutral-200">{publicRemaining.toString()}</b> remaining
								</div>
							</>
						}
					/>

					<StatCard
						title="Reserve Minted"
						loading={isLoading}
						value={`${s.reservedMinted} / ${s.RESERVE_SUPPLY}`}
						error={error}
						subValue={
							<>
								<ProgressBar percent={reserveFillPct} color="emerald" />
								<div className="mt-1">
									{Math.round(reserveFillPct)}% filled •{" "}
									<b className="text-neutral-700 dark:text-neutral-200">{reserveRemaining.toString()}</b> remaining
								</div>
							</>
						}
					/>

				<StatCard
					title="Sale Prices"
					loading={isLoading}
					value={
						<div className="divide-y divide-neutral-100 dark:divide-neutral-800">
							<div className="flex items-center justify-between gap-2 pb-2">
								<span className="text-xs font-normal text-neutral-500 dark:text-neutral-400">Pre-sale</span>
								<span className="text-sm font-semibold tabular-nums text-neutral-900 dark:text-neutral-50">
									{formatToken(s.preSalePrice, dec, sym, 6)}
								</span>
							</div>
							<div className="flex items-center justify-between gap-2 pt-2">
								<span className="text-xs font-normal text-neutral-500 dark:text-neutral-400">Open sale</span>
								<span className="text-sm font-semibold tabular-nums text-neutral-900 dark:text-neutral-50">
									{formatToken(s.openSalePrice, dec, sym, 6)}
								</span>
							</div>
						</div>
					}
					error={error}
					subValue={
						s.paymentToken && s.paymentToken !== "0x0000000000000000000000000000000000000000" ? (
							<>
								Token:{" "}
								<a
									className="font-mono underline underline-offset-2 text-blue-600 dark:text-blue-400"
									href={`${etherscanBase}/address/${s.paymentToken}`}
									target="_blank"
									rel="noreferrer"
								>
									{shortenAddress(s.paymentToken)}
								</a>
								{" "}· decimals: <b className="text-neutral-700 dark:text-neutral-200">{dec}</b>
							</>
						) : (
							<>decimals: <b className="text-neutral-700 dark:text-neutral-200">{dec}</b></>
						)
					}
				/>

				<StatCard
					title="Sale Quantities"
					loading={isLoading}
					value={
						<div className="divide-y divide-neutral-100 dark:divide-neutral-800">
							<div className="flex items-center justify-between gap-2 pb-2">
								<span className="text-xs font-normal text-neutral-500 dark:text-neutral-400">Pre-sale</span>
								<span className="text-sm font-semibold tabular-nums text-neutral-900 dark:text-neutral-50">
									{s.preSaleQuantity.toString()}
								</span>
							</div>
							<div className="flex items-center justify-between gap-2 pt-2">
								<span className="text-xs font-normal text-neutral-500 dark:text-neutral-400">Open sale</span>
								<span className="text-sm font-semibold tabular-nums text-neutral-900 dark:text-neutral-50">
									{s.openSaleQuantity.toString()}
								</span>
							</div>
						</div>
					}
					error={error}
				/>

				<StatCard
					title="Purchase Limits"
					loading={isLoading}
					value={
						<div className="divide-y divide-neutral-100 dark:divide-neutral-800">
							<div className="flex items-center justify-between gap-2 pb-2">
								<span className="text-xs font-normal text-neutral-500 dark:text-neutral-400">Max per wallet</span>
								<span className="text-sm font-semibold tabular-nums text-neutral-900 dark:text-neutral-50">
									{s.maxPerWallet.toString()}
								</span>
							</div>
							<div className="flex items-center justify-between gap-2 pt-2">
								<span className="text-xs font-normal text-neutral-500 dark:text-neutral-400">Refund fee</span>
								<span className="text-sm font-semibold text-neutral-900 dark:text-neutral-50">
									{formatBps(s.refundFeeBps)}
								</span>
							</div>
						</div>
					}
					error={error}
				/>

					<StatCard
						title="Auction Proceeds Per Token"
						loading={isLoading}
						value={formatToken(
							s.auctionProceedsPerToken,
							dec,
							sym,
							6,
						)}
						error={error}
					/>

				<StatCard
					title="Treasury (ERC20)"
					loading={isLoading}
					value={formatToken(s.treasuryBalance, dec, sym, 6)}
						error={error}
						subValue={
							<span className="text-xs">
								balanceOf(contract). Token:{" "}
								{s.paymentToken &&
								s.paymentToken !==
									"0x0000000000000000000000000000000000000000" ? (
									<a
										className="underline underline-offset-2"
										href={`${etherscanBase}/address/${s.paymentToken}`}
										target="_blank"
										rel="noreferrer"
									>
										{shortenAddress(s.paymentToken)}
									</a>
								) : (
									"-"
								)}
							</span>
						}
					/>

			<div className="rounded-xl border border-neutral-500 bg-neutral-100 p-4 shadow-sm ring-1 ring-black/[0.03] dark:border-neutral-500 dark:bg-neutral-900 dark:ring-0 col-span-full">
				<p className="text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-3">
					Token Snapshot
				</p>
					<div className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
						Minted: <b className="text-neutral-800 dark:text-neutral-200">{totalMinted}</b>
					</div>
						<div className="mt-3 rounded-xl border border-neutral-100 bg-neutral-100 p-3 dark:border-neutral-500 dark:bg-neutral-900/50">
							{totalMinted === 0 ? (
								<div className="text-xs text-neutral-500 dark:text-neutral-400">
									No tokens minted yet.
								</div>
							) : (
								<div className="flex flex-wrap gap-1 max-h-48 overflow-y-auto">
									{displayTokenIds.map((id) => (
										<button
											key={id}
											type="button"
											onClick={() => setSelectedTokenId(id)}
											className="inline-flex min-w-[44px] items-center justify-center rounded bg-neutral-100 px-2 py-1 text-[11px] font-mono shadow-sm hover:bg-neutral-200 dark:bg-neutral-900 dark:hover:bg-neutral-700 transition-colors"
											title={`Open token #${id} details`}
										>
											#{id}
										</button>
									))}
								</div>
							)}
							{tokensTruncated && totalMinted > 0 && (
								<div className="mt-2 text-[11px] text-neutral-500 dark:text-neutral-400">
									Toplam {totalMinted} token var, ilk {MAX_TOKEN_DISPLAY} tanesi listeleniyor.
								</div>
							)}
						</div>
					</div>
				</section>
			</ChainGuard>

		{selectedTokenId !== null && (
			<div
				className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
				onClick={() => setSelectedTokenId(null)}
				role="dialog"
				aria-modal="true"
				aria-labelledby="token-details-title"
			>
				<div
					className="w-full max-w-lg rounded-xl border border-neutral-500 bg-neutral-100 p-5 shadow-2xl dark:border-neutral-500 dark:bg-neutral-900"
					onClick={(e) => e.stopPropagation()}
				>
					<div className="flex items-center justify-between">
						<div>
					<p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
							Token #{selectedTokenId}
						</p>
							<h3
								id="token-details-title"
								className="mt-0.5 text-base font-semibold text-neutral-900 dark:text-neutral-50"
							>
								Token Details
							</h3>
						</div>
							<button
								type="button"
								onClick={() => setSelectedTokenId(null)}
								className="rounded-full p-1 text-neutral-500 hover:bg-neutral-200 dark:text-neutral-300 dark:hover:bg-neutral-700"
							>
								✕
							</button>
						</div>

						<div className="mt-3 space-y-2 text-sm">
							{tokenDetailsLoading ? (
								<div className="text-neutral-500 dark:text-neutral-400">
									Loading token data...
								</div>
							) : tokenDetailsError ? (
								<div className="text-red-600 dark:text-red-400">
									{tokenDetailsError.message}
								</div>
							) : tokenDetails ? (
								<>
									<div className="flex justify-between gap-2">
										<span className="text-neutral-500 dark:text-neutral-400">
											Owner
										</span>
										<a
											href={`${etherscanBase}/address/${tokenDetails.owner}`}
											target="_blank"
											rel="noreferrer"
											className="font-mono text-blue-600 hover:underline dark:text-blue-400"
										>
											{shortenAddress(tokenDetails.owner)}
										</a>
									</div>
									<div className="flex justify-between gap-2">
										<span className="text-neutral-500 dark:text-neutral-400">
											salePrice
										</span>
										<span className="font-mono font-semibold">
											{formatToken(
												tokenDetails.tokenInfo.salePrice,
												dec,
												sym,
												6,
											)}
										</span>
									</div>
									<div className="flex justify-between gap-2">
										<span className="text-neutral-500 dark:text-neutral-400">
											proceedStatus
										</span>
										<span className="font-medium">
											{formatBool(
												tokenDetails.tokenInfo.proceedStatus,
											)}
										</span>
									</div>
									<div className="flex justify-between gap-2">
										<span className="text-neutral-500 dark:text-neutral-400">
											tokenURI
										</span>
										{tokenDetails.tokenURI ? (
											<a
												href={tokenDetails.tokenURI}
												target="_blank"
												rel="noreferrer"
												className="font-mono text-blue-600 hover:underline dark:text-blue-400 break-all text-right"
											>
												{tokenDetails.tokenURI}
											</a>
										) : (
											<span className="text-neutral-500 dark:text-neutral-400 text-right">
												-
											</span>
										)}
									</div>
									{tokenPreviewSrc && (
										<div className="mt-2">
											<div className="text-xs text-neutral-500 dark:text-neutral-400 mb-1">
												Render
											</div>
											<img
												src={tokenPreviewSrc}
												alt={`Token ${selectedTokenId} preview`}
												className="w-full rounded-lg border border-neutral-500 dark:border-neutral-500"
												onError={(e) => {
													(e.currentTarget as HTMLImageElement).style.display =
														"none";
												}}
											/>
										</div>
									)}
								</>
							) : (
								<div className="text-neutral-500 dark:text-neutral-400">
									Select an ID from the list for token info.
								</div>
							)}
						</div>

						<div className="mt-4 flex justify-end">
							<button
								type="button"
								onClick={() => refetchTokenDetails()}
								className="rounded-lg border border-neutral-500 bg-neutral-100 px-3 py-1.5 text-sm font-medium text-neutral-700 hover:bg-neutral-200 dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-700"
								disabled={tokenDetailsLoading || selectedTokenId === null}
							>
								Refetch
							</button>
						</div>
					</div>
				</div>
			)}
		</main>
	);
}
