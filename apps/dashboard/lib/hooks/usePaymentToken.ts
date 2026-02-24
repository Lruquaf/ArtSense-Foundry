import { useEffect, useState } from "react";
import { useActiveAccount, useActiveWalletChain } from "thirdweb/react";
import { readContract } from "thirdweb";
import { getArtSenseV3Contract, getErc20Contract } from "@fragmented-art/contracts";
import { getClient, getAlchemyApiKey } from "../web3";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";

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
	const { selectedContract } = useSelectedContract();
	const [info, setInfo] = useState<PaymentTokenInfo | null>(null);
	const [isLoading, setIsLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (!chain || !selectedContract?.address) {
			setInfo(null);
			return;
		}

		const loadTokenInfo = async () => {
			setIsLoading(true);
			setError(null);

			try {
				const client = getClient();
				const alchemyKey = getAlchemyApiKey();
				const contractAddress = selectedContract.address;

				if (!contractAddress) {
					setError("Lütfen navbar'dan kontrat seçin");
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
						method: "symbol",
						params: [],
					}),
					readContract({
						contract: tokenContract,
						method: "decimals",
						params: [],
					}),
					readContract({
						contract: tokenContract,
						method: "balanceOf",
						params: [contractAddress],
					}),
				]);

				// Read user balance if account is connected
				let userBalance: bigint | null = null;
				if (account?.address) {
					const balanceResult = await readContract({
						contract: tokenContract,
						method: "balanceOf",
						params: [account.address],
					});
					userBalance = typeof balanceResult === "bigint" ? balanceResult : BigInt(String(balanceResult));
				}

				setInfo({
					address: tokenAddress as string,
					symbol: String(symbol),
					decimals: Number(decimals),
					contractBalance: typeof contractBalance === "bigint" ? contractBalance : BigInt(String(contractBalance)),
					userBalance,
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
	}, [chain?.id, account?.address, selectedContract?.address]);

	return { info, isLoading, error };
}
