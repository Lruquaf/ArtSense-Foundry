"use client";

import { useState } from "react";
import type { FunctionCategory, FunctionDefinition } from "@/lib/tx-builder/types";
import { CATEGORY_CONFIG } from "@/lib/tx-builder/functions";
import { TransactionCard } from "./TransactionCard";

interface CategorySectionProps {
	category: FunctionCategory;
	functions: FunctionDefinition[];
	hasPendingSafeProposal?: boolean;
}

export function CategorySection({
	category,
	functions,
	hasPendingSafeProposal = false,
}: CategorySectionProps) {
	const [collapsed, setCollapsed] = useState(false);
	const config = CATEGORY_CONFIG[category];

	return (
		<div className="mb-3 rounded-xl border border-neutral-200 overflow-hidden dark:border-neutral-800">
			{/* Category Header - Sticky */}
			<div
				className="sticky top-0 bg-neutral-50 border-b border-neutral-200 px-4 py-3 cursor-pointer transition-colors hover:bg-neutral-100 dark:bg-neutral-900 dark:border-neutral-800 dark:hover:bg-neutral-800"
				onClick={() => setCollapsed(!collapsed)}
			>
				<div className="flex items-center justify-between">
					<div className="flex items-center gap-2">
						<span className="text-base">{config.icon}</span>
						<h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
							{config.title}
						</h2>
						<span className="text-xs text-neutral-500 dark:text-neutral-400">
							({functions.length})
						</span>
					</div>
					<span className="text-xs text-neutral-500 dark:text-neutral-400">
						{collapsed ? "▼" : "▲"}
					</span>
				</div>
			</div>

			{/* Function Cards */}
			{!collapsed && (
				<div className="p-3 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
					{functions.map((func) => (
						<TransactionCard
							key={func.name}
							functionDef={func}
							defaultCollapsed={true}
							hasPendingSafeProposal={hasPendingSafeProposal}
						/>
					))}
				</div>
			)}
		</div>
	);
}
