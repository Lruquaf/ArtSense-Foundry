"use client";

// Force dynamic rendering - this page needs runtime environment variables
export const dynamic = "force-dynamic";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";

import { useActiveWalletChain } from "thirdweb/react";
import {
	getArtSenseV3Contract,
	SEPOLIA_CHAIN_ID,
} from "@fragmented-art/contracts";

import { getClient, getAlchemyApiKey } from "@/lib/web3";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";
import { ContractLabel } from "@/components/ContractLabel";
import { StatCard } from "@/components/StatCard";
import { Skeleton } from "@/components/Skeleton";
import {
	shortenAddress,
	formatBool,
	formatBps,
	secondsToHuman,
	formatToken,
} from "@/lib/format";
import { useContractStates, type ContractStates } from "@/lib/hooks/useContractStates";
import { useTokenInfoByTokenId } from "@/lib/hooks";
import { useExcludedWallets } from "@/lib/hooks/useExcludedWallets";
import {
	exportContractStatesToCSV,
	exportContractStatesToJSON,
} from "@/lib/utils/export";

const ETHERSCAN_BASE = "https://sepolia.etherscan.io";

function nowSec() {
	return Math.floor(Date.now() / 1000);
}

function SkeletonGrid({ count = 9 }: { count?: number }) {
	return (
		<div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
			{Array.from({ length: count }).map((_, i) => (
				<Skeleton key={i} className="h-32 rounded-2xl" />
			))}
		</div>
	);
}

function ChainGuard({ children }: { children: React.ReactNode }) {
	const chain = useActiveWalletChain();

	// Wallet bağlı değilse (read-only) bloklamıyoruz
	if (!chain) return <>{children}</>;

	if (chain.id !== SEPOLIA_CHAIN_ID) {
		return (
			<div className="mt-8 rounded-2xl border border-red-500 bg-red-50 p-6 text-red-800 dark:bg-red-950/30 dark:text-red-200">
				<h2 className="text-lg font-semibold">Wrong Network</h2>
				<p className="mt-2 text-sm">
					Lütfen wallet'ını <b>Sepolia</b> ağına geçir.
				</p>
			</div>
		);
	}

	return <>{children}</>;
}

