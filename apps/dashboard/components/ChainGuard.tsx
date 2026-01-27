"use client";

import { useActiveWalletChain } from "thirdweb/react";

export function ChainGuard({ children }: { children: React.ReactNode }) {
	const chain = useActiveWalletChain();

	if (!chain) return <>{children}</>;

	if (chain.id !== 11155111) {
		return (
			<div className="rounded-2xl border border-red-500 bg-red-50 p-6 text-red-700">
				<h2 className="text-lg font-semibold">Wrong Network</h2>
				<p className="mt-2 text-sm">
					Please switch to <b>Sepolia</b> to view admin dashboard
					data.
				</p>
			</div>
		);
	}

	return <>{children}</>;
}
