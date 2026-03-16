import { useEffect, useState } from "react";
import { useActiveWalletChain } from "thirdweb/react";
import { readContract } from "thirdweb";
import { getArtSenseV3Contract, getErc20Contract } from "@fragmented-art/contracts";
import { getClient, getAlchemyApiKey } from "../web3";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";

type ContractStateValue = bigint | boolean | string | string[] | null;

interface ContractState {
	[key: string]: ContractStateValue;
}

/**
 * Hook to read contract state values based on readChecks array
 */
export function useContractState(readChecks?: string[]) {
	const chain = useActiveWalletChain();
	const { selectedContract } = useSelectedContract();
	const [state, setState] = useState<ContractState>({});
	const [isLoading, setIsLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (!readChecks || readChecks.length === 0 || !chain || !selectedContract?.address) {
			setState({});
			return;
		}

		const loadState = async () => {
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

				const statePromises = readChecks.map(async (check) => {
					try {
						let value: ContractStateValue = null;

						// Map readChecks to contract method calls
						switch (check) {
							case "saleEnabled":
								value = await readContract({
									contract,
									method: "function saleEnabled() view returns (bool)",
									params: [],
								});
								break;
							case "dueDate":
								value = await readContract({
									contract,
									method: "function dueDate() view returns (uint256)",
									params: [],
								});
								break;
							case "publicMinted":
								value = await readContract({
									contract,
									method: "function publicMinted() view returns (uint256)",
									params: [],
								});
								break;
							case "reservedMinted":
								value = await readContract({
									contract,
									method: "function reservedMinted() view returns (uint256)",
									params: [],
								});
								break;
							case "PUBLIC_SUPPLY":
								value = await readContract({
									contract,
									method: "function PUBLIC_SUPPLY() view returns (uint256)",
									params: [],
								});
								break;
							case "RESERVE_SUPPLY":
								value = await readContract({
									contract,
									method: "function RESERVE_SUPPLY() view returns (uint256)",
									params: [],
								});
								break;
							case "maxPerWallet":
								value = await readContract({
									contract,
									method: "function maxPerWallet() view returns (uint256)",
									params: [],
								});
								break;
							case "refundFeeBps":
								value = await readContract({
									contract,
									method: "function refundFeeBps() view returns (uint96)",
									params: [],
								});
								break;
							case "auctionProceedsPerToken":
								value = await readContract({
									contract,
									method: "function auctionProceedsPerToken() view returns (uint256)",
									params: [],
								});
								break;
							case "paused":
								value = await readContract({
									contract,
									method: "function paused() view returns (bool)",
									params: [],
								});
								break;
							case "paymentToken":
								value = await readContract({
									contract,
									method: "function paymentToken() view returns (address)",
									params: [],
								});
								break;
							case "preSaleQuantity":
								value = await readContract({
									contract,
									method: "function preSaleQuantity() view returns (uint256)",
									params: [],
								});
								break;
							case "openSaleQuantity":
								value = await readContract({
									contract,
									method: "function openSaleQuantity() view returns (uint256)",
									params: [],
								});
								break;
							case "preSalePrice":
								value = await readContract({
									contract,
									method: "function preSalePrice() view returns (uint256)",
									params: [],
								});
								break;
							case "openSalePrice":
								value = await readContract({
									contract,
									method: "function openSalePrice() view returns (uint256)",
									params: [],
								});
								break;
							case "contractPaymentTokenBalance": {
								const tokenAddress = await readContract({
									contract,
									method: "function paymentToken() view returns (address)",
									params: [],
								});
								if (
									typeof tokenAddress === "string" &&
									tokenAddress !== "0x0000000000000000000000000000000000000000"
								) {
									const tokenContract = getErc20Contract({
										client,
										alchemyApiKey: getAlchemyApiKey(),
										token: tokenAddress as `0x${string}`,
									});
									value = await readContract({
										contract: tokenContract,
										method: "function balanceOf(address owner) view returns (uint256)",
										params: [contractAddress],
									});
								} else {
									value = null;
								}
								break;
							}
							case "excludedWallets": {
								const list = await readContract({
									contract,
									method: "function getWalletLimitExcludedAddresses() view returns (address[])",
									params: [],
								});
								value = Array.isArray(list) ? list : [];
								break;
							}
							default:
								console.warn(`[useContractState] Unknown readCheck: ${check}`);
								value = null;
						}

						return { key: check, value };
					} catch (err) {
						console.error(`[useContractState] Error reading ${check}:`, err);
						return { key: check, value: null };
					}
				});

				const results = await Promise.all(statePromises);
				const newState: ContractState = {};
				results.forEach(({ key, value }) => {
					newState[key] = value;
				});

				setState(newState);
			} catch (err) {
				const errorMessage =
					err instanceof Error ? err.message : "Failed to read contract state";
				setError(errorMessage);
				console.error("[useContractState] Error:", err);
			} finally {
				setIsLoading(false);
			}
		};

		loadState();
	}, [readChecks, chain?.id, selectedContract?.address]);

	return { state, isLoading, error };
}
