"use client";

import type { FunctionDefinition, FunctionParam } from "@/lib/tx-builder/types";
import { ParameterInput } from "./ParameterInput";
import { getParamTypeLabel } from "@/lib/tx-builder/utils";
import { getSafeAddress } from "@/lib/safe/config";
import type { Account } from "thirdweb/wallets";

interface SingleModeSectionProps {
	functionDef: FunctionDefinition;
	params: Record<string, unknown>;
	errors: Record<string, string>;
	onParamChange: (paramName: string, value: unknown) => void;
	account: Account | undefined;
}

/**
 * SingleModeSection — Renders parameter inputs for single (non-batch) transaction mode.
 */
export function SingleModeSection({
	functionDef,
	params,
	errors,
	onParamChange,
	account,
}: SingleModeSectionProps) {
	if (functionDef.params.length === 0) return null;

	return (
		<div className="space-y-1.5 mb-2">
			{functionDef.params.map((param: FunctionParam) => {
				// renounceRole: callerConfirmation read-only (connected wallet)
				if (functionDef.name === "renounceRole" && param.name === "callerConfirmation") {
					return (
						<div key={param.name}>
							<label className="block text-xs font-medium mb-0.5 text-neutral-700 dark:text-neutral-300">
								{param.name}{" "}
								<span className="text-neutral-500 dark:text-neutral-500">
									(connected wallet)
								</span>
							</label>
							<div className="px-3 py-2 rounded border border-neutral-200 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-800 text-xs font-mono text-neutral-600 dark:text-neutral-400">
								{account?.address
									? `${account.address.slice(0, 10)}...${account.address.slice(-8)}`
									: "Connect wallet"}
							</div>
						</div>
					);
				}
				return (
					<div key={param.name}>
						<label className="block text-xs font-medium mb-0.5 text-neutral-700 dark:text-neutral-300">
							{param.name}{" "}
							<span className="text-neutral-500 dark:text-neutral-500">
								({getParamTypeLabel(param)})
							</span>
						</label>
						<ParameterInput
							param={param}
							value={params[param.name]}
							onChange={(value) => onParamChange(param.name, value)}
							error={errors[param.name]}
							balancePayerAddress={
								functionDef.name === "deposit" && param.name === "amount"
									? (getSafeAddress() ?? undefined)
									: undefined
							}
						/>
						{param.description && (
							<p className="text-xs text-neutral-500 mt-0.5 dark:text-neutral-500 line-clamp-1">
								{param.description}
							</p>
						)}
					</div>
				);
			})}
		</div>
	);
}
