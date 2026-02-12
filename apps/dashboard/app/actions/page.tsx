"use client";

import { useActiveAccount, useActiveWalletChain } from "thirdweb/react";
import { ConnectButton } from "thirdweb/react";
import { createWallet } from "thirdweb/wallets";
import { getClient } from "@/lib/web3";
import { CategorySection } from "@/components/tx-builder/CategorySection";
import { TransactionHistoryWidget } from "@/components/tx-builder/TransactionHistoryWidget";
import {
	getAllCategories,
	getFunctionsByCategory,
} from "@/lib/tx-builder/functions";

// Configure wallets - only external wallets, no social login
const wallets = [
	createWallet("io.metamask"),
	createWallet("com.coinbase.wallet"),
	createWallet("me.rainbow"),
	createWallet("io.zerion.wallet"),
];

export default function ActionsPage() {
	const account = useActiveAccount();
	const chain = useActiveWalletChain();
	const categories = getAllCategories();

	return (
		<main className="mx-auto max-w-[1400px] px-4 py-10">
			<header className="mb-6">
				<div className="flex items-center justify-between">
					<div>
						<div className="text-sm text-neutral-500 dark:text-neutral-400">
							ArtSenseV2 • Actions • Sepolia
						</div>
						<h1 className="mt-2 text-3xl font-semibold">Actions</h1>
						<p className="text-sm text-neutral-600 mt-1 dark:text-neutral-400">
							Execute owner functions on the ArtSenseV2 contract
						</p>
					</div>
				<div className="flex items-center gap-2">
					<ConnectButton
						client={getClient()}
						wallets={wallets}
						connectButton={{
							label: account ? "Disconnect" : "Connect Wallet",
							className: account
								? "!py-2 !px-4 !text-sm !rounded-lg !border !border-neutral-300 !bg-white hover:!bg-neutral-50 dark:!border-neutral-700 dark:!bg-neutral-900 dark:hover:!bg-neutral-800 !transition-colors"
								: "!py-2 !px-4 !text-sm !rounded-lg !bg-blue-600 hover:!bg-blue-700 !text-white !transition-colors",
						}}
						connectModal={{
							showThirdwebBranding: false,
						}}
						detailsButton={{
							showBalance: false,
						}}
					/>
				</div>
				</div>
			</header>

			{!account && (
				<div className="mb-6 rounded-xl border border-amber-500 bg-amber-50 p-4 dark:border-amber-600 dark:bg-amber-950/40">
					<p className="text-sm text-amber-800 dark:text-amber-200">
						⚠️ Please connect your wallet to execute transactions.
					</p>
				</div>
			)}

			{account && chain && chain.id !== 11155111 && (
				<div className="mb-6 rounded-xl border border-red-500 bg-red-50 p-4 dark:border-red-600 dark:bg-red-950/40">
					<p className="text-sm text-red-800 dark:text-red-200">
						⚠️ Please switch to <strong>Sepolia</strong> network to execute transactions.
					</p>
				</div>
			)}

			<div className="flex flex-col lg:flex-row gap-6 items-start">
				{/* Transaction History Widget - Sticky Sidebar (Desktop) / Top (Mobile) */}
				<div className="w-full lg:w-72 flex-shrink-0 order-2 lg:order-1">
					<div className="lg:sticky lg:top-4">
						<TransactionHistoryWidget />
					</div>
				</div>

				{/* Main Content - Transaction Categories */}
				<div className="flex-1 w-full space-y-3 order-1 lg:order-2">
					{categories.map((category) => {
						const functions = getFunctionsByCategory(category);
						return (
							<CategorySection
								key={category}
								category={category}
								functions={functions}
							/>
						);
					})}
				</div>
			</div>
		</main>
	);
}
