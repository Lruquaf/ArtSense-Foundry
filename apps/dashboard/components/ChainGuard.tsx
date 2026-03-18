"use client";

import { useActiveWalletChain } from "thirdweb/react";
import { getNetworkByChainId } from "@/lib/config/network";
import { SAFE_CONFIG } from "@/lib/safe/config";

export function ChainGuard({ children }: { children: React.ReactNode }) {
	const chain = useActiveWalletChain();

	if (!chain) return <>{children}</>;

	const expectedNetwork = getNetworkByChainId(SAFE_CONFIG.CHAIN_ID);
	if (chain.id !== SAFE_CONFIG.CHAIN_ID) {
		return (
			<div className="rounded-2xl border border-red-500 bg-red-50 p-6 text-red-700">
				<h2 className="text-lg font-semibold">Wrong Network</h2>
				<p className="mt-2 text-sm">
					Please switch to <b>{expectedNetwork.label}</b> to view admin dashboard
					data.
				</p>
			</div>
		);
	}

	return <>{children}</>;
}
