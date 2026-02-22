"use client";

import { useMemo } from "react";
import { useContractStates } from "./useContractStates";
import { formatToken } from "@/lib/format";

/**
 * Token bilgilerini formatlayan helper hook
 * useContractStates hook'unu kullanır ve formatted values döndürür
 */
export function useTokenInfo() {
	const { data: states, isLoading, error } = useContractStates();

	const tokenInfo = useMemo(() => {
		if (!states) {
			return {
				symbol: undefined,
				decimals: undefined,
				treasuryBalance: undefined,
				treasuryBalanceFormatted: undefined,
				preSalePriceFormatted: undefined,
				openSalePriceFormatted: undefined,
				auctionProceedsFormatted: undefined,
				paymentTokenAddress: undefined,
			};
		}

		const decimals = states.tokenDecimals ?? 18;
		const symbol = states.tokenSymbol;

		return {
			symbol,
			decimals,
			treasuryBalance: states.treasuryBalance,
			treasuryBalanceFormatted: states.treasuryBalance
				? formatToken(states.treasuryBalance, decimals, symbol, 6)
				: undefined,
			preSalePriceFormatted: formatToken(states.preSalePrice, decimals, symbol, 6),
			openSalePriceFormatted: formatToken(states.openSalePrice, decimals, symbol, 6),
			auctionProceedsFormatted: formatToken(
				states.auctionProceedsPerToken,
				decimals,
				symbol,
				6
			),
			paymentTokenAddress: states.paymentToken,
		};
	}, [states]);

	return {
		...tokenInfo,
		isLoading,
		error,
	};
}
