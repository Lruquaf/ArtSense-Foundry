"use client";

import { useState } from "react";
import Link from "next/link";
import { useActiveAccount, useActiveWallet, useActiveWalletChain, ConnectButton } from "thirdweb/react";
import { createWallet } from "thirdweb/wallets";
import { useSafeProposals, useSafeWallet } from "@/lib/hooks";
import { useSafeSignerGuard } from "@/lib/hooks/useFunctionAccessGuard";
import { FactoryInitForm, type FactoryInitFormValues } from "@/components/factory/FactoryInitForm";
import { FactoryEventsList } from "@/components/factory/FactoryEventsList";
import { FactoryProposalModal } from "@/components/factory/FactoryProposalModal";
import { proposeFactoryCreateArtSense, buildInitParams } from "@/lib/factory/safe";
import { createAuditLog, createDeployIntent } from "@/lib/api";
import { getFactoryAddress, getFactoryAbi } from "@/lib/contracts";
import { encodeFunctionData } from "viem";
import { generateDescription } from "@/lib/tx-builder/description";
import { getSafeAppUrl, SAFE_CONFIG } from "@/lib/safe/config";
import { getClient } from "@/lib/web3";
import { getNetworkByChainId } from "@/lib/config/network";
import { useTheme } from "@/lib/providers/ThemeProvider";

function shortenHash(hash: string): string {
	if (!hash || hash.length < 12) return hash;
	return `${hash.slice(0, 10)}...${hash.slice(-8)}`;
}

const wallets = [
	createWallet("io.metamask"),
	createWallet("com.coinbase.wallet"),
	createWallet("me.rainbow"),
	createWallet("io.zerion.wallet"),
] as const;

