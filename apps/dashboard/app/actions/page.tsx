"use client";

import dynamic from "next/dynamic";
import { useActiveAccount, useActiveWalletChain } from "thirdweb/react";
import { ConnectButton } from "thirdweb/react";
import { createWallet } from "thirdweb/wallets";
import { getClient } from "@/lib/web3";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";
import { ContractLabel } from "@/components/ContractLabel";
import { useSafeProposals } from "@/lib/hooks";
import { getNetworkByChainId } from "@/lib/config/network";
import { SAFE_CONFIG } from "@/lib/safe/config";
import { useTheme } from "@/lib/providers/ThemeProvider";

const wallets = [
	createWallet("io.metamask"),
	createWallet("com.coinbase.wallet"),
	createWallet("me.rainbow"),
	createWallet("io.zerion.wallet"),
];

const ActionsSections = dynamic(() => import("./ActionsSections"), {
	ssr: false,
	loading: () => (
		<div className="rounded-xl border border-neutral-500 bg-neutral-100 p-6 text-sm text-neutral-500 dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-400">
			Loading actions...
		</div>
	),
});

export default function ActionsPage() {
	const account = useActiveAccount();
	const chain = useActiveWalletChain();
	const { selectedContract } = useSelectedContract();
	const { theme } = useTheme();
	const isV1 = selectedContract?.contractType === "v1";

	const { proposals, isInitialLoading } = useSafeProposals();
	const hasPendingSafeProposal =
		!isInitialLoading &&
		proposals.some(
			(p) => p.to?.toLowerCase() === selectedContract?.address?.toLowerCase()
		);

	const expectedNetwork = getNetworkByChainId(SAFE_CONFIG.CHAIN_ID);
	const isWrongChain = account && chain && chain.id !== SAFE_CONFIG.CHAIN_ID;

	const contractLabel = isV1 ? "ArtSenseV1 • Actions" : "ArtSenseV3 • Actions";
	const contractDescription = isV1
		? "Execute owner functions on the ArtSenseV1 contract (standalone, Ownable2Step)"
		: "Execute owner functions on the ArtSenseV3 contract";

	return (
		<main className="mx-auto max-w-6xl px-4 py-10">
			<header className="mb-6">
				<div className="flex items-center justify-between">
					<div>
						<div className="flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400">
							<span>{contractLabel} • {expectedNetwork.label}</span>
							{isV1 && (
								<span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
									V1
								</span>
							)}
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
							{contractDescription}
						</p>
					</div>
					<div className="flex items-center gap-2">
					<ConnectButton
						client={getClient()}
						wallets={wallets}
						theme={theme}
						connectButton={{
							label: account ? "Disconnect" : "Connect Wallet",
							className: account
								? "!py-2 !px-4 !text-sm !rounded-lg !border !border-neutral-500 !bg-neutral-100 hover:!bg-neutral-200 dark:!border-neutral-500 dark:!bg-neutral-850 dark:hover:!bg-neutral-700 !transition-colors"
								: "!py-2 !px-4 !text-sm !rounded-lg !bg-blue-600 hover:!bg-blue-700 !text-white !transition-colors",
						}}
						connectModal={{ showThirdwebBranding: false }}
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

			<ActionsSections
				isV1={isV1}
				hasPendingSafeProposal={hasPendingSafeProposal}
				isSafeProposalLoading={isInitialLoading}
			/>
		</main>
	);
}
