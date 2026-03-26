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
