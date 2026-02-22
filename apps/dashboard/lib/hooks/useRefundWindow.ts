"use client";

import { useMemo } from "react";
import { useContractStates } from "./useContractStates";
import { secondsToHuman } from "@/lib/format";

function nowSec() {
	return Math.floor(Date.now() / 1000);
}

/**
 * Refund window durumunu hesaplayan helper hook
 * useContractStates hook'unu kullanır ve computed values döndürür
 */
export function useRefundWindow() {
	const { data: states, isLoading, error } = useContractStates();

	const refundWindow = useMemo(() => {
		if (!states) {
			return {
				isOpen: undefined,
				remaining: undefined,
				dueDate: undefined,
				dueDateFormatted: undefined,
				remainingFormatted: undefined,
				percentage: undefined,
			};
		}

		const dueSec = states.dueDate ? Number(states.dueDate) : undefined;
		const now = nowSec();
		const isOpen = dueSec !== undefined ? now < dueSec : undefined;
		const remaining = dueSec !== undefined ? Math.max(0, dueSec - now) : undefined;
		
		// Percentage: remaining time / total refund window duration
		// Eğer dueDate'den önceki bir başlangıç tarihi varsa kullanılabilir
		// Şimdilik sadece remaining time'ı gösteriyoruz
		const percentage = undefined; // İleride başlangıç tarihi eklendiğinde hesaplanabilir

		return {
			isOpen,
			remaining,
			dueDate: dueSec,
			dueDateFormatted: dueSec ? new Date(dueSec * 1000).toLocaleString() : undefined,
			remainingFormatted: remaining !== undefined ? secondsToHuman(remaining) : undefined,
			percentage,
		};
	}, [states]);

	return {
		...refundWindow,
		isLoading,
		error,
	};
}
