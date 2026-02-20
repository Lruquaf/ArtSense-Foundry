import { useEffect, useState } from "react";
import { useActiveAccount, useActiveWalletChain } from "thirdweb/react";
import { readContract } from "thirdweb";
import { getArtSenseV3Contract, getErc20Contract } from "@fragmented-art/contracts";
import { getClient, getAlchemyApiKey, getContractAddress } from "../web3";

interface PaymentTokenInfo {
	address: string;
	symbol: string;
	decimals: number;
	contractBalance: bigint | null;
	userBalance: bigint | null;
}

const TOKEN_DECIMALS = 6; // ArtSenseV3 uses 6 decimals

export function usePaymentToken() {
	const account = useActiveAccount();
	const chain = useActiveWalletChain();
	const [info, setInfo] = useState<PaymentTokenInfo | null>(null);
	const [isLoading, setIsLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (!chain) {
			setInfo(null);
			return;
		}

		const loadTokenInfo = async () => {
			setIsLoading(true);
			setError(null);

			try {
				const client = getClient();
				const alchemyKey = getAlchemyApiKey();
				const contractAddress = getContractAddress();

				if (!contractAddress) {
					setError("Contract address not configured");
					setIsLoading(false);
					return;
				}

				const contract = getArtSenseV3Contract({
					client,
					alchemyApiKey: alchemyKey,
					address: contractAddress,
				});

				// Read payment token address
				const tokenAddress = await readContract({
					contract,
					method: "function paymentToken() view returns (address)",
					params: [],
				});

				const tokenContract = getErc20Contract({
					client,
					alchemyApiKey: alchemyKey,
					token: tokenAddress as `0x${string}`,
				});

				// Read token info
				const [symbol, decimals, contractBalance] = await Promise.all([
					readContract({
						contract: tokenContract,
						method: "function symbol() view returns (string)",
						params: [],
					}),
					readContract({
						contract: tokenContract,
						method: "function decimals() view returns (uint8)",
						params: [],
					}),
					readContract({
						contract: tokenContract,
						method: "function balanceOf(address) view returns (uint256)",
						params: [contractAddress],
					}),
				]);

				// Read user balance if account is connected
				let userBalance: bigint | null = null;
				if (account?.address) {
					userBalance = await readContract({
						contract: tokenContract,
						method: "function balanceOf(address) view returns (uint256)",
						params: [account.address],
					});
				}

				setInfo({
					address: tokenAddress as string,
					symbol: symbol as string,
					decimals: Number(decimals),
					contractBalance: contractBalance as bigint,
					userBalance: userBalance as bigint | null,
				});
			} catch (err) {
				const errorMessage =
					err instanceof Error ? err.message : "Failed to load payment token info";
				setError(errorMessage);
				console.error("[usePaymentToken] Error:", err);
			} finally {
				setIsLoading(false);
			}
		};

		loadTokenInfo();
	}, [chain?.id, account?.address]);

	return { info, isLoading, error };
}