export default function FactoryPage() {
	const account = useActiveAccount();
	const wallet = useActiveWallet();
	const chain = useActiveWalletChain();
	const { theme } = useTheme();
	const { safeAddress: detectedSafeAddress } = useSafeWallet();
	const { proposals } = useSafeProposals();
	const hasPendingSafeProposal = proposals.length > 0;
	const envSafeAddress = process.env.NEXT_PUBLIC_SAFE_ADDRESS;
	const safeAddress = detectedSafeAddress ?? envSafeAddress ?? null;

	// Modal & proposal state
	const [pendingFormValues, setPendingFormValues] = useState<FactoryInitFormValues | null>(null);
	const [pendingCalldata, setPendingCalldata] = useState<string | null>(null);
	const [showProposalModal, setShowProposalModal] = useState(false);
	const [isProposing, setIsProposing] = useState(false);
	const [lastSuccessTxHash, setLastSuccessTxHash] = useState<string | null>(null);

	const isCorrectChain = !chain || chain.id === SAFE_CONFIG.CHAIN_ID;
	const expectedNetwork = getNetworkByChainId(SAFE_CONFIG.CHAIN_ID);
	const signerGuard = useSafeSignerGuard();
	// Yalnızca Safe TX Service owner doğrulaması true döndüğünde izin ver (undefined = yükleniyor)
	const isSignerConnected = !!account && signerGuard === true;
	const canCreate =
		isSignerConnected &&
		!!safeAddress &&
		isCorrectChain &&
		!hasPendingSafeProposal &&
		!isProposing &&
		!showProposalModal;

	// Step 1: form validates → open modal (no async work here)
	const handleFormSubmit = (values: FactoryInitFormValues) => {
		if (!canCreate) return;
		setLastSuccessTxHash(null);
		setPendingFormValues(values);
		// Pre-compute calldata for display in the modal
		try {
			const calldata = encodeFunctionData({
				abi: getFactoryAbi(),
				functionName: "createArtSense",
				args: [buildInitParams(values)],
			});
			setPendingCalldata(calldata);
		} catch {
			setPendingCalldata(null);
		}
		setShowProposalModal(true);
	};

	// Step 2: modal confirms → actual Safe proposal
	const handleModalConfirm = async (note?: string) => {
		if (!pendingFormValues || !account?.address || !safeAddress) return;

		setIsProposing(true);
		try {
			const safeTxHash = await proposeFactoryCreateArtSense(
				pendingFormValues,
				account.address,
				wallet ?? undefined,
				chain?.id,
			);

			// Constructor args'ı verify-worker için kaydet (fire-and-forget)
		createDeployIntent({
				chainId: SAFE_CONFIG.CHAIN_ID,
				artSenseTemplate: "ArtSenseV3",
				safeTxHash,
				constructorArgsRaw: pendingFormValues as unknown as Record<string, unknown>,
			}).catch((e) => {
				console.warn("[Factory] Failed to save deploy intent", e);
			});

		const description = generateDescription("createArtSense", {
				name: pendingFormValues.name,
				symbol: pendingFormValues.symbol,
			} as Record<string, unknown>);

			await createAuditLog({
				contractAddress: getFactoryAddress(),
				contractName: "ArtSenseFactory",
				contractSymbol: null,
				functionName: "createArtSense",
				params: pendingFormValues as unknown as Record<string, unknown>,
				description,
				note,
				mode: "safe",
				safeActionType: "propose",
				safeTxHash,
				fromAddress: account.address,
				status: "pending",
			}).catch((e) => {
				console.warn("[Factory] Failed to create factory Safe audit log", e);
			});

			if (typeof window !== "undefined") {
				// Recent Transactions (audit log) yenilensin
				window.dispatchEvent(new CustomEvent("audit_log_updated"));
				// Pending Safe proposals list (Actions tab) updates immediately
				window.dispatchEvent(new CustomEvent("safe_proposal_created"));
			}

			// Success: close modal, show feedback banner
			setLastSuccessTxHash(safeTxHash);
			setShowProposalModal(false);
			setPendingFormValues(null);
		} catch (error) {
			// Re-throw so the modal can catch and display the error
			throw error;
		} finally {
			setIsProposing(false);
		}
	};

	const handleModalClose = () => {
		if (isProposing) return;
		setShowProposalModal(false);
	};

	let factoryAddress = "";
	try {
		factoryAddress = getFactoryAddress();
	} catch {
		// not configured
	}

	return (
		<main className="mx-auto max-w-6xl px-4 py-10">
			<header className="mb-6 space-y-2">
				<div className="flex items-center justify-between gap-4">
					<div className="space-y-1">
						<div className="text-sm text-neutral-500 dark:text-neutral-400">
							ArtSenseFactory • Safe deployments • {expectedNetwork.label}
						</div>
						<h1 className="text-3xl font-semibold">Factory</h1>
						<p className="max-w-2xl text-sm text-neutral-600 dark:text-neutral-300">
							Deploy new <strong>ArtSenseV3</strong> instances via{" "}
							<strong>Safe proposals</strong> and track{" "}
							<code className="mx-1 rounded bg-neutral-100 px-1 py-0.5 text-xs dark:bg-neutral-900">
								ArtSenseCreated
							</code>{" "}
							events. Safe proposal management and full audit log live in the{" "}
							<strong>Actions</strong> tab.
						</p>
					</div>
					<div className="flex items-center gap-2">
					<ConnectButton
						client={getClient()}
						wallets={wallets as any}
						theme={theme}
						connectButton={{
							label: account ? "Disconnect" : "Connect Wallet",
							className: account
								? "!py-2 !px-4 !text-sm !rounded-lg !border !border-neutral-500 !bg-neutral-100 hover:!bg-neutral-200 dark:!border-neutral-500 dark:!bg-neutral-850 dark:hover:!bg-neutral-700 !transition-colors"
								: "!py-2 !px-4 !text-sm !rounded-lg !bg-blue-600 hover:!bg-blue-700 !text-white !transition-colors",
						}}
						connectModal={{
							showThirdwebBranding: false,
						}}
					/>
					</div>
				</div>
			</header>

			<section className="mb-6 space-y-3">
				{!account && (
					<div className="rounded-xl border border-amber-500 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-600 dark:bg-amber-950/40 dark:text-amber-200">
						Please connect your wallet to create Safe proposals.
					</div>
				)}
				{account && chain && !isCorrectChain && (
					<div className="rounded-xl border border-red-500 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-600 dark:bg-red-950/40 dark:text-red-200">
						Please switch your wallet to <strong>{expectedNetwork.label}</strong> to use the Factory.
					</div>
				)}
				{account && signerGuard === undefined && isCorrectChain && (
					<div className="rounded-xl border border-neutral-500 bg-neutral-100 px-4 py-3 text-sm text-neutral-600 dark:border-neutral-500 dark:bg-neutral-900/50 dark:text-neutral-300">
						Verifying Safe signer status…
					</div>
				)}
				{account && signerGuard === false && (
					<div className="rounded-xl border border-amber-500 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-600 dark:bg-amber-950/40 dark:text-amber-200">
						Connected wallet is not a Safe signer. Connect one of the configured signer wallets.
					</div>
				)}

				{/* Success feedback banner */}
				{lastSuccessTxHash && (
					<div className="rounded-xl border border-green-400 bg-green-50 px-4 py-3 dark:border-green-700 dark:bg-green-950/40">
						<div className="flex items-start justify-between gap-3">
							<div className="flex items-start gap-3">
								<span className="text-green-600 dark:text-green-400 mt-0.5">✓</span>
								<div className="space-y-1">
									<p className="text-sm font-semibold text-green-800 dark:text-green-200">
										Safe proposal created successfully!
									</p>
									<p className="text-xs text-green-700 dark:text-green-300">
										Waiting for the required signatures before execution.
									</p>
									<div className="flex items-center gap-2 text-xs">
										<span className="text-green-600 dark:text-green-400 font-medium">Safe TX:</span>
										<code className="font-mono text-green-700 dark:text-green-300">
											{shortenHash(lastSuccessTxHash)}
										</code>
										<a
											href={getSafeAppUrl(safeAddress ?? "", "home")}
											target="_blank"
											rel="noreferrer"
											className="text-green-600 dark:text-green-400 underline underline-offset-2 hover:text-green-800 dark:hover:text-green-200"
										>
											View in Safe App →
										</a>
									</div>
								</div>
							</div>
							<button
								onClick={() => setLastSuccessTxHash(null)}
								className="text-green-500 hover:text-green-700 dark:text-green-500 dark:hover:text-green-300 transition-colors flex-shrink-0"
								aria-label="Dismiss"
							>
								<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
									<path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
								</svg>
							</button>
						</div>
					</div>
				)}

			</section>

			<section className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] items-start">
				<div className="space-y-4">
					<h2 className="text-lg font-semibold">New ArtSenseV3 deployment</h2>
					<div className="flex flex-wrap items-center gap-2 text-xs">
						{safeAddress ? (
							<span className="inline-flex items-center gap-1 rounded-full border border-neutral-500 bg-neutral-100 px-3 py-1 text-neutral-700 dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-200">
								<span className="font-medium">Safe:</span>
								<span className="font-mono">
									{safeAddress.slice(0, 8)}…{safeAddress.slice(-6)}
								</span>
							</span>
						) : (
							<span className="inline-flex items-center gap-1 rounded-full border border-amber-500 bg-amber-50 px-3 py-1 text-amber-800 dark:border-amber-600 dark:bg-amber-950/30 dark:text-amber-200">
								<span className="font-medium">Warning:</span>
								<span>Env var NEXT_PUBLIC_SAFE_ADDRESS is not set. Pending proposal checks will be disabled.</span>
							</span>
						)}
					</div>
					{/* Info text removed per request to simplify UI */}
					<div className="rounded-2xl border border-dashed border-neutral-500 bg-neutral-100 p-6 text-sm text-neutral-500 dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-400">
						<div className="mb-3 font-medium text-neutral-700 dark:text-neutral-200">
							InitParams
						</div>
						<FactoryInitForm
							disabled={!canCreate}
							isSubmitting={isProposing}
							defaultValues={{
								multisigAdmin: safeAddress ?? "",
							}}
							onSubmit={handleFormSubmit}
						/>
						{hasPendingSafeProposal && (
							<p className="mt-3 text-xs text-amber-700 dark:text-amber-300">
								There is a pending Safe proposal. Finish or cancel it in{" "}
								<Link
									href="/actions"
									className="font-medium text-amber-900 underline underline-offset-4 dark:text-amber-200"
								>
									Actions
								</Link>{" "}
								before creating a new <code>createArtSense</code> proposal.
							</p>
						)}
					</div>
				</div>

				<aside className="space-y-4">
					<h2 className="text-lg font-semibold">Factory events</h2>
					<p className="text-sm text-neutral-600 dark:text-neutral-300">
						Shows only <code>ArtSenseCreated</code> events emitted by the factory.
					</p>
					<FactoryEventsList />
				</aside>
			</section>

			{/* Proposal review modal */}
			{pendingFormValues && (
				<FactoryProposalModal
					isOpen={showProposalModal}
					onClose={handleModalClose}
					values={pendingFormValues}
					factoryAddress={factoryAddress}
					encodedCalldata={pendingCalldata}
					onConfirm={handleModalConfirm}
					isLoading={isProposing}
				/>
			)}
		</main>
	);
}
