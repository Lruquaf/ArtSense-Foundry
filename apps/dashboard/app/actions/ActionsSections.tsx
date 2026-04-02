"use client";

import { CategorySection } from "@/components/tx-builder/CategorySection";
import { V1CategorySection } from "@/components/tx-builder/V1CategorySection";
import { TransactionHistoryWidget } from "@/components/tx-builder/TransactionHistoryWidget";
import { SafeProposalList } from "@/components/tx-builder/SafeProposalList";
import {
	getAllCategories,
	getFunctionsByCategory,
} from "@/lib/tx-builder/functions";
import {
	getAllV1Categories,
	getV1FunctionsByCategory,
} from "@/lib/tx-builder/v1-functions";

interface ActionsSectionsProps {
	isV1: boolean;
	hasPendingSafeProposal: boolean;
	isSafeProposalLoading: boolean;
}

export default function ActionsSections({
	isV1,
	hasPendingSafeProposal,
	isSafeProposalLoading,
}: ActionsSectionsProps) {
	const v3Categories = getAllCategories();
	const v1Categories = getAllV1Categories();

	return (
		<>
			<div className="mb-6 flex flex-col items-stretch lg:flex-row lg:gap-6">
				<div className="w-full min-w-0 flex-shrink-0 lg:flex-1">
					<SafeProposalList />
				</div>
				<div className="w-full min-w-0 flex-shrink-0 overflow-hidden lg:flex-1">
					<TransactionHistoryWidget />
				</div>
			</div>

			{!isV1 && (
				<div
					className="mb-5 rounded-lg border border-neutral-500 bg-neutral-100 px-4 py-3 dark:border-neutral-500 dark:bg-neutral-900/60"
					role="note"
					aria-label="Action card border legend"
				>
					<p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
						Card border guide
					</p>
					<div className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-neutral-600 dark:text-neutral-400">
						<span>
							<span className="font-medium text-neutral-700 dark:text-neutral-300">Neutral —</span>{" "}
							Standard operator action
						</span>
						<span>
							<span className="font-medium text-green-700 dark:text-green-400">Green —</span>{" "}
							Safe multisig flow
						</span>
						<span>
							<span className="font-medium text-yellow-600 dark:text-yellow-400">Yellow —</span>{" "}
							Batch for selected contract
						</span>
						<span>
							<span className="font-medium text-rose-700 dark:text-rose-400">Burgundy —</span>{" "}
							Access-control batch (all contracts)
						</span>
						<span>
							<span className="font-medium text-green-700 dark:text-green-400">Green</span>
							<span className="font-medium text-neutral-500">/</span>
							<span className="font-medium text-rose-700 dark:text-rose-400">Burgundy split —</span>{" "}
							Role grant & revoke
						</span>
					</div>
				</div>
			)}

			{isV1 ? (
				<div className="space-y-6">
					{v1Categories.map((category) => {
						const functions = getV1FunctionsByCategory(category);
						return (
							<V1CategorySection
								key={category}
								category={category}
								functions={functions}
							/>
						);
					})}
				</div>
			) : (
				<div className="space-y-3">
					{v3Categories.map((category) => {
						const functions = getFunctionsByCategory(category);
						return (
							<CategorySection
								key={category}
								category={category}
								functions={functions}
								hasPendingSafeProposal={hasPendingSafeProposal}
								isSafeProposalLoading={isSafeProposalLoading}
							/>
						);
					})}
				</div>
			)}
		</>
	);
}
