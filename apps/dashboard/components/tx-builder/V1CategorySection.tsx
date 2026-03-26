"use client";

import { useState, useEffect } from "react";
import { V1TransactionCard } from "./V1TransactionCard";
import { V1_CATEGORY_CONFIG } from "@/lib/tx-builder/v1-functions";
import type { V1FunctionCategory, V1FunctionDefinition } from "@/lib/tx-builder/v1-types";

const STORAGE_KEY = "v1_actions_category_collapsed_v1";

function getStored(): Record<string, boolean> {
	if (typeof window === "undefined") return {};
	try {
		return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
	} catch {
		return {};
	}
}

function setStored(state: Record<string, boolean>) {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
	} catch { /* ignore */ }
}

interface V1CategorySectionProps {
	category: V1FunctionCategory;
	functions: V1FunctionDefinition[];
}

export function V1CategorySection({ category, functions }: V1CategorySectionProps) {
	const config = V1_CATEGORY_CONFIG[category];
	const [collapsed, setCollapsed] = useState(true);

	useEffect(() => {
		const stored = getStored();
		if (stored[category] !== undefined) {
			setCollapsed(stored[category]);
		}
	}, [category]);

	const toggle = () => {
		setCollapsed((prev) => {
			const next = !prev;
			const stored = getStored();
			setStored({ ...stored, [category]: next });
			return next;
		});
	};

	if (functions.length === 0) return null;

	return (
		<section>
			<button
				type="button"
				onClick={toggle}
				className="mb-3 flex w-full items-center gap-2 text-left group"
			>
				<span className="text-lg">{config.icon}</span>
				<span className="text-sm font-semibold text-neutral-700 dark:text-neutral-300 group-hover:text-neutral-900 dark:group-hover:text-neutral-100 transition-colors">
					{config.title}
				</span>
				<span className="ml-auto text-xs text-neutral-400 dark:text-neutral-600 group-hover:text-neutral-600 dark:group-hover:text-neutral-400 transition-colors">
					{collapsed ? "▶" : "▼"}
				</span>
			</button>

			{!collapsed && (
				<div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
					{functions.map((fn) => (
						<V1TransactionCard key={fn.name} functionDef={fn} />
					))}
				</div>
			)}
		</section>
	);
}
