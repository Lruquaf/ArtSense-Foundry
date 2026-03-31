/**
 * useSafeWallet Hook
 * 
 * Hook for detecting and managing Safe wallet connection
 */

import { useEffect, useState } from "react";
import { useActiveAccount, useActiveWalletChain } from "thirdweb/react";
import { getSafeAddressForAddress, isSafeWallet } from "../safe/detection";
import { getSafeAddress, isSafeConfigured } from "../safe/config";

interface SafeWalletState {
	safeAddress: string | null;
	isSafeConnected: boolean;
	isSafeConfigured: boolean;
	isLoading: boolean;
	error: string | null;
}

/**
 * Hook to detect Safe wallet connection
 * 
 * Returns:
 * - safeAddress: The Safe wallet address (if connected or configured)
 * - isSafeConnected: Whether the connected wallet is a Safe wallet
 * - isSafeConfigured: Whether Safe is configured in the app
 * - isLoading: Loading state
 * - error: Error message if any
 */
export function useSafeWallet(): SafeWalletState {
	const account = useActiveAccount();
	const chain = useActiveWalletChain();
	const [state, setState] = useState<SafeWalletState>({
		safeAddress: null,
		isSafeConnected: false,
		isSafeConfigured: false,
		isLoading: true,
		error: null,
	});

	useEffect(() => {
		const checkSafeWallet = async () => {
			setState((prev) => ({ ...prev, isLoading: true, error: null }));

			try {
				// Check if Safe is configured
				const configured = isSafeConfigured();
				const configuredSafeAddress = getSafeAddress();

				if (!account?.address) {
					setState({
						safeAddress: configuredSafeAddress || null,
						isSafeConnected: false,
						isSafeConfigured: configured,
						isLoading: false,
						error: null,
					});
					return;
				}

				// Check if connected address is a Safe wallet
				const isConnectedSafe = await isSafeWallet(account.address);

				// Get Safe address for connected address (if signer)
				const safeAddressForAccount = await getSafeAddressForAddress(
					account.address,
					chain?.id
				);

				// Determine Safe address
				const safeAddress =
					safeAddressForAccount || configuredSafeAddress || null;

				setState({
					safeAddress,
					isSafeConnected: isConnectedSafe || !!safeAddressForAccount,
					isSafeConfigured: configured,
					isLoading: false,
					error: null,
				});
			} catch (error) {
				const errorMessage =
					error instanceof Error
						? error.message
						: "Failed to detect Safe wallet";
				console.error("[useSafeWallet] Error:", error);
				setState((prev) => ({
					...prev,
					isLoading: false,
					error: errorMessage,
				}));
			}
		};

		checkSafeWallet();
	}, [account?.address, chain?.id]);

	return state;
}
