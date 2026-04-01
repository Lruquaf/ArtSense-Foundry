"use client";

import { useState } from "react";
import type { FunctionCategory, FunctionDefinition } from "@/lib/tx-builder/types";
import { CATEGORY_CONFIG } from "@/lib/tx-builder/functions";
import { TransactionCard } from "./TransactionCard";

const STORAGE_KEY = "actions_category_collapsed_v1";

function getStoredCollapsed(category: string): boolean {
	if (typeof window === "undefined") return true;
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return true;
		const parsed = JSON.parse(raw) as Record<string, boolean>;
		return parsed[category] ?? true;
	} catch {
		return true;
	}
}

function setStoredCollapsed(category: string, collapsed: boolean) {
	if (typeof window === "undefined") return;
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		const parsed = (raw ? JSON.parse(raw) : {}) as Record<string, boolean>;
		parsed[category] = collapsed;
		localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
	} catch {
		// ignore
	}
}

interface CategorySectionProps {
	category: FunctionCategory;
	functions: FunctionDefinition[];
	hasPendingSafeProposal?: boolean;
	isSafeProposalLoading?: boolean;
}

export function CategorySection({
	category,
	functions,
	hasPendingSafeProposal = false,
	isSafeProposalLoading = false,
}: CategorySectionProps) {
	const [collapsed, setCollapsed] = useState(() => getStoredCollapsed(category));

	const handleToggleCollapsed = () => {
		setCollapsed((prev) => {
			const next = !prev;
			setStoredCollapsed(category, next);
			return next;
		});
	};
	const config = CATEGORY_CONFIG[category];

	return (
		<section className="mb-6 last:mb-0">
			<button
				type="button"
				onClick={handleToggleCollapsed}
				className="mb-3 flex w-full items-center gap-2 text-left group"
			>
				<span className="text-lg">{config.icon}</span>
				<span className="text-sm font-semibold text-neutral-700 transition-colors group-hover:text-neutral-900 dark:text-neutral-300 dark:group-hover:text-neutral-100">
					{config.title}
				</span>
				<span className="text-xs text-neutral-400 dark:text-neutral-600">
					({functions.length})
				</span>
				<span className="ml-auto text-xs text-neutral-400 transition-colors group-hover:text-neutral-600 dark:text-neutral-600 dark:group-hover:text-neutral-400">
					{collapsed ? "▶" : "▼"}
				</span>
			</button>

			{!collapsed && (
				<div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
					{functions.map((func) => (
						<TransactionCard
							key={func.name}
							functionDef={func}
							defaultCollapsed={true}
							hasPendingSafeProposal={hasPendingSafeProposal}
							isSafeProposalLoading={isSafeProposalLoading}
						/>
					))}
				</div>
			)}
		</section>
	);
}
