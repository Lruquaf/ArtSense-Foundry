import { useEffect, useState } from "react";
import { useActiveAccount, useActiveWalletChain } from "thirdweb/react";
import { readContract } from "thirdweb";
import { getArtSenseV3Contract, getErc20Contract } from "@fragmented-art/contracts";
import { getClient, getAlchemyApiKey } from "../web3";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";
import { isRateLimitError, toError, withRetry } from "@/lib/rpc/retry";

interface PaymentTokenInfo {
	address: string;
	symbol: string;
	decimals: number;
	contractBalance: bigint | null;
	userBalance: bigint | null;
}

const TOKEN_DECIMALS = 6; // ArtSenseV3 uses 6 decimals

export function usePaymentToken(options?: { payerAddress?: string }) {
	const account = useActiveAccount();
	const chain = useActiveWalletChain();
	const { selectedContract } = useSelectedContract();
	const payerAddress = options?.payerAddress;
	const [info, setInfo] = useState<PaymentTokenInfo | null>(null);
	const [isLoading, setIsLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (!chain || !selectedContract?.address) {
			setInfo(null);
			return;
		}

		let cancelled = false;

		const loadTokenInfo = async () => {
			setIsLoading(true);
			setError(null);

			try {
				const client = getClient();
				const alchemyKey = getAlchemyApiKey();
				const contractAddress = selectedContract.address;

				if (!contractAddress) {
					setError("Please select a contract from the navbar");
					setIsLoading(false);
					return;
				}

				const attempt = async () => {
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

					// Read token info sequentially to reduce concurrent RPC bursts
					const symbol = await readContract({
						contract: tokenContract,
						method: "symbol",
						params: [],
					});
					const decimals = await readContract({
						contract: tokenContract,
						method: "decimals",
						params: [],
					});
					const contractBalance = await readContract({
						contract: tokenContract,
						method: "balanceOf",
						params: [contractAddress],
					});

					// Read payer balance: Safe address for deposit, connected wallet otherwise
					let userBalance: bigint | null = null;
					const addressToCheck = payerAddress ?? account?.address;
					if (addressToCheck) {
						const balanceResult = await readContract({
							contract: tokenContract,
							method: "balanceOf",
							params: [addressToCheck],
						});
						userBalance =
							typeof balanceResult === "bigint"
								? balanceResult
								: BigInt(String(balanceResult));
					}

					return { tokenAddress, symbol, decimals, contractBalance, userBalance };
				};

				const { tokenAddress, symbol, decimals, contractBalance, userBalance } = await withRetry(
					attempt,
					{ retries: 2, retryOn: isRateLimitError }
				);

				if (cancelled) return;
				setInfo({
					address: tokenAddress as string,
					symbol: String(symbol),
					decimals: Number(decimals),
					contractBalance:
						typeof contractBalance === "bigint"
							? contractBalance
							: BigInt(String(contractBalance)),
					userBalance,
				});
			} catch (err) {
				const errorMessage =
					err instanceof Error ? err.message : toError(err).message || "Failed to load payment token info";
				setError(errorMessage);
			} finally {
				if (!cancelled) setIsLoading(false);
			}
		};

		loadTokenInfo();
		return () => {
			cancelled = true;
		};
	}, [chain?.id, account?.address, selectedContract?.address, payerAddress]);

	return { info, isLoading, error };
}
