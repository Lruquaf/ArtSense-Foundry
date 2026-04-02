"use client";

import { useV1ContractStatus } from "@/lib/hooks/useV1ContractStatus";

interface V1ContractStateDisplayProps {
	statusKeys: string[];
}

function formatV1Value(key: string, value: unknown): string {
	if (value === null || value === undefined) return "—";

	if (typeof value === "boolean") {
		if (key === "auctionFullySettled") return value ? "✓ Settled" : "⏳ Not settled";
		return value ? "✓ Yes" : "✗ No";
	}

	if (key === "owner" || key === "pendingOwner") {
		if (typeof value === "string" && value.length >= 10) {
			return `${value.slice(0, 8)}…${value.slice(-6)}`;
		}
		if (value === null) return "None";
		return String(value);
	}

	if (
		key === "baseContractURI" ||
		key === "baseTokenURIUnsettled" ||
		key === "baseTokenURISettled"
	) {
		const s = String(value);
		return s.length > 40 ? `${s.slice(0, 38)}…` : s || "—";
	}

	return String(value);
}

const STATUS_LABELS: Record<string, string> = {
	publicMinted: "Public minted",
	publicSupply: "Public supply",
	publicRemaining: "Public remaining",
	reservedMinted: "Reserve minted",
	reserveSupply: "Reserve supply",
	reserveRemaining: "Reserve remaining",
	totalMinted: "Total minted",
	maxSupply: "Max supply",
	refundedCount: "Refunded (in contract)",
	auctionFullySettled: "Settlement status",
	maxPerWallet: "Max per wallet",
	owner: "Owner",
	pendingOwner: "Pending owner",
	baseContractURI: "Contract URI",
	baseTokenURIUnsettled: "URI (unsettled)",
	baseTokenURISettled: "URI (settled)",
};

export function V1ContractStateDisplay({ statusKeys }: V1ContractStateDisplayProps) {
	const { status, isLoading, error } = useV1ContractStatus();

	if (!statusKeys || statusKeys.length === 0) return null;

	if (isLoading) {
		return (
			<div className="mt-2 rounded-lg border border-neutral-500 bg-neutral-100 p-2 text-xs dark:bg-neutral-900 dark:border-neutral-500">
				<div className="flex items-center gap-1.5 text-neutral-500 dark:text-neutral-400">
					<span className="animate-spin inline-block">⏳</span>
					<span>Loading contract state…</span>
				</div>
			</div>
		);
	}

	if (error) {
		return (
			<div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs dark:bg-amber-950/40 dark:border-amber-800">
				<span className="text-amber-700 dark:text-amber-300">⚠️ Could not load contract state</span>
			</div>
		);
	}

	if (!status) return null;

	return (
		<div className="mt-2 rounded-lg border border-indigo-200 bg-indigo-50 p-2 text-xs dark:bg-indigo-950/40 dark:border-indigo-800">
			<div className="font-medium text-indigo-800 dark:text-indigo-200 mb-1.5 flex items-center gap-1">
				<span>📊</span>
				<span>Current State</span>
			</div>
			<div className="space-y-1">
				{statusKeys.map((key) => {
					const raw = (status as unknown as Record<string, unknown>)[key];
					const label = STATUS_LABELS[key] ?? key;
					return (
						<div
							key={key}
							className="flex items-start justify-between gap-2 text-indigo-700 dark:text-indigo-300"
						>
							<span className="font-mono text-[10px] shrink-0">{label}:</span>
							<span className="text-right font-medium break-all">
								{formatV1Value(key, raw)}
							</span>
						</div>
					);
				})}
			</div>
		</div>
	);
}
