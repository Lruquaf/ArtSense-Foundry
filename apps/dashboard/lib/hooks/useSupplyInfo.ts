"use client";

import { useMemo } from "react";
import { useContractStates } from "./useContractStates";

/**
 * Supply bilgilerini hesaplayan helper hook
 * useContractStates hook'unu kullanır ve computed values döndürür
 */
export function useSupplyInfo() {
	const { data: states, isLoading, error } = useContractStates();

	const supplyInfo = useMemo(() => {
		if (!states) {
			return {
				totalSupply: undefined,
				maxSupply: undefined,
				publicMinted: undefined,
				reservedMinted: undefined,
				publicSupply: undefined,
				reserveSupply: undefined,
				remainingSupply: undefined,
				publicRemaining: undefined,
				reserveRemaining: undefined,
				supplyPercentage: undefined,
			};
		}

		const totalSupply = Number(states.totalSupply);
		const maxSupply = Number(states.MAX_SUPPLY);
		const publicMinted = Number(states.publicMinted);
		const reservedMinted = Number(states.reservedMinted);
		const publicSupply = Number(states.PUBLIC_SUPPLY);
		const reserveSupply = Number(states.RESERVE_SUPPLY);

		const remainingSupply = maxSupply - totalSupply;
		const publicRemaining = publicSupply - publicMinted;
		const reserveRemaining = reserveSupply - reservedMinted;
		const supplyPercentage = maxSupply > 0 ? (totalSupply / maxSupply) * 100 : 0;

		return {
			totalSupply,
			maxSupply,
			publicMinted,
			reservedMinted,
			publicSupply,
			reserveSupply,
			remainingSupply,
			publicRemaining,
			reserveRemaining,
			supplyPercentage,
		};
	}, [states]);

	return {
		...supplyInfo,
		isLoading,
		error,
	};
}
