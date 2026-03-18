"use client";

import type { FunctionDefinition } from "@/lib/tx-builder/types";

interface TransactionCardHeaderProps {
	functionDef: FunctionDefinition;
	collapsed: boolean;
	onToggle: () => void;
}

/**
 * TransactionCardHeader — Collapsible header with function name and description.
 * B-1: Uses role="button" and onKeyDown for keyboard accessibility.
 */
export function TransactionCardHeader({
	functionDef,
	collapsed,
	onToggle,
}: TransactionCardHeaderProps) {
	return (
		<div
			role="button"
			tabIndex={0}
			className="cursor-pointer"
			onClick={onToggle}
			onKeyDown={(e) => {
				if (e.key === "Enter" || e.key === " ") {
					e.preventDefault();
					onToggle();
				}
			}}
			aria-expanded={!collapsed}
		>
			<div className="flex items-center justify-between">
				<div className="flex-1">
					<h3 className="font-semibold text-sm text-neutral-900 dark:text-neutral-100">
						{functionDef.name}
					</h3>
					{!collapsed && (
						<p className="text-xs text-neutral-600 mt-0.5 dark:text-neutral-400 line-clamp-1">
							{functionDef.description}
						</p>
					)}
				</div>
				<span className="text-xs text-neutral-500 dark:text-neutral-400 ml-2">
					{collapsed ? "▼" : "▲"}
				</span>
			</div>
		</div>
	);
}
