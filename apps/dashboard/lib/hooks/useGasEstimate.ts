import { useState, useEffect, useCallback, useMemo } from "react";
import { useActiveAccount, useActiveWalletChain } from "thirdweb/react";
import { estimateGasForTransaction } from "../tx-builder/gas";
import type { FunctionDefinition } from "../tx-builder/types";
import { useSelectedContract } from "@/lib/context/SelectedContractContext";

/**
 * Hook to estimate gas for a transaction
 * Automatically re-estimates when params change
 */
export function useGasEstimate(
	functionDef: FunctionDefinition,
	paramValues: Record<string, any>,
	enabled: boolean = true
) {
	const account = useActiveAccount();
	const chain = useActiveWalletChain();
	const { selectedContract } = useSelectedContract();
	const [gasEstimate, setGasEstimate] = useState<bigint | null>(null);
	const [isEstimating, setIsEstimating] = useState(false);
	const [error, setError] = useState<string | null>(null);

	// Memoize paramValues string to detect actual changes
	const paramValuesKey = useMemo(() => {
		return JSON.stringify(paramValues);
	}, [paramValues]);

	// Auto-estimate when params change (with debounce)
	useEffect(() => {
		// Don't estimate if disabled
		if (!enabled) {
			setGasEstimate(null);
			setIsEstimating(false);
			return;
		}

		// Don't estimate if chain or contract is not available
		if (!chain || !selectedContract?.address) {
			setGasEstimate(null);
			setIsEstimating(false);
			return;
		}

		// Check if all required params are filled
		if (functionDef.params.length > 0) {
			const allFilled = functionDef.params.every((p) => {
				const value = paramValues[p.name];
				if (p.type === "bool") {
					return value === true || value === false || value === "true" || value === "false";
				}
				return value !== undefined && value !== "";
			});

			if (!allFilled) {
				setGasEstimate(null);
				setIsEstimating(false);
				return;
			}
		}

		// Set estimating state
		setIsEstimating(true);
		setError(null);

		// Debounce gas estimation to avoid too many calls
		const timeoutId = setTimeout(async () => {
			try {
				const estimate = await estimateGasForTransaction(
					functionDef,
					paramValues,
					account?.address as `0x${string}` | undefined,
					chain || undefined,
					selectedContract?.address
				);

				setGasEstimate(estimate);
				setError(null);
			} catch (err) {
				const errorMessage = err instanceof Error ? err.message : "Gas estimation failed";
				setError(errorMessage);
				console.warn("[useGasEstimate] Error:", {
					functionName: functionDef.name,
					error: errorMessage,
				});
				setGasEstimate(null);
			} finally {
				setIsEstimating(false);
			}
		}, functionDef.params.length === 0 ? 0 : 500); // No debounce for functions without params

		return () => clearTimeout(timeoutId);
	}, [
		functionDef,
		paramValuesKey,
		account?.address,
		chain?.id,
		enabled,
		selectedContract?.address,
	]);

	// Refetch function for manual calls
	const refetch = useCallback(async () => {
		if (!enabled || !chain || !selectedContract?.address) {
			return;
		}

		setIsEstimating(true);
		setError(null);

		try {
			const estimate = await estimateGasForTransaction(
				functionDef,
				paramValues,
				account?.address as `0x${string}` | undefined,
				chain || undefined,
				selectedContract?.address
			);

			setGasEstimate(estimate);
			setError(null);
		} catch (err) {
			const errorMessage = err instanceof Error ? err.message : "Gas estimation failed";
			setError(errorMessage);
			console.warn("[useGasEstimate] Error:", {
				functionName: functionDef.name,
				error: errorMessage,
			});
			setGasEstimate(null);
		} finally {
			setIsEstimating(false);
		}
	}, [functionDef, paramValuesKey, account?.address, chain?.id, enabled, selectedContract?.address]);

	return {
		gasEstimate,
		isEstimating,
		error,
		refetch,
	};
}
