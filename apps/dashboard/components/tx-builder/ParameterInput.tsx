"use client";

import { useState, useEffect } from "react";
import { getAddress, isAddress } from "viem";
import type { FunctionParam } from "@/lib/tx-builder/types";
import { validateParam } from "@/lib/tx-builder/validation";
import { usePaymentToken } from "@/lib/hooks";
import { formatNumber } from "@/lib/format";

interface ParameterInputProps {
	param: FunctionParam;
	value: any;
	onChange: (value: any) => void;
	error?: string;
	/** For deposit: Safe address so balance shown is Safe's, not connected wallet's */
	balancePayerAddress?: string;
}

export function ParameterInput({
	param,
	value,
	onChange,
	error,
	balancePayerAddress,
}: ParameterInputProps) {
	const [localError, setLocalError] = useState<string | undefined>();
	const [tokenAmountHumanStr, setTokenAmountHumanStr] = useState<string>("");
	const { info: paymentTokenInfo } = usePaymentToken({
		payerAddress: balancePayerAddress,
	});
	const decimals = paymentTokenInfo?.decimals ?? 6;
	const isTokenAmount = (param.type === "uint256" || param.type === "uint96") && param.tokenAmount === true;

	// Sync human string from value when token amount (value = bigint string)
	useEffect(() => {
		if (!isTokenAmount) return;
		if (!value || value === "") {
			setTokenAmountHumanStr("");
			return;
		}
		try {
			const bigintValue = BigInt(value);
			const divisor = BigInt(10 ** decimals);
			const wholePart = bigintValue / divisor;
			const fractionalPart = bigintValue % divisor;
			if (fractionalPart === 0n) {
				setTokenAmountHumanStr(wholePart.toString());
			} else {
				const fractionalStr = fractionalPart.toString().padStart(decimals, "0").replace(/0+$/, "");
				setTokenAmountHumanStr(`${wholePart}.${fractionalStr}`);
			}
		} catch {
			setTokenAmountHumanStr("");
		}
	}, [value, decimals, isTokenAmount]);

	const handleChange = (newValue: any) => {
		onChange(newValue);

		// Real-time validation
		const result = validateParam(param, newValue);
		if (!result.valid) {
			setLocalError(result.error);
		} else {
			setLocalError(undefined);
		}
	};

	const displayError = error || localError;

	if (param.type === "address") {
		const handleAddressChange = (inputValue: string) => {
			// Auto-format to checksummed address if valid
			if (inputValue && isAddress(inputValue)) {
				try {
					const checksummed = getAddress(inputValue);
					handleChange(checksummed);
				} catch {
					handleChange(inputValue);
				}
			} else {
				handleChange(inputValue);
			}
		};

		return (
			<div>
				<input
					type="text"
					value={value || ""}
					onChange={(e) => handleAddressChange(e.target.value)}
					onBlur={(e) => {
						// On blur, try to checksum if valid address
						if (e.target.value && isAddress(e.target.value)) {
							try {
								const checksummed = getAddress(e.target.value);
								handleChange(checksummed);
							} catch {
								// Invalid address, validation will catch it
							}
						}
					}}
					placeholder={param.placeholder || "0x..."}
					className={`w-full rounded border px-2 py-1 font-mono text-xs ${
						displayError
							? "border-red-500 focus:border-red-500 focus:ring-red-500"
							: "border-neutral-300 focus:border-blue-500 focus:ring-blue-500"
					}`}
				/>
				{displayError && (
					<p className="mt-0.5 text-xs text-red-600">{displayError}</p>
				)}
			</div>
		);
	}

	// Special case: dueDate is a Unix timestamp (seconds) and should be picked via datetime-local
	if ((param.type === "uint256" || param.type === "uint96") && param.name === "dueDate") {
		const [localDateTime, setLocalDateTime] = useState<string>("");
		const [unixPreview, setUnixPreview] = useState<string | null>(null);

		// Sync local datetime value from underlying unix seconds whenever it changes externally
		useEffect(() => {
			if (!value) {
				setLocalDateTime("");
				setUnixPreview(null);
				return;
			}
			const sec = Number(value);
			if (!Number.isFinite(sec) || sec <= 0) {
				setLocalDateTime("");
				setUnixPreview(null);
				return;
			}
			const d = new Date(sec * 1000);
			// datetime-local expects "YYYY-MM-DDTHH:MM"
			const iso = d.toISOString().slice(0, 16);
			setLocalDateTime(iso);
			setUnixPreview(String(sec));
		}, [value]);

		const computeMinIso = () => {
			const now = new Date();
			// Birkaç saniye ileri alıp geçmiş seçimleri engelle
			const future = new Date(now.getTime() + 60_000);
			return future.toISOString().slice(0, 16);
		};

		const handleDateChange = (next: string) => {
			setLocalDateTime(next);
			if (!next) {
				handleChange("");
				setUnixPreview(null);
				return;
			}
			let selected = new Date(next);
			const now = new Date();
			if (selected <= now) {
				// Geçmiş bir tarih seçildiyse minimuma çek
				selected = new Date(now.getTime() + 60_000);
				const clampedIso = selected.toISOString().slice(0, 16);
				setLocalDateTime(clampedIso);
			}
			const sec = Math.floor(selected.getTime() / 1000);
			handleChange(String(sec));
			setUnixPreview(String(sec));
		};

		const formatted =
			unixPreview && Number(unixPreview) > 0
				? new Date(Number(unixPreview) * 1000).toLocaleString("tr-TR", {
						year: "numeric",
						month: "2-digit",
						day: "2-digit",
						hour: "2-digit",
						minute: "2-digit",
				  })
				: null;

		return (
			<div>
				<input
					type="datetime-local"
					value={localDateTime}
					onChange={(e) => handleDateChange(e.target.value)}
					min={computeMinIso()}
					className={`w-full rounded border px-2 py-1 text-xs ${
						displayError
							? "border-red-500 focus:border-red-500 focus:ring-red-500"
							: "border-neutral-300 focus:border-blue-500 focus:ring-blue-500"
					}`}
				/>
				{formatted && unixPreview && (
					<p className="mt-0.5 text-[11px] text-neutral-600 dark:text-neutral-400">
						Selected: <span className="font-medium">{formatted}</span>{" "}
						<span className="mx-1">•</span>
						Unix: <code className="font-mono">{unixPreview}</code>
					</p>
				)}
				{displayError && (
					<p className="mt-0.5 text-xs text-red-600">{displayError}</p>
				)}
			</div>
		);
	}

	if (param.type === "uint256" || param.type === "uint96") {
		if (isTokenAmount) {
			const handleFloatChange = (inputValue: string) => {
				const trimmed = inputValue.trim();
				if (trimmed === "") {
					handleChange("");
					return;
				}
				const num = Number(trimmed);
				if (!Number.isFinite(num) || num < 0) {
					handleChange("");
					return;
				}
				const factor = 10 ** decimals;
				const raw = Math.floor(num * factor + 0.5);
				handleChange(String(raw));
			};

			const balanceToCheck =
				param.name === "amount" && paymentTokenInfo
					? paymentTokenInfo.userBalance !== null
						? paymentTokenInfo.userBalance
						: paymentTokenInfo.contractBalance
					: null;
			const exceedsBalanceError =
				param.name === "amount" &&
				balanceToCheck !== null &&
				value &&
				BigInt(value) > balanceToCheck;

			return (
				<div>
					<div className="flex gap-2 items-center">
						<input
							type="number"
							step="any"
							min="0"
							value={tokenAmountHumanStr}
							onChange={(e) => {
								setTokenAmountHumanStr(e.target.value);
								handleFloatChange(e.target.value);
							}}
							placeholder={param.placeholder || "0"}
							className={`w-full rounded border px-2 py-1 text-xs ${
								displayError || exceedsBalanceError
									? "border-red-500 focus:border-red-500 focus:ring-red-500"
									: "border-neutral-300 focus:border-blue-500 focus:ring-blue-500"
							}`}
						/>
						{paymentTokenInfo && (
							<span className="text-xs text-neutral-500 dark:text-neutral-400 shrink-0">
								{paymentTokenInfo.symbol}
							</span>
						)}
					</div>
					{param.name === "amount" && paymentTokenInfo && balanceToCheck !== null && (
						<p className="mt-0.5 text-xs text-neutral-500">
							Balance: {formatNumber(balanceToCheck.toString())} {paymentTokenInfo.symbol}
						</p>
					)}
					{exceedsBalanceError && (
						<p className="mt-0.5 text-xs text-red-600">
							⚠️ Amount exceeds available balance
						</p>
					)}
					{displayError && (
						<p className="mt-0.5 text-xs text-red-600">{displayError}</p>
					)}
				</div>
			);
		}

		// Plain numeric (quantity, tokenId, q1, q2, refundFeeBps, etc.): no token equivalent
		return (
			<div>
				<input
					type="text"
					inputMode="numeric"
					value={value || ""}
					onChange={(e) => handleChange(e.target.value)}
					placeholder={param.placeholder || "0"}
					className={`w-full rounded border px-2 py-1 text-xs ${
						displayError
							? "border-red-500 focus:border-red-500 focus:ring-red-500"
							: "border-neutral-300 focus:border-blue-500 focus:ring-blue-500"
					}`}
				/>
				{displayError && (
					<p className="mt-0.5 text-xs text-red-600">{displayError}</p>
				)}
			</div>
		);
	}

	if (param.type === "bool") {
		return (
			<div>
				<div className="flex gap-3">
					<label className="flex items-center gap-1.5 cursor-pointer">
						<input
							type="radio"
							name={param.name}
							checked={value === true || value === "true"}
							onChange={() => handleChange(true)}
							className="h-3 w-3 border-neutral-300 text-blue-600 focus:ring-blue-500"
						/>
						<span className="text-xs text-neutral-700 dark:text-neutral-300">
							True
						</span>
					</label>
					<label className="flex items-center gap-1.5 cursor-pointer">
						<input
							type="radio"
							name={param.name}
							checked={value === false || value === "false"}
							onChange={() => handleChange(false)}
							className="h-3 w-3 border-neutral-300 text-blue-600 focus:ring-blue-500"
						/>
						<span className="text-xs text-neutral-700 dark:text-neutral-300">
							False
						</span>
					</label>
				</div>
				{displayError && (
					<p className="mt-0.5 text-xs text-red-600">{displayError}</p>
				)}
			</div>
		);
	}

	if (param.type === "string") {
		return (
			<div>
				<input
					type="text"
					value={value || ""}
					onChange={(e) => handleChange(e.target.value)}
					placeholder={param.placeholder || ""}
					className={`w-full rounded border px-2 py-1 text-xs ${
						displayError
							? "border-red-500 focus:border-red-500 focus:ring-red-500"
							: "border-neutral-300 focus:border-blue-500 focus:ring-blue-500"
					}`}
				/>
				{displayError && (
					<p className="mt-0.5 text-xs text-red-600">{displayError}</p>
				)}
			</div>
		);
	}

	// bytes32 (role): string input, keccak256 ile bytes32'e dönüştürülür (örn. OPERATOR_ROLE)
	if (param.type === "bytes32") {
		return (
			<div>
				<input
					type="text"
					value={value || ""}
					onChange={(e) => handleChange(e.target.value)}
					placeholder={param.placeholder || "OPERATOR_ROLE"}
					className={`w-full rounded border px-2 py-1 text-xs ${
						displayError
							? "border-red-500 focus:border-red-500 focus:ring-red-500"
							: "border-neutral-300 focus:border-blue-500 focus:ring-blue-500"
					}`}
				/>
				{displayError && (
					<p className="mt-0.5 text-xs text-red-600">{displayError}</p>
				)}
			</div>
		);
	}

	return null;
}
