"use client";

import { useState } from "react";
import { getAddress, isAddress } from "viem";
import type { FunctionParam } from "@/lib/tx-builder/types";
import { validateParam } from "@/lib/tx-builder/validation";

interface ParameterInputProps {
	param: FunctionParam;
	value: any;
	onChange: (value: any) => void;
	error?: string;
}

export function ParameterInput({
	param,
	value,
	onChange,
	error,
}: ParameterInputProps) {
	const [localError, setLocalError] = useState<string | undefined>();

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

	if (param.type === "uint256" || param.type === "uint96") {
		return (
			<div>
				<input
					type="text"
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

	return null;
}
