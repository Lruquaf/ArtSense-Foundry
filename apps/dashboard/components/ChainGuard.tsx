"use client";

import { useActiveWalletChain } from "thirdweb/react";
import { getNetworkByChainId } from "@/lib/config/network";
import { SAFE_CONFIG } from "@/lib/safe/config";
import { useAuth } from "@/lib/hooks/useAuth";

/**
 * ChainGuard – Yanlış ağ uyarısı.
 *
 * Yalnızca kimliği doğrulanmış (authenticated) kullanıcılara gösterilir.
 * Kullanıcı henüz giriş yapmamışsa uyarı atlanır (middleware zaten /login'e yönlendirir).
 */
export function ChainGuard({ children }: { children: React.ReactNode }) {
	const { isAuthenticated, isLoading: isAuthLoading } = useAuth();
	const chain = useActiveWalletChain();

	// Auth yükleniyorsa veya authenticated değilse → çocukları doğrudan render et
	// (middleware zaten login koruması yapıyor; burada ekstra engel oluşturma)
	if (isAuthLoading || !isAuthenticated) {
		return <>{children}</>;
	}

	// Wallet bağlı değilse → çocukları render et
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
