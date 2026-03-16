"use client";

import { useContractState } from "@/lib/hooks";
import { formatNumber, formatUnits } from "@/lib/format";
import type { FunctionDefinition } from "@/lib/tx-builder/types";

interface ContractStateDisplayProps {
	functionDef: FunctionDefinition;
}

export function ContractStateDisplay({ functionDef }: ContractStateDisplayProps) {
	const { state, isLoading, error } = useContractState(functionDef.readChecks);

	if (!functionDef.readChecks || functionDef.readChecks.length === 0) {
		return null;
	}

	if (isLoading) {
		return (
			<div className="mt-2 rounded-lg border border-neutral-200 bg-neutral-50 p-2 text-xs dark:bg-neutral-900 dark:border-neutral-800">
				<div className="flex items-center gap-1.5">
					<span className="animate-spin">⏳</span>
					<span className="text-neutral-600 dark:text-neutral-400">
						Loading contract state...
					</span>
				</div>
			</div>
		);
	}

	if (error) {
		return (
			<div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs dark:bg-amber-950/40 dark:border-amber-800">
				<span className="text-amber-800 dark:text-amber-200">
					⚠️ Failed to load contract state: {error}
				</span>
			</div>
		);
	}

	/** Human-readable label for state keys */
	const stateLabel: Record<string, string> = {
		contractPaymentTokenBalance: "Payment token balance (contract)",
		excludedWallets: "Limit dışı adresler",
		preSaleQuantity: "preSaleQuantity",
		openSaleQuantity: "openSaleQuantity",
		preSalePrice: "preSalePrice",
		openSalePrice: "openSalePrice",
		paused: "Durum",
	};

	const formatValue = (key: string, value: any): string => {
		if (value === null || value === undefined) {
			return "N/A";
		}

		if (typeof value === "boolean") {
			if (key === "paused") {
				return value ? "⏸ Duraklatıldı (Paused)" : "▶ Aktif (Unpaused)";
			}
			return value ? "✓ Enabled" : "✗ Disabled";
		}

		if (key === "excludedWallets" && Array.isArray(value)) {
			const n = value.length;
			if (n === 0) return "0 adres";
			return `${n} adres`;
		}

		if (typeof value === "bigint") {
			// Full date/time for dueDate
			if (key.includes("Date") || key === "dueDate") {
				const date = new Date(Number(value) * 1000);
				return date.toLocaleString("tr-TR", {
					dateStyle: "medium",
					timeStyle: "medium",
				});
			}

			if (key === "refundFeeBps") {
				return `${Number(value) / 100}%`;
			}

			// Token amount fields: human-readable (6 decimals)
			if (key === "preSalePrice" || key === "openSalePrice" || key === "contractPaymentTokenBalance") {
				return formatUnits(value, 6);
			}

			return formatNumber(value.toString());
		}

		if (typeof value === "string" && value.startsWith("0x")) {
			return `${value.slice(0, 6)}...${value.slice(-4)}`;
		}

		return String(value);
	};

	return (
		<div className="mt-2 rounded-lg border border-blue-200 bg-blue-50 p-2 text-xs dark:bg-blue-950/40 dark:border-blue-800">
			<div className="font-medium text-blue-900 dark:text-blue-100 mb-1.5">
				📊 Current Contract State:
			</div>
			<div className="space-y-1">
				{functionDef.readChecks.map((check) => {
					const value = state[check];
					const label = stateLabel[check] ?? check;
					return (
						<div
							key={check}
							className="flex items-start justify-between gap-2 text-blue-800 dark:text-blue-200"
						>
							<span className="font-mono text-[10px]">{label}:</span>
							<span className="text-right font-medium">
								{formatValue(check, value)}
							</span>
						</div>
					);
				})}
			</div>
		</div>
	);
}
