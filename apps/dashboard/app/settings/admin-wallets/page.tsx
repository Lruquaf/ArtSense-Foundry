"use client";

import { useState } from "react";
import { useAdminWallets, type AdminWallet } from "@/lib/hooks/useAdminWallets";
import { useAuth } from "@/lib/hooks/useAuth";

// ─── Yardımcı ────────────────────────────────────────────────────────────────

function isValidEthAddress(addr: string): boolean {
	return /^0x[0-9a-fA-F]{40}$/.test(addr.trim());
}

function truncateAddress(address: string): string {
	if (address.length < 12) return address;
	return `${address.slice(0, 8)}…${address.slice(-6)}`;
}

function formatDate(iso: string): string {
	return new Date(iso).toLocaleDateString("tr-TR", {
		day: "numeric",
		month: "short",
		year: "numeric",
	});
}

// ─── AddAdminModal ────────────────────────────────────────────────────────────

interface AddAdminModalProps {
	onClose: () => void;
	onSave: (address: string, label: string) => Promise<void>;
	isSaving: boolean;
	error?: Error | null;
	onResetError: () => void;
}

function AddAdminModal({ onClose, onSave, isSaving, error, onResetError }: AddAdminModalProps) {
	const [address, setAddress] = useState("");
	const [label, setLabel] = useState("");
	const [validationError, setValidationError] = useState<string | null>(null);

	async function handleSubmit(e: React.FormEvent) {
		e.preventDefault();
		setValidationError(null);
		onResetError();

		if (!isValidEthAddress(address)) {
			setValidationError("Geçerli bir Ethereum adresi girin (0x + 40 hex karakter)");
			return;
		}
		if (!label.trim()) {
			setValidationError("Etiket boş olamaz");
			return;
		}
		if (label.trim().length > 100) {
			setValidationError("Etiket en fazla 100 karakter olabilir");
			return;
		}

		await onSave(address.trim().toLowerCase(), label.trim());
	}

	const displayError = validationError ?? error?.message;

	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
			<div className="w-full max-w-md rounded-xl border border-neutral-500 bg-neutral-100 shadow-xl dark:border-neutral-500 dark:bg-neutral-900">
				{/* Header */}
				<div className="flex items-center justify-between border-b border-neutral-500 px-5 py-4 dark:border-neutral-500">
					<h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
						Admin Ekle
					</h2>
					<button
						type="button"
						onClick={onClose}
						className="rounded p-1 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
					>
						<svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
							<path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
						</svg>
					</button>
				</div>

				{/* Form */}
				<form onSubmit={handleSubmit} className="space-y-4 px-5 py-5">
					<div>
						<label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-400">
							Ethereum Adresi <span className="text-red-500">*</span>
						</label>
						<input
							type="text"
							value={address}
							onChange={(e) => setAddress(e.target.value)}
							placeholder="0x..."
							autoComplete="off"
							spellCheck={false}
							className="w-full rounded-md border border-neutral-500 bg-neutral-100 px-3 py-2 font-mono text-sm text-neutral-900 placeholder-neutral-400 focus:border-blue-500 focus:outline-none dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100"
						/>
					</div>
					<div>
						<label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-400">
							Etiket / İsim <span className="text-red-500">*</span>
						</label>
						<input
							type="text"
							value={label}
							onChange={(e) => setLabel(e.target.value)}
							placeholder="Orn. Yavuz - Signer 1"
							maxLength={100}
							className="w-full rounded-md border border-neutral-500 bg-neutral-100 px-3 py-2 text-sm text-neutral-900 placeholder-neutral-400 focus:border-blue-500 focus:outline-none dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100"
						/>
					</div>

					{/* Bilgi kutusu */}
					<div className="rounded-md border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-700 dark:border-blue-900/40 dark:bg-blue-950/30 dark:text-blue-300">
						Bu adres eklendiğinde SIWE ile giriş yapabilir ve Dashboard'a tam erişim hakkı kazanır.
					</div>

					{displayError && (
						<p className="text-sm text-red-600 dark:text-red-400">{displayError}</p>
					)}

					<div className="flex justify-end gap-2 pt-1">
						<button
							type="button"
							onClick={onClose}
							className="rounded-md border border-neutral-500 bg-neutral-100 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-200 dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-700"
						>
							İptal
						</button>
						<button
							type="submit"
							disabled={isSaving}
							className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
						>
							{isSaving ? "Ekleniyor…" : "Admin Ekle"}
						</button>
					</div>
				</form>
			</div>
		</div>
	);
}

// ─── RemoveConfirmDialog ──────────────────────────────────────────────────────

interface RemoveConfirmProps {
	admin: AdminWallet;
	onClose: () => void;
	onConfirm: () => Promise<void>;
	isRemoving: boolean;
	error?: Error | null;
}

