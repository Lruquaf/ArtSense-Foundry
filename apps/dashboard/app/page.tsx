"use client";

// Force dynamic rendering - this page needs runtime environment variables
export const dynamic = "force-dynamic";

import { getContract } from "thirdweb";
import { useReadContract, useActiveWalletChain } from "thirdweb/react";
import {
	getArtSenseV2Contract,
	getErc20Contract,
	SEPOLIA_CHAIN_ID,
} from "@fragmented-art/contracts";

import { getClient, getAlchemyApiKey, getContractAddress } from "@/lib/web3";
import { StatCard } from "@/components/StatCard";
import { Skeleton } from "@/components/Skeleton";
import {
	shortenAddress,
	formatBool,
	formatBps,
	secondsToHuman,
	formatToken,
} from "@/lib/format";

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
					Lütfen wallet’ını <b>Sepolia</b> ağına geçir.
				</p>
			</div>
		);
	}

	return <>{children}</>;
}

export default function Page() {
	const client = getClient();
	const alchemyKey = getAlchemyApiKey();
	const contractAddress = getContractAddress();

	const artsense = getArtSenseV2Contract({
		client,
		alchemyApiKey: alchemyKey,
		address: contractAddress,
	});

	// --- Artsense reads (ABI üzerinden method name) ---
	const saleEnabled = useReadContract({
		contract: artsense,
		method: "saleEnabled",
		params: [],
	});
	const paused = useReadContract({
		contract: artsense,
		method: "paused",
		params: [],
	});
	const dueDate = useReadContract({
		contract: artsense,
		method: "dueDate",
		params: [],
	});

	const publicMinted = useReadContract({
		contract: artsense,
		method: "publicMinted",
		params: [],
	});
	const reservedMinted = useReadContract({
		contract: artsense,
		method: "reservedMinted",
		params: [],
	});

	const totalSupply = useReadContract({
		contract: artsense,
		method: "totalSupply",
		params: [],
	});
	const MAX_SUPPLY = useReadContract({
		contract: artsense,
		method: "MAX_SUPPLY",
		params: [],
	});
	const PUBLIC_SUPPLY = useReadContract({
		contract: artsense,
		method: "PUBLIC_SUPPLY",
		params: [],
	});
	const RESERVE_SUPPLY = useReadContract({
		contract: artsense,
		method: "RESERVE_SUPPLY",
		params: [],
	});

	const preSalePrice = useReadContract({
		contract: artsense,
		method: "preSalePrice",
		params: [],
	});
	const openSalePrice = useReadContract({
		contract: artsense,
		method: "openSalePrice",
		params: [],
	});

	const preSaleQuantity = useReadContract({
		contract: artsense,
		method: "preSaleQuantity",
		params: [],
	});
	const openSaleQuantity = useReadContract({
		contract: artsense,
		method: "openSaleQuantity",
		params: [],
	});

	const maxPerWallet = useReadContract({
		contract: artsense,
		method: "maxPerWallet",
		params: [],
	});
	const refundFeeBps = useReadContract({
		contract: artsense,
		method: "refundFeeBps",
		params: [],
	});

	const auctionProceedsPerToken = useReadContract({
		contract: artsense,
		method: "auctionProceedsPerToken",
		params: [],
	});

	const paymentToken = useReadContract({
		contract: artsense,
		method: "paymentToken",
		params: [],
	});

	// ABI’de adı buysa:
	const inventorySize = useReadContract({
		contract: artsense,
		method: "refundedTokensLength",
		params: [],
	});

	const paymentTokenAddr =
		(paymentToken.data as `0x${string}` | undefined) ?? undefined;

	// ERC20 contract wrapper (symbol/decimals/balance)
	const erc20 = paymentTokenAddr
		? getErc20Contract({
				client,
				alchemyApiKey: alchemyKey,
				token: paymentTokenAddr,
		  })
		: null;

	const tokenSymbol = useReadContract({
		contract: erc20 ?? artsense,
		method: "symbol",
		params: [],
		queryOptions: { enabled: Boolean(erc20) },
	} as any);

	const tokenDecimals = useReadContract({
		contract: erc20 ?? artsense,
		method: "decimals",
		params: [],
		queryOptions: { enabled: Boolean(erc20) },
	} as any);

	const treasuryBalance = useReadContract({
		contract: erc20 ?? artsense,
		method: "balanceOf",
		params: [artsense.address],
		queryOptions: { enabled: Boolean(erc20) },
	} as any);

	const topLoading =
		saleEnabled.isLoading ||
		paused.isLoading ||
		dueDate.isLoading ||
		totalSupply.isLoading ||
		paymentToken.isLoading;

	if (topLoading) {
		return (
			<main className="mx-auto max-w-6xl px-4 py-10">
				<header className="mb-6">
					<div className="text-sm text-neutral-500 dark:text-neutral-400">
						ArtSenseV2 • Admin Dashboard (MVP-1) • Sepolia
					</div>
					<h1 className="mt-2 text-3xl font-semibold">
						Overview / Status
					</h1>
				</header>
				<SkeletonGrid count={9} />
			</main>
		);
	}

	const due = (dueDate.data as bigint | undefined) ?? undefined;
	const dueSec = due ? Number(due) : undefined;
	const refundOpen = dueSec !== undefined ? nowSec() < dueSec : undefined;
	const remaining =
		dueSec !== undefined ? Math.max(0, dueSec - nowSec()) : undefined;

	const dec = (tokenDecimals.data as number | undefined) ?? 18;
	const sym = (tokenSymbol.data as string | undefined) ?? undefined;

	return (
		<main className="mx-auto max-w-6xl px-4 py-10">
			<header className="flex flex-col gap-2">
				<div className="text-sm text-neutral-500 dark:text-neutral-400">
					ArtSenseV2 • Admin Dashboard (MVP-1) • Sepolia
				</div>
				<h1 className="text-3xl font-semibold">Overview / Status</h1>

				<div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
					<span className="rounded-full border border-neutral-200 bg-white px-3 py-1 dark:border-neutral-800 dark:bg-neutral-950">
						Network: <b>Sepolia</b>
					</span>

					<a
						className="rounded-full border border-neutral-200 bg-white px-3 py-1 hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-950 dark:hover:bg-neutral-900"
						href={`${ETHERSCAN_BASE}/address/${artsense.address}`}
						target="_blank"
						rel="noreferrer"
						title={artsense.address}
					>
						Contract: <b>{shortenAddress(artsense.address)}</b>
					</a>

					<span className="rounded-full border border-neutral-200 bg-white px-3 py-1 dark:border-neutral-800 dark:bg-neutral-950">
						RPC: <b>Alchemy</b>
					</span>
				</div>
			</header>

			<ChainGuard>
				<section className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
					<StatCard
						title="Sale Enabled"
						loading={saleEnabled.isLoading}
						value={formatBool(
							saleEnabled.data as boolean | undefined
						)}
						right={
							<span className="text-xs text-neutral-500">
								paused:{" "}
								<b className="text-neutral-700 dark:text-neutral-200">
									{paused.isLoading
										? "…"
										: formatBool(
												paused.data as
													| boolean
													| undefined
										  )}
								</b>
							</span>
						}
					/>

					<StatCard
						title="Refund Window"
						loading={dueDate.isLoading}
						value={
							refundOpen === undefined
								? "-"
								: refundOpen
								? "OPEN"
								: "CLOSED"
						}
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
						loading={inventorySize.isLoading}
						value={
							(
								inventorySize.data as bigint | undefined
							)?.toString() ?? "-"
						}
						subValue={
							<span className="text-xs">
								ABI’de method adı farklıysa burada değiştir.
							</span>
						}
					/>

					<StatCard
						title="Total Supply"
						loading={totalSupply.isLoading}
						value={
							(
								totalSupply.data as bigint | undefined
							)?.toString() ?? "-"
						}
						subValue={
							<>
								MAX_SUPPLY:{" "}
								<b>
									{(
										MAX_SUPPLY.data as bigint | undefined
									)?.toString() ?? "-"}
								</b>
							</>
						}
					/>

					<StatCard
						title="Public / Reserve Minted"
						loading={
							publicMinted.isLoading || reservedMinted.isLoading
						}
						value={
							<>
								{(
									publicMinted.data as bigint | undefined
								)?.toString() ?? "-"}{" "}
								/{" "}
								{(
									reservedMinted.data as bigint | undefined
								)?.toString() ?? "-"}
							</>
						}
						subValue={
							<>
								PUBLIC_SUPPLY:{" "}
								<b>
									{(
										PUBLIC_SUPPLY.data as bigint | undefined
									)?.toString() ?? "-"}
								</b>{" "}
								• RESERVE_SUPPLY:{" "}
								<b>
									{(
										RESERVE_SUPPLY.data as
											| bigint
											| undefined
									)?.toString() ?? "-"}
								</b>
							</>
						}
					/>

					<StatCard
						title="Sale Prices"
						loading={
							preSalePrice.isLoading ||
							openSalePrice.isLoading ||
							tokenDecimals.isLoading ||
							tokenSymbol.isLoading
						}
						value={
							<div className="leading-6">
								<div>
									Pre:{" "}
									<b>
										{formatToken(
											preSalePrice.data as
												| bigint
												| undefined,
											dec,
											sym,
											6
										)}
									</b>
								</div>
								<div>
									Open:{" "}
									<b>
										{formatToken(
											openSalePrice.data as
												| bigint
												| undefined,
											dec,
											sym,
											6
										)}
									</b>
								</div>
							</div>
						}
						subValue={
							<span className="text-xs">
								decimals: <b>{dec}</b> • token:{" "}
								{paymentTokenAddr ? (
									<a
										className="underline underline-offset-2"
										href={`${ETHERSCAN_BASE}/address/${paymentTokenAddr}`}
										target="_blank"
										rel="noreferrer"
									>
										{shortenAddress(paymentTokenAddr)}
									</a>
								) : (
									"-"
								)}
							</span>
						}
					/>

					<StatCard
						title="Quantities / Max Per Wallet"
						loading={
							preSaleQuantity.isLoading ||
							openSaleQuantity.isLoading ||
							maxPerWallet.isLoading ||
							refundFeeBps.isLoading
						}
						value={
							<div className="leading-6">
								<div>
									preQty:{" "}
									<b>
										{(
											preSaleQuantity.data as
												| bigint
												| undefined
										)?.toString() ?? "-"}
									</b>{" "}
									• openQty:{" "}
									<b>
										{(
											openSaleQuantity.data as
												| bigint
												| undefined
										)?.toString() ?? "-"}
									</b>
								</div>
								<div>
									maxPerWallet:{" "}
									<b>
										{(
											maxPerWallet.data as
												| bigint
												| undefined
										)?.toString() ?? "-"}
									</b>{" "}
									• refundFee:{" "}
									<b>
										{formatBps(
											refundFeeBps.data as
												| bigint
												| undefined
										)}
									</b>
								</div>
							</div>
						}
					/>

					<StatCard
						title="Auction Proceeds Per Token"
						loading={
							auctionProceedsPerToken.isLoading ||
							tokenDecimals.isLoading ||
							tokenSymbol.isLoading
						}
						value={formatToken(
							auctionProceedsPerToken.data as bigint | undefined,
							dec,
							sym,
							6
						)}
					/>

					<StatCard
						title="Treasury (ERC20)"
						loading={
							tokenSymbol.isLoading ||
							tokenDecimals.isLoading ||
							treasuryBalance.isLoading
						}
						value={
							<b>
								{formatToken(
									treasuryBalance.data as bigint | undefined,
									dec,
									sym,
									6
								)}
							</b>
						}
						subValue={
							<span className="text-xs">
								balanceOf(contract). Token:{" "}
								{paymentTokenAddr ? (
									<a
										className="underline underline-offset-2"
										href={`${ETHERSCAN_BASE}/address/${paymentTokenAddr}`}
										target="_blank"
										rel="noreferrer"
									>
										{shortenAddress(paymentTokenAddr)}
									</a>
								) : (
									"-"
								)}
							</span>
						}
					/>
				</section>

				<footer className="mt-10 text-xs text-neutral-500 dark:text-neutral-400">
					Live on-chain reads via thirdweb + Alchemy RPC.
				</footer>
			</ChainGuard>
		</main>
	);
}
