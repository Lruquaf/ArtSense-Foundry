"use client";

import { useEffect, useMemo } from "react";
import type { FunctionDefinition, FunctionParam } from "@/lib/tx-builder/types";
import { ParameterInput } from "./ParameterInput";
import { useWalletMintCapacity, useTokenDetails } from "@/lib/hooks";

interface BatchRowProps {
	functionDef: FunctionDefinition;
	row: Record<string, any>;
	index: number;
	onRowChange: (index: number, paramName: string, value: any) => void;
	onGuardChange?: (index: number, payload: { hardBlocked: boolean }) => void;
}

export function BatchRow({
	functionDef,
	row,
	index,
	onRowChange,
	onGuardChange,
}: BatchRowProps) {
	const isPayProceeds = functionDef.name === "payProceeds";

	// Advanced guards – per-row
	const purchaseToAddress =
		functionDef.name === "purchaseForWeb2User"
			? (row.to as string | undefined)
			: undefined;

	const {
		remaining: walletRemainingCapacity,
		maxPerWallet,
		currentBalance: walletCurrentBalance,
		error: walletCapacityError,
	} = useWalletMintCapacity(purchaseToAddress);

	const tokenIdForDetails =
		functionDef.name === "refundForWeb2User" ||
		functionDef.name === "payProceeds"
			? row.tokenId
			: undefined;

	const {
		data: tokenDetails,
		error: tokenDetailsError,
	} = useTokenDetails(tokenIdForDetails);

	const { warnings, hardBlocked } = useMemo(() => {
		const w: string[] = [];
		let hb = false;

		const getBigInt = (v: any): bigint | null => {
			if (v === undefined || v === null || v === "") return null;
			try {
				return typeof v === "bigint" ? v : BigInt(String(v));
			} catch {
				return null;
			}
		};

		if (functionDef.name === "purchaseForWeb2User") {
			const qty = getBigInt(row.quantity);

			if (qty !== null && purchaseToAddress) {
				if (walletCapacityError) {
					w.push(
						`[Row ${index + 1}] Failed to read wallet mint capacity: ${walletCapacityError}`,
					);
					// Sadece uyarı; revert riski daha çok infra kaynaklı olabilir.
				} else if (
					walletRemainingCapacity !== null &&
					walletRemainingCapacity >= 0n &&
					maxPerWallet !== null &&
					walletCurrentBalance !== null
				) {
					if (walletRemainingCapacity === 0n) {
						w.push(
							`[Row ${index + 1}] Wallet ${purchaseToAddress} already reached maxPerWallet (${maxPerWallet.toString()}).`,
						);
						hb = true;
					} else if (qty > walletRemainingCapacity) {
						w.push(
							`[Row ${index + 1}] Requested quantity (${qty.toString()}) exceeds wallet's remaining capacity (${walletRemainingCapacity.toString()} of maxPerWallet ${maxPerWallet.toString()}).`,
						);
						hb = true;
					}
				}
			}
		}

		if (functionDef.name === "refundForWeb2User") {
			if (tokenIdForDetails !== undefined && tokenIdForDetails !== null) {
				if (tokenDetailsError) {
					w.push(
						`[Row ${index + 1}] Failed to read token details for refund: ${tokenDetailsError}`,
					);
				} else if (tokenDetails) {
					if (tokenDetails.tokenInfo.salePrice === 0n) {
						w.push(
							`[Row ${index + 1}] Token ${String(
								tokenIdForDetails,
							)} has no recorded salePrice; it is not refundable.`,
						);
						hb = true;
					}
				}
			}
		}

		if (functionDef.name === "payProceeds") {
			if (tokenIdForDetails !== undefined && tokenIdForDetails !== null) {
				if (tokenDetailsError) {
					w.push(
						`[Row ${index + 1}] Failed to read token details for proceeds: ${tokenDetailsError}`,
					);
				} else if (tokenDetails) {
					if (tokenDetails.tokenInfo.proceedStatus) {
						w.push(
							`[Row ${index + 1}] Proceeds already paid for token ${String(
								tokenIdForDetails,
							)} (proceedStatus == true).`,
						);
						hb = true;
					}
				}
			}
		}

		return { warnings: w, hardBlocked: hb };
	}, [
		functionDef.name,
		row.quantity,
		row.tokenId,
		purchaseToAddress,
		walletCapacityError,
		walletRemainingCapacity,
		maxPerWallet,
		walletCurrentBalance,
		tokenDetails,
		tokenDetailsError,
		index,
		tokenIdForDetails,
	]);

	useEffect(() => {
		if (onGuardChange) {
			onGuardChange(index, { hardBlocked });
		}
	}, [hardBlocked, index, onGuardChange]);

	const renderParamInput = (param: FunctionParam) => {
		if (functionDef.name === "payProceeds" && param.type === "bool") {
			const value = row[param.name];
			return (
				<div className="flex items-center gap-2">
					<button
						type="button"
						onClick={() => onRowChange(index, param.name, true)}
						className={`text-xs px-2 py-1 rounded ${
							value !== false
								? "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200"
								: "bg-neutral-100 text-neutral-600 dark:bg-neutral-900 dark:text-neutral-400"
						}`}
					>
						On-chain
					</button>
					<button
						type="button"
						onClick={() => onRowChange(index, param.name, false)}
						className={`text-xs px-2 py-1 rounded ${
							value === false
								? "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200"
								: "bg-neutral-100 text-neutral-600 dark:bg-neutral-900 dark:text-neutral-400"
						}`}
					>
						Off-chain
					</button>
				</div>
			);
		}

		return (
			<ParameterInput
				param={param}
				value={row[param.name]}
				onChange={(value) => onRowChange(index, param.name, value)}
				error={undefined}
			/>
		);
	};

	return (
		<div className="flex gap-2 items-start rounded-lg border border-neutral-500 dark:border-neutral-500 p-2 bg-neutral-100 dark:bg-neutral-900">
			<div className="flex-1 grid grid-cols-1 gap-1.5 min-w-0">
				{functionDef.params.map((param) => (
					<div key={param.name}>
						<label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400">
							{param.name}
						</label>
						{renderParamInput(param)}
					</div>
				))}
				{warnings.length > 0 && (
					<div className="mt-1 space-y-0.5">
						{warnings.map((w, i) => (
							<p
								key={i}
								className={`text-[11px] ${
									hardBlocked
										? "text-red-600 dark:text-red-400"
										: "text-amber-600 dark:text-amber-400"
								}`}
							>
								{w}
							</p>
						))}
					</div>
				)}
			</div>
		</div>
	);
}