function RemoveConfirmDialog({
	admin,
	onClose,
	onConfirm,
	isRemoving,
	error,
}: RemoveConfirmProps) {
	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
			<div className="w-full max-w-sm rounded-xl border border-neutral-500 bg-neutral-100 shadow-xl dark:border-neutral-500 dark:bg-neutral-900">
				<div className="px-5 py-5">
					<h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
						Admin'i Kaldır
					</h2>
					<p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
						<span className="font-medium text-neutral-900 dark:text-neutral-100">
							{admin.label}
						</span>{" "}
						({truncateAddress(admin.address)}) kişisini admin listesinden kaldırmak
						istediğinizden emin misiniz?
					</p>
					<p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
						Bu kişinin mevcut oturumu bir sonraki istekte otomatik olarak sonlanacaktır.
					</p>

					{error && (
						<p className="mt-2 text-sm text-red-600 dark:text-red-400">{error.message}</p>
					)}

					<div className="mt-4 flex justify-end gap-2">
						<button
							type="button"
							onClick={onClose}
							className="rounded-md border border-neutral-500 bg-neutral-100 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-200 dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-300"
						>
							İptal
						</button>
						<button
							type="button"
							onClick={onConfirm}
							disabled={isRemoving}
							className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60"
						>
							{isRemoving ? "Kaldırılıyor…" : "Kaldır"}
						</button>
					</div>
				</div>
			</div>
		</div>
	);
}

// ─── RemoveButton – tek satır için guard ─────────────────────────────────────

interface RemoveButtonProps {
	admin: AdminWallet;
	currentAddress: string | null;
	totalAdmins: number;
	onRemove: (admin: AdminWallet) => void;
}

function RemoveButton({ admin, currentAddress, totalAdmins, onRemove }: RemoveButtonProps) {
	const isSelf =
		currentAddress &&
		admin.address.toLowerCase() === currentAddress.toLowerCase();
	const isLast = totalAdmins <= 1;

	const disabled = isSelf || isLast;
	const tooltip = isSelf
		? "Kendinizi admin listesinden kaldıramazsınız"
		: isLast
			? "En az 1 aktif admin zorunludur"
			: undefined;

	return (
		<button
			type="button"
			disabled={disabled}
			title={tooltip}
			onClick={() => !disabled && onRemove(admin)}
			className={`rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
				disabled
					? "cursor-not-allowed border-neutral-500 text-neutral-400 dark:border-neutral-500 dark:text-neutral-600"
					: "border-red-200 text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-950/40"
			}`}
		>
			Kaldır
		</button>
	);
}

// ─── Ana Sayfa ────────────────────────────────────────────────────────────────

