"use client";

import { useState, useEffect } from "react";

export interface FactoryInitFormValues {
	name: string;
	symbol: string;
	baseTokenURI: string;
	finalTokenURI: string;
	multisigAdmin: string;
	operators: string;
	paymentToken: string;
	maxSupply: string;
	reserveSupply: string;
	publicSupply: string;
	dueDate: string;
	refundFeeBps: string;
	maxPerWallet: string;
	preSaleQty: string;
	openSaleQty: string;
	preSalePrice: string;
	openSalePrice: string;
}

interface FactoryInitFormProps {
	disabled?: boolean;
	isSubmitting?: boolean;
	errorMessage?: string | null;
	defaultValues?: Partial<FactoryInitFormValues>;
	onSubmit: (values: FactoryInitFormValues) => Promise<void> | void;
}

type FieldName = keyof FactoryInitFormValues;

export function FactoryInitForm({
	disabled = false,
	isSubmitting = false,
	errorMessage,
	defaultValues,
	onSubmit,
}: FactoryInitFormProps) {
	const [values, setValues] = useState<FactoryInitFormValues>({
		name: defaultValues?.name ?? "",
		symbol: defaultValues?.symbol ?? "",
		baseTokenURI: defaultValues?.baseTokenURI ?? "",
		finalTokenURI: defaultValues?.finalTokenURI ?? "",
		multisigAdmin: defaultValues?.multisigAdmin ?? "",
		operators: defaultValues?.operators ?? "",
		paymentToken: defaultValues?.paymentToken ?? "",
		maxSupply: defaultValues?.maxSupply ?? "",
		reserveSupply: defaultValues?.reserveSupply ?? "",
		publicSupply: defaultValues?.publicSupply ?? "",
		dueDate: defaultValues?.dueDate ?? "",
		refundFeeBps: defaultValues?.refundFeeBps ?? "",
		maxPerWallet: defaultValues?.maxPerWallet ?? "",
		preSaleQty: defaultValues?.preSaleQty ?? "",
		openSaleQty: defaultValues?.openSaleQty ?? "",
		preSalePrice: defaultValues?.preSalePrice ?? "",
		openSalePrice: defaultValues?.openSalePrice ?? "",
	});
	const [fieldErrors, setFieldErrors] = useState<Partial<Record<FieldName, string>>>(
		{}
	);

	// Local datetime value for dueDate (datetime-local input); underlying form value stays as Unix seconds
	const [dueDateLocal, setDueDateLocal] = useState<string>("");

	const readOnly = disabled || isSubmitting;

	const setField = (name: FieldName, value: string) => {
		setValues((prev) => ({ ...prev, [name]: value }));
		setFieldErrors((prev) => ({ ...prev, [name]: undefined }));
	};

	// Keep datetime-local in sync when underlying unix seconds change (e.g. via defaultValues)
	useEffect(() => {
		if (!values.dueDate) {
			setDueDateLocal("");
			return;
		}
		const sec = Number(values.dueDate);
		if (!Number.isFinite(sec) || sec <= 0) {
			setDueDateLocal("");
			return;
		}
		const d = new Date(sec * 1000);
		setDueDateLocal(d.toISOString().slice(0, 16));
	}, [values.dueDate]);

	const computeDueDateMinIso = () => {
		const now = new Date();
		const future = new Date(now.getTime() + 60_000);
		return future.toISOString().slice(0, 16);
	};

	const handleDueDateLocalChange = (next: string) => {
		setDueDateLocal(next);
		if (!next) {
			setField("dueDate", "");
			return;
		}
		let selected = new Date(next);
		const now = new Date();
		if (selected <= now) {
			selected = new Date(now.getTime() + 60_000);
			const clampedIso = selected.toISOString().slice(0, 16);
			setDueDateLocal(clampedIso);
		}
		const sec = Math.floor(selected.getTime() / 1000);
		setField("dueDate", String(sec));
	};

	const validate = (): boolean => {
		const errors: Partial<Record<FieldName, string>> = {};

		const requiredText: FieldName[] = ["name", "symbol", "paymentToken"];
		const requiredAddress: FieldName[] = ["multisigAdmin", "paymentToken"];
		const requiredNumeric: FieldName[] = [
			"maxSupply",
			"reserveSupply",
			"publicSupply",
			"dueDate",
			"refundFeeBps",
			"maxPerWallet",
			"preSaleQty",
			"openSaleQty",
			"preSalePrice",
			"openSalePrice",
		];

		for (const field of requiredText) {
			if (!values[field].trim()) {
				errors[field] = "Required field";
			}
		}

		for (const field of requiredAddress) {
			const v = values[field].trim();
			if (!v) {
				errors[field] = "Address is required";
			} else if (!/^0x[a-fA-F0-9]{40}$/.test(v)) {
				errors[field] = "Enter a valid EVM address";
			}
		}

		const tokenAmountFields: FieldName[] = ["preSalePrice", "openSalePrice"];
		for (const field of requiredNumeric) {
			const v = values[field].trim();
			if (!v) {
				errors[field] = "Required field";
				continue;
			}
			if (tokenAmountFields.includes(field)) {
				const num = Number(v);
				if (!Number.isFinite(num) || num < 0) {
					errors[field] = "Enter a positive number (e.g. 1.5)";
				}
				continue;
			}
			if (!/^[0-9]+$/.test(v)) {
				errors[field] = "Enter a positive integer";
				continue;
			}
			if (BigInt(v) < 0n) {
				errors[field] = "Cannot be negative";
			}
		}

		if (Object.keys(errors).length > 0) {
			setFieldErrors(errors);
			return false;
		}

		return true;
	};

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		if (readOnly) return;
		if (!validate()) return;
		await onSubmit(values);
	};

	const renderInput = (
		name: FieldName,
		label: string,
		opts: { type?: string; placeholder?: string; helper?: string; readOnly?: boolean; step?: string } = {}
	) => {
		const error = fieldErrors[name];
		const isReadOnly = readOnly || opts.readOnly;

		return (
			<div className="space-y-1">
				<label className="block text-xs font-medium text-neutral-700 dark:text-neutral-200">
					{label}
				</label>
				<input
					type={opts.type ?? "text"}
					step={opts.type === "number" ? (opts.step ?? "any") : undefined}
					min={opts.type === "number" ? 0 : undefined}
					value={values[name]}
					onChange={(e) => setField(name, e.target.value)}
					readOnly={isReadOnly}
					className={`w-full rounded-lg border px-3 py-2 text-sm bg-white dark:bg-neutral-900 dark:text-neutral-100 ${
						error
							? "border-red-500 dark:border-red-500"
							: "border-neutral-200 dark:border-neutral-700"
					} ${isReadOnly ? "opacity-70 cursor-not-allowed" : ""}`}
					placeholder={opts.placeholder}
				/>
				{opts.helper && (
					<p className="text-[11px] text-neutral-500 dark:text-neutral-400">
						{opts.helper}
					</p>
				)}
				{error && (
					<p className="text-[11px] text-red-600 dark:text-red-400">{error}</p>
				)}
			</div>
		);
	};

	return (
		<form onSubmit={handleSubmit} className="space-y-4">
			<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
				{renderInput("name", "Name", {
					placeholder: "My ArtSense Collection",
				})}
				{renderInput("symbol", "Symbol", {
					placeholder: "ART",
				})}
				{renderInput("baseTokenURI", "Base Token URI", {
					placeholder: "ipfs://base-token-uri/",
					helper: "Proceeds öncesi metadata URI; setTokenURIs ile sonradan güncellenebilir",
				})}
				{renderInput("finalTokenURI", "Final Token URI", {
					placeholder: "ipfs://final-token-uri/",
					helper: "Proceeds sonrası metadata URI; setTokenURIs ile sonradan güncellenebilir",
				})}
				{renderInput("multisigAdmin", "Multisig admin (Safe)", {
					placeholder: "0x...",
					helper: "DEFAULT_ADMIN_ROLE Safe address",
				})}
				{renderInput("operators", "Operators (comma separated)", {
					placeholder: "0xabc...,0xdef...",
					helper: "Wallets that receive OPERATOR_ROLE (optional)",
				})}
				{renderInput("paymentToken", "Payment Token (ERC20)", {
					placeholder: "0xUSDC...",
					helper: "ERC20 used for sale / refund",
				})}
				<div className="space-y-1">
					<label className="block text-xs font-medium text-neutral-700 dark:text-neutral-200">
						Due date
					</label>
					<input
						type="datetime-local"
						value={dueDateLocal}
						onChange={(e) => handleDueDateLocalChange(e.target.value)}
						min={computeDueDateMinIso()}
						className={`w-full rounded-lg border px-3 py-2 text-sm bg-white dark:bg-neutral-900 dark:text-neutral-100 ${
							fieldErrors.dueDate
								? "border-red-500 dark:border-red-500"
								: "border-neutral-200 dark:border-neutral-700"
						} ${readOnly ? "opacity-70 cursor-not-allowed" : ""}`}
						placeholder=""
						readOnly={readOnly}
					/>
					{values.dueDate && /^[0-9]+$/.test(values.dueDate) && (
						<p className="text-[11px] text-neutral-500 dark:text-neutral-400">
							Seçilen:{" "}
							<span className="font-medium">
								{new Date(Number(values.dueDate) * 1000).toLocaleString("tr-TR", {
									year: "numeric",
									month: "2-digit",
									day: "2-digit",
									hour: "2-digit",
									minute: "2-digit",
								})}
							</span>{" "}
							<span className="mx-1">•</span>
							Unix:{" "}
							<code className="font-mono">
								{values.dueDate}
							</code>
						</p>
					)}
					{fieldErrors.dueDate && (
						<p className="text-[11px] text-red-600 dark:text-red-400">
							{fieldErrors.dueDate}
						</p>
					)}
				</div>
			</div>

			<div className="grid grid-cols-1 gap-4 md:grid-cols-3">
				{renderInput("maxSupply", "Max Supply", { placeholder: "1000" })}
				{renderInput("reserveSupply", "Reserve Supply", { placeholder: "100" })}
				{renderInput("publicSupply", "Public Supply", { placeholder: "900" })}
			</div>

			<div className="grid grid-cols-1 gap-4 md:grid-cols-3">
				{renderInput("preSaleQty", "Pre-sale Qty", { placeholder: "300" })}
				{renderInput("openSaleQty", "Open-sale Qty", { placeholder: "600" })}
				{renderInput("maxPerWallet", "Max per Wallet", { placeholder: "5" })}
			</div>

			<div className="grid grid-cols-1 gap-4 md:grid-cols-3">
				{renderInput("preSalePrice", "Pre-sale price", {
					type: "number",
					placeholder: "1",
					helper: "Örn. 1 veya 1.5 (ödeme token 6 ondalık)",
				})}
				{renderInput("openSalePrice", "Open-sale price", {
					type: "number",
					placeholder: "1.5",
				})}
				{renderInput("refundFeeBps", "Refund fee (bps)", {
					placeholder: "100",
					helper: "100 = 1%, 250 = 2.5%",
				})}
			</div>

			{errorMessage && (
				<p className="text-xs text-red-600 dark:text-red-400">{errorMessage}</p>
			)}

			<div className="flex justify-end">
				<button
					type="submit"
					disabled={readOnly}
					className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
						readOnly
							? "cursor-not-allowed bg-neutral-200 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400"
							: "bg-blue-600 text-white hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-400"
					}`}
				>
					{isSubmitting ? "Creating Safe proposal..." : "Create Safe proposal"}
				</button>
			</div>
		</form>
	);
}

