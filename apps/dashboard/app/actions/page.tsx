"use client";

import { useActiveAccount, useActiveWalletChain } from "thirdweb/react";
import { ConnectButton } from "thirdweb/react";
import { createWallet } from "thirdweb/wallets";
import { getClient } from "@/lib/web3";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";
import { ContractLabel } from "@/components/ContractLabel";
import { CategorySection } from "@/components/tx-builder/CategorySection";
import { TransactionHistoryWidget } from "@/components/tx-builder/TransactionHistoryWidget";
import {
	getAllCategories,
	getFunctionsByCategory,
} from "@/lib/tx-builder/functions";
import { SafeProposalList } from "@/components/tx-builder/SafeProposalList";
import { useSafeProposals } from "@/lib/hooks";
import { getNetworkByChainId } from "@/lib/config/network";
import { SAFE_CONFIG } from "@/lib/safe/config";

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
	const { selectedContract } = useSelectedContract();
	const categories = getAllCategories();
	const { proposals, isInitialLoading } = useSafeProposals();
	const hasPendingSafeProposal =
		!isInitialLoading &&
		proposals.some(
			(p) =>
				p.to?.toLowerCase() === selectedContract?.address?.toLowerCase()
		);

	// A-2: Dinamik zincir adı — getNetworkByChainId ile merkezi config'den
	const expectedNetwork = getNetworkByChainId(SAFE_CONFIG.CHAIN_ID);
	const isWrongChain = account && chain && chain.id !== SAFE_CONFIG.CHAIN_ID;

	return (
		<main className="mx-auto max-w-6xl px-4 py-10">
			<header className="mb-6">
				<div className="flex items-center justify-between">
					<div>
						<div className="flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400">
							<span>ArtSenseV3 • Actions • {expectedNetwork.label}</span>
							{selectedContract && (
								<ContractLabel
									address={selectedContract.address}
									name={selectedContract.name}
									symbol={selectedContract.symbol}
									compact
								/>
							)}
						</div>
						<h1 className="mt-2 text-3xl font-semibold">Actions</h1>
						<p className="text-sm text-neutral-600 mt-1 dark:text-neutral-400">
							Execute owner functions on the ArtSenseV3 contract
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
					/>
				</div>
				</div>
			</header>

			{!selectedContract && (
				<div className="mb-6 rounded-xl border border-amber-500 bg-amber-50 p-4 dark:border-amber-600 dark:bg-amber-950/40">
					<p className="text-sm text-amber-800 dark:text-amber-200">
						⚠️ Please select a contract from the navbar.
					</p>
				</div>
			)}

			{!account && (
				<div className="mb-6 rounded-xl border border-amber-500 bg-amber-50 p-4 dark:border-amber-600 dark:bg-amber-950/40">
					<p className="text-sm text-amber-800 dark:text-amber-200">
						⚠️ Please connect your wallet to execute transactions.
					</p>
				</div>
			)}

			{isWrongChain && (
				<div className="mb-6 rounded-xl border border-red-500 bg-red-50 p-4 dark:border-red-600 dark:bg-red-950/40">
					<p className="text-sm text-red-800 dark:text-red-200">
						⚠️ Please switch to <strong>{expectedNetwork.label}</strong> network to execute transactions.
					</p>
				</div>
			)}

			{/* Top Section: Safe Proposals (1/2) + Transaction History (1/2) */}
			<div className="mb-6 flex flex-col lg:flex-row lg:gap-6 items-stretch">
				{/* Safe Proposals - flex-1 on desktop */}
				<div className="w-full lg:flex-1 flex-shrink-0 min-w-0">
					<SafeProposalList />
				</div>

				{/* Transaction History Widget - flex-1 on desktop */}
				<div className="w-full lg:flex-1 flex-shrink-0 min-w-0 overflow-hidden">
					<TransactionHistoryWidget />
				</div>
			</div>

			{/* Bottom Section: Transaction Categories - Full width */}
			<div className="space-y-3">
				{categories.map((category) => {
					const functions = getFunctionsByCategory(category);
					return (
						<CategorySection
							key={category}
							category={category}
							functions={functions}
							hasPendingSafeProposal={hasPendingSafeProposal}
							isSafeProposalLoading={isInitialLoading}
						/>
					);
				})}
			</div>
		</main>
	);
}