export default function AdminWalletsPage() {
	const { admin: currentAdmin } = useAuth();
	const {
		admins,
		isLoading,
		error,
		addAdmin,
		removeAdmin,
		isAdding,
		isRemoving,
		addError,
		removeError,
		resetAddError,
		resetRemoveError,
	} = useAdminWallets();

	const [showAddModal, setShowAddModal] = useState(false);
	const [removeTarget, setRemoveTarget] = useState<AdminWallet | null>(null);

	async function handleAdd(address: string, label: string) {
		await addAdmin(address, label);
		setShowAddModal(false);
	}

	async function handleRemove() {
		if (!removeTarget) return;
		await removeAdmin(removeTarget.address);
		setRemoveTarget(null);
	}

	function openAddModal() {
		resetAddError();
		setShowAddModal(true);
	}

	function openRemoveDialog(admin: AdminWallet) {
		resetRemoveError();
		setRemoveTarget(admin);
	}

	return (
		<div>
			{/* Başlık + Ekle butonu */}
			<div className="mb-5 flex items-center justify-between">
				<div>
					<h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
						Admin Wallets
					</h2>
					<p className="text-sm text-neutral-500 dark:text-neutral-400">
						Dashboard'a giriş yapma yetkisi olan Ethereum cüzdanları.
						Yalnızca bu listede yer alan adresler SIWE ile oturum açabilir.
					</p>
				</div>
				<button
					type="button"
					onClick={openAddModal}
					className="flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700"
				>
					<svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
						<path d="M10.75 4.75a.75.75 0 00-1.5 0v4.5h-4.5a.75.75 0 000 1.5h4.5v4.5a.75.75 0 001.5 0v-4.5h4.5a.75.75 0 000-1.5h-4.5v-4.5z" />
					</svg>
					Admin Ekle
				</button>
			</div>

			{/* Tablo */}
			<div className="overflow-hidden rounded-lg border border-neutral-500 bg-neutral-100 dark:border-neutral-500 dark:bg-neutral-900">
				{/* Genel hata */}
				{error && (
					<div className="border-b border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
						{error.message}
					</div>
				)}

				<table className="w-full text-sm">
					<thead>
						<tr className="border-b border-neutral-500 bg-neutral-100 dark:border-neutral-500 dark:bg-neutral-900">
							<th className="px-4 py-3 text-left text-xs font-semibold text-neutral-600 dark:text-neutral-400">
								Adres
							</th>
							<th className="px-4 py-3 text-left text-xs font-semibold text-neutral-600 dark:text-neutral-400">
								Etiket
							</th>
							<th className="px-4 py-3 text-left text-xs font-semibold text-neutral-600 dark:text-neutral-400">
								Ekleyen
							</th>
							<th className="px-4 py-3 text-left text-xs font-semibold text-neutral-600 dark:text-neutral-400">
								Tarih
							</th>
							<th className="px-4 py-3 text-right text-xs font-semibold text-neutral-600 dark:text-neutral-400">
								İşlem
							</th>
						</tr>
					</thead>
					<tbody>
						{isLoading ? (
							<tr>
								<td colSpan={5} className="px-4 py-8 text-center text-neutral-500">
									<div className="flex items-center justify-center gap-2">
										<span className="h-4 w-4 animate-spin rounded-full border-2 border-neutral-500 border-t-neutral-600" />
										Yükleniyor…
									</div>
								</td>
							</tr>
						) : admins.length === 0 ? (
							<tr>
								<td colSpan={5} className="px-4 py-8 text-center text-neutral-500">
									Henüz admin yok. "Admin Ekle" butonuyla ilk admini ekleyin.
								</td>
							</tr>
						) : (
							admins.map((admin) => {
								const isSelf =
									currentAdmin &&
									admin.address.toLowerCase() ===
										currentAdmin.address.toLowerCase();

								return (
									<tr
										key={admin.id}
										className="border-b border-neutral-100 last:border-b-0 hover:bg-neutral-200 dark:border-neutral-500 dark:hover:bg-neutral-900/50"
									>
										{/* Adres */}
										<td className="px-4 py-3">
											<div className="flex items-center gap-2">
												<span className="font-mono text-xs text-neutral-600 dark:text-neutral-400">
													{truncateAddress(admin.address)}
												</span>
												{isSelf && (
													<span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
														Sen
													</span>
												)}
											</div>
										</td>
										{/* Etiket */}
										<td className="px-4 py-3 font-medium text-neutral-900 dark:text-neutral-100">
											{admin.label}
										</td>
										{/* Ekleyen */}
										<td className="px-4 py-3 font-mono text-xs text-neutral-500 dark:text-neutral-400">
											{admin.addedBy
												? truncateAddress(admin.addedBy)
												: <span className="italic text-neutral-400 dark:text-neutral-600">bootstrap</span>}
										</td>
										{/* Tarih */}
										<td className="px-4 py-3 text-xs text-neutral-500 dark:text-neutral-400">
											{formatDate(admin.createdAt)}
										</td>
										{/* İşlem */}
										<td className="px-4 py-3 text-right">
											<RemoveButton
												admin={admin}
												currentAddress={currentAdmin?.address ?? null}
												totalAdmins={admins.length}
												onRemove={openRemoveDialog}
											/>
										</td>
									</tr>
								);
							})
						)}
					</tbody>
				</table>

				{admins.length > 0 && (
					<div className="border-t border-neutral-500 px-4 py-2 text-xs text-neutral-500 dark:border-neutral-500 dark:text-neutral-400">
						{admins.length} aktif admin
					</div>
				)}
			</div>

			{/* Güvenlik notu */}
			<div className="mt-4 flex items-start gap-2 rounded-md border border-amber-100 bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/20 dark:text-amber-300">
				<svg className="mt-0.5 h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
					<path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
				</svg>
				<span>
					Bir admin kaldırıldığında mevcut oturumu bir sonraki API isteğinde otomatik
					olarak sonlanır. İşlem geri alınamaz; tekrar eklemek için "Admin Ekle" butonunu kullanın.
				</span>
			</div>

			{/* Add Modal */}
			{showAddModal && (
				<AddAdminModal
					onClose={() => setShowAddModal(false)}
					onSave={handleAdd}
					isSaving={isAdding}
					error={addError}
					onResetError={resetAddError}
				/>
			)}

			{/* Remove Confirm */}
			{removeTarget && (
				<RemoveConfirmDialog
					admin={removeTarget}
					onClose={() => setRemoveTarget(null)}
					onConfirm={handleRemove}
					isRemoving={isRemoving}
					error={removeError}
				/>
			)}
		</div>
	);
}