export default function Page() {
	const [exportMenuOpen, setExportMenuOpen] = useState(false);
	const exportMenuRef = useRef<HTMLDivElement>(null);
	// Token info by tokenId
	const [tokenIdInput, setTokenIdInput] = useState("");
	const [submittedTokenId, setSubmittedTokenId] = useState<string | null>(null);

	const client = getClient();
	const alchemyKey = getAlchemyApiKey();
	const { selectedContract } = useSelectedContract();

	const artsense = selectedContract?.address
		? getArtSenseV3Contract({
				client,
				alchemyApiKey: alchemyKey,
				address: selectedContract.address,
			})
		: null;

	// Multicall ile tüm state'leri tek seferde oku
	const {
		data: states,
		isLoading,
		error,
		isRefetching,
		refetch,
	} = useContractStates();

	const {
		data: tokenInfoData,
		isLoading: tokenInfoLoading,
		error: tokenInfoError,
	} = useTokenInfoByTokenId(submittedTokenId);

	const {
		data: excludedWallets,
		isLoading: excludedWalletsLoading,
		error: excludedWalletsError,
	} = useExcludedWallets();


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

	if (!selectedContract) {
		return (
			<main className="mx-auto max-w-6xl px-4 py-10">
				<header className="mb-6">
					<div className="text-sm text-neutral-500 dark:text-neutral-400">
						ArtSenseV3 • Admin Dashboard (MVP-1) • Sepolia
					</div>
					<h1 className="mt-2 text-3xl font-semibold">
						Overview / Status
					</h1>
				</header>
				<div className="rounded-2xl border border-amber-500 bg-amber-50 p-6 text-amber-800 dark:border-amber-600 dark:bg-amber-950/30 dark:text-amber-200">
					<p className="font-medium">Lütfen navbar'dan kontrat seçin.</p>
					<p className="mt-2 text-sm opacity-90">
						Kontrat listesi yükleniyor veya henüz bir kontrat seçilmedi.
					</p>
				</div>
			</main>
		);
	}

	if (isLoading) {
		return (
			<main className="mx-auto max-w-6xl px-4 py-10">
				<header className="mb-6">
					<div className="text-sm text-neutral-500 dark:text-neutral-400">
						ArtSenseV3 • Admin Dashboard (MVP-1) • Sepolia
					</div>
					<h1 className="mt-2 text-3xl font-semibold">
						Overview / Status
					</h1>
				</header>
				<SkeletonGrid count={9} />
			</main>
		);
	}

	if (error) {
		return (
			<main className="mx-auto max-w-6xl px-4 py-10">
				<header className="mb-6">
					<div className="text-sm text-neutral-500 dark:text-neutral-400">
						ArtSenseV3 • Admin Dashboard (MVP-1) • Sepolia
					</div>
					<h1 className="mt-2 text-3xl font-semibold">
						Overview / Status
					</h1>
				</header>
				<div className="mt-8 rounded-2xl border border-red-500 bg-red-50 p-6 text-red-800 dark:bg-red-950/30 dark:text-red-200">
					<h2 className="text-lg font-semibold">Error Loading Contract States</h2>
					<p className="mt-2 text-sm">
						{typeof error === "object" && error !== null && "message" in error ? String((error as Error).message) : "Failed to read contract states"}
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

	const s = states as unknown as ContractStates;
	const dueSec = s.dueDate ? Number(s.dueDate) : undefined;
	const refundOpen = dueSec !== undefined ? nowSec() < dueSec : undefined;
	const remaining =
		dueSec !== undefined ? Math.max(0, dueSec - nowSec()) : undefined;

	const dec = s.tokenDecimals ?? 18;
	const sym = s.tokenSymbol;

	return (
		<main className="mx-auto max-w-6xl px-4 py-10">
			<header className="flex flex-col gap-2">
				<div className="flex items-center justify-between">
					<div>
						<div className="text-sm text-neutral-500 dark:text-neutral-400">
							ArtSenseV3 • Admin Dashboard (MVP-1) • Sepolia
						</div>
						<h1 className="text-3xl font-semibold">Overview / Status</h1>
					</div>
					<div className="flex items-center gap-2">
						{isRefetching && (
							<span className="text-xs text-neutral-500 dark:text-neutral-400">
								Refreshing...
							</span>
						)}
						<button
							onClick={() => refetch()}
							disabled={isRefetching || isLoading}
							className="flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 disabled:cursor-not-allowed dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800 transition-colors"
							title="Refresh contract states"
						>
							<svg
								xmlns="http://www.w3.org/2000/svg"
								className={`h-4 w-4 ${isRefetching ? "animate-spin" : ""}`}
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
								className="flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800 transition-colors"
								title="Export contract states"
							>
								<svg
									xmlns="http://www.w3.org/2000/svg"
									className="h-4 w-4"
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
									<path
										strokeLinecap="round"
										strokeLinejoin="round"
										d="M19 9l-7 7-7-7"
									/>
								</svg>
							</button>
							{exportMenuOpen && (
								<div className="absolute right-0 top-full mt-1 z-10">
									<div className="rounded-lg border border-neutral-200 bg-white shadow-lg dark:border-neutral-700 dark:bg-neutral-900 overflow-hidden min-w-[160px]">
										<button
											onClick={() => {
												exportContractStatesToCSV(s);
												setExportMenuOpen(false);
											}}
											className="block w-full px-4 py-2 text-left text-sm text-neutral-700 hover:bg-neutral-50 dark:text-neutral-200 dark:hover:bg-neutral-800 transition-colors"
										>
											Export as CSV
										</button>
										<button
											onClick={() => {
												exportContractStatesToJSON(s);
												setExportMenuOpen(false);
											}}
											className="block w-full px-4 py-2 text-left text-sm text-neutral-700 hover:bg-neutral-50 dark:text-neutral-200 dark:hover:bg-neutral-800 transition-colors"
										>
											Export as JSON
										</button>
									</div>
								</div>
							)}
						</div>
					</div>
				</div>

				<div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
					<span className="rounded-full border border-neutral-200 bg-white px-3 py-1 dark:border-neutral-800 dark:bg-neutral-950">
						Network: <b>Sepolia</b>
					</span>

					<div className="rounded-full border border-neutral-200 bg-white px-3 py-1 dark:border-neutral-800 dark:bg-neutral-950">
						<ContractLabel
							address={selectedContract.address}
							name={selectedContract.name}
							symbol={selectedContract.symbol}
						/>
					</div>

					<span className="rounded-full border border-neutral-200 bg-white px-3 py-1 dark:border-neutral-800 dark:bg-neutral-950">
						RPC: <b>Alchemy</b> • <b>Multicall</b>
					</span>
				</div>
			</header>


			<ChainGuard>
				<section className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
					<StatCard
						title="Sale Enabled"
						loading={isLoading}
						value={formatBool(s.saleEnabled)}
						error={error}
						onRetry={() => refetch()}
						right={
							<span className="text-xs text-neutral-500">
								paused:{" "}
								<b className="text-neutral-700 dark:text-neutral-200">
									{formatBool(s.paused)}
								</b>
							</span>
						}
					/>

					<StatCard
						title="Refund Window"
						loading={isLoading}
						value={
							refundOpen === undefined
								? "-"
								: refundOpen
								? "OPEN"
								: "CLOSED"
						}
						error={error}
						onRetry={() => refetch()}
						subValue={
							dueSec === undefined ? (
								"-"
							) : (
								<>
									dueDate:{" "}
									<b>
										{new Date(
											dueSec * 1000
										).toLocaleString()}
									</b>{" "}
									• remaining:{" "}
									<b>{secondsToHuman(remaining)}</b>
								</>
							)
						}
					/>

					<StatCard
						title="Inventory Size"
						loading={isLoading}
						value={s.refundedTokens.length.toString()}
						error={error}
						onRetry={() => refetch()}
						subValue={
							s.refundedTokens.length > 0 ? (
								<div className="mt-2 text-xs">
									<div className="font-medium mb-1">
										Refunded Token IDs ({s.refundedTokens.length}):
									</div>
									<div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
										{s.refundedTokens.map((tokenId, idx) => (
											<a
												key={idx}
												href={`${ETHERSCAN_BASE}/token/${selectedContract.address}?a=${tokenId.toString()}`}
												target="_blank"
												rel="noreferrer"
												className="inline-block rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 transition-colors"
												title={`View token #${tokenId.toString()} on Etherscan`}
											>
												#{tokenId.toString()}
											</a>
										))}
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
						loading={excludedWalletsLoading}
						value={excludedWallets?.length.toString() ?? "0"}
						error={excludedWalletsError}
						onRetry={() => {}}
						subValue={
							excludedWallets && excludedWallets.length > 0 ? (
								<div className="mt-2 text-xs">
									<div className="font-medium mb-1">
										Wallet Limit Excluded Addresses ({excludedWallets.length}):
									</div>
									<div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
										{excludedWallets.map((address, idx) => (
											<a
												key={idx}
												href={`${ETHERSCAN_BASE}/address/${address}`}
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
						onRetry={() => refetch()}
						subValue={
							<>
								MAX_SUPPLY: <b>{s.MAX_SUPPLY.toString()}</b>
							</>
						}
					/>

					<StatCard
						title="Public / Reserve Minted"
						loading={isLoading}
						value={
							<>
								{s.publicMinted.toString()} /{" "}
								{s.reservedMinted.toString()}
							</>
						}
						error={error}
						onRetry={() => refetch()}
						subValue={
							<>
								PUBLIC_SUPPLY:{" "}
								<b>{s.PUBLIC_SUPPLY.toString()}</b> • RESERVE_SUPPLY:{" "}
								<b>{s.RESERVE_SUPPLY.toString()}</b>
							</>
						}
					/>

					<StatCard
						title="Sale Prices"
						loading={isLoading}
						value={
							<div className="leading-6">
								<div>
									Pre:{" "}
									<b>
										{formatToken(s.preSalePrice, dec, sym, 6)}
									</b>
								</div>
								<div>
									Open:{" "}
									<b>
										{formatToken(s.openSalePrice, dec, sym, 6)}
									</b>
								</div>
							</div>
						}
						error={error}
						onRetry={() => refetch()}
						subValue={
							<span className="text-xs">
								decimals: <b>{dec}</b> • token:{" "}
								{s.paymentToken &&
								s.paymentToken !==
									"0x0000000000000000000000000000000000000000" ? (
									<a
										className="underline underline-offset-2"
										href={`${ETHERSCAN_BASE}/address/${s.paymentToken}`}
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

					<StatCard
						title="Quantities / Max Per Wallet"
						loading={isLoading}
						value={
							<div className="leading-6">
								<div>
									preQty: <b>{s.preSaleQuantity.toString()}</b> • openQty:{" "}
									<b>{s.openSaleQuantity.toString()}</b>
								</div>
								<div>
									maxPerWallet: <b>{s.maxPerWallet.toString()}</b> • refundFee:{" "}
									<b>{formatBps(s.refundFeeBps)}</b>
								</div>
							</div>
						}
						error={error}
						onRetry={() => refetch()}
					/>

					<StatCard
						title="Auction Proceeds Per Token"
						loading={isLoading}
						value={formatToken(
							s.auctionProceedsPerToken,
							dec,
							sym,
							6
						)}
						error={error}
						onRetry={() => refetch()}
					/>

					<StatCard
						title="Treasury (ERC20)"
						loading={isLoading}
						value={
							<b>
								{formatToken(
									s.treasuryBalance,
									dec,
									sym,
									6
								)}
							</b>
						}
						error={error}
						onRetry={() => refetch()}
						subValue={
							<span className="text-xs">
								balanceOf(contract). Token:{" "}
								{s.paymentToken &&
								s.paymentToken !==
									"0x0000000000000000000000000000000000000000" ? (
									<a
										className="underline underline-offset-2"
										href={`${ETHERSCAN_BASE}/address/${s.paymentToken}`}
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

					<StatCard
						title="Token Info by ID"
						loading={tokenInfoLoading}
						value={
							submittedTokenId && tokenInfoData ? (
								<div className="space-y-2 text-sm">
									<div className="flex justify-between gap-2">
										<span className="text-neutral-500 dark:text-neutral-400">salePrice:</span>
										<span className="font-mono font-semibold">
											{tokenInfoData.salePrice.toString()}
											{s.tokenDecimals != null && s.tokenSymbol && (
												<span className="ml-1 text-neutral-500">
													({formatToken(tokenInfoData.salePrice, s.tokenDecimals, s.tokenSymbol, 6)})
												</span>
											)}
										</span>
									</div>
									<div className="flex justify-between gap-2">
										<span className="text-neutral-500 dark:text-neutral-400">proceedStatus:</span>
										<span className="font-medium">
											{formatBool(tokenInfoData.proceedStatus)}
										</span>
									</div>
								</div>
							) : (
								<div className="flex flex-wrap items-center gap-2">
									<input
										type="text"
										inputMode="numeric"
										placeholder="Token ID"
										value={tokenIdInput}
										onChange={(e) => setTokenIdInput(e.target.value)}
										onKeyDown={(e) => {
											if (e.key === "Enter" && tokenIdInput.trim()) {
												setSubmittedTokenId(tokenIdInput.trim() || null);
											}
										}}
										className="w-32 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
									/>
									<button
										type="button"
										onClick={() => setSubmittedTokenId(tokenIdInput.trim() || null)}
										disabled={!tokenIdInput.trim()}
										className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800"
									>
										Query
									</button>
								</div>
							)
						}
						error={tokenInfoError}
						onRetry={() => submittedTokenId && setSubmittedTokenId(submittedTokenId)}
						subValue={
							submittedTokenId ? (
								<span className="text-xs text-neutral-500">
									Token ID: <b>{submittedTokenId}</b>
									{tokenInfoData && (
										<a
											href={`${ETHERSCAN_BASE}/token/${selectedContract.address}?a=${submittedTokenId}`}
											target="_blank"
											rel="noreferrer"
											className="ml-2 text-blue-600 hover:underline dark:text-blue-400"
										>
											View on Etherscan
										</a>
									)}
								</span>
							) : (
								<span className="text-xs text-neutral-500">
									Enter a token ID to query salePrice and proceedStatus
								</span>
							)
						}
					/>
				</section>

				<footer className="mt-10 flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
					<div>
						Live on-chain reads via multicall (viem) + Alchemy RPC. Auto-refresh every 30s.
					</div>
					{isRefetching && (
						<div className="flex items-center gap-1">
							<div className="h-2 w-2 animate-pulse rounded-full bg-green-500"></div>
							<span>Refreshing...</span>
						</div>
					)}
				</footer>
			</ChainGuard>
		</main>
	);
}
