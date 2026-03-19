"use client";

import type { HexAddress } from "@fragmented-art/contracts";
import { getDefaultNetwork } from "@/lib/config/network";

export interface ContractLabelProps {
	address: HexAddress;
	name?: string | null;
	symbol?: string | null;
	/** Küçük font (adres linki) için */
	compact?: boolean;
	className?: string;
	etherscanBaseUrl?: string;
}

/**
 * Contract display across site: name + symbol; small Etherscan-linked address below.
 */
export function ContractLabel({
	address,
	name,
	symbol,
	compact = false,
	className = "",
	etherscanBaseUrl,
}: ContractLabelProps) {
	const network = getDefaultNetwork();
	const short = address.slice(0, 6) + "…" + address.slice(-4);
	const primary =
		name != null && symbol != null
			? `${name} (${symbol})`
			: name != null
				? name
				: short; // Tam adresi basma (alerts/sidebar taşmasını önler)
	const href = `${etherscanBaseUrl ?? network.etherscanBaseUrl}/address/${address}`;

	if (compact) {
		return (
			<a
				href={href}
				target="_blank"
				rel="noopener noreferrer"
				className={`text-xs text-neutral-500 hover:text-blue-600 dark:text-neutral-400 dark:hover:text-blue-400 ${className}`}
			>
				{short}
			</a>
		);
	}

	return (
		<div className={`flex flex-col gap-0.5 ${className}`}>
			<span className="font-medium text-neutral-900 dark:text-neutral-100">
				{primary}
			</span>
			<a
				href={href}
				target="_blank"
				rel="noopener noreferrer"
				className="text-xs text-neutral-500 hover:text-blue-600 dark:text-neutral-400 dark:hover:text-blue-400"
			>
				{short}
			</a>
		</div>
	);
}
