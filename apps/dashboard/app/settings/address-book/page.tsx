"use client";

import { useState } from "react";
import { useAddressBook, type AddressBookEntry, type CreateAddressBookInput } from "@/lib/hooks/useAddressBook";
import { logSettingsAction } from "@/lib/api";
import { SAFE_CONFIG } from "@/lib/safe/config";

const CATEGORY_OPTIONS = ["signer", "wallet", "contract", "team"];

function isValidEthAddress(addr: string): boolean {
	return /^0x[0-9a-fA-F]{40}$/.test(addr.trim());
}

// ——————————————————————————————————————————
// AddressModal: hem Create hem Edit
// ——————————————————————————————————————————
interface AddressModalProps {
	initial?: AddressBookEntry | null;
	onClose: () => void;
	onSave: (input: CreateAddressBookInput) => Promise<void>;
	isSaving: boolean;
	error?: Error | null;
}

function AddressModal({ initial, onClose, onSave, isSaving, error }: AddressModalProps) {
	const [address, setAddress] = useState(initial?.address ?? "");
	const [name, setName] = useState(initial?.name ?? "");
	const [category, setCategory] = useState(initial?.category ?? "");
	const [note, setNote] = useState(initial?.note ?? "");
	const [validationError, setValidationError] = useState<string | null>(null);

	const isEdit = !!initial;

	async function handleSubmit(e: React.FormEvent) {
		e.preventDefault();
		setValidationError(null);

		if (!isEdit && !isValidEthAddress(address)) {
			setValidationError("Geçerli bir Ethereum adresi girin (0x...)");
			return;
		}
		if (!name.trim()) {
			setValidationError("İsim boş olamaz");
			return;
		}
		if (name.trim().length > 100) {
			setValidationError("İsim en fazla 100 karakter olabilir");
			return;
		}

		await onSave({
			address: address.trim(),
			name: name.trim(),
			category: category.trim() || null,
			note: note.trim() || null,
		});
	}

	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
			<div className="w-full max-w-md rounded-xl border border-neutral-500 bg-neutral-100 shadow-xl dark:border-neutral-500 dark:bg-neutral-900">
				<div className="flex items-center justify-between border-b border-neutral-500 px-5 py-4 dark:border-neutral-500">
					<h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
						{isEdit ? "Adresi Düzenle" : "Adres Ekle"}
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
				<form onSubmit={handleSubmit} className="space-y-4 px-5 py-5">
					<div>
						<label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-400">
							Adres <span className="text-red-500">*</span>
						</label>
						<input
							type="text"
							value={address}
							onChange={(e) => setAddress(e.target.value)}
							disabled={isEdit}
							placeholder="0x..."
							className="w-full rounded-md border border-neutral-500 bg-neutral-100 px-3 py-2 font-mono text-sm text-neutral-900 placeholder-neutral-400 focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:bg-neutral-50 disabled:text-neutral-500 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100 dark:disabled:bg-neutral-800/60"
						/>
					</div>
					<div>
						<label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-400">
							İsim / Etiket <span className="text-red-500">*</span>
						</label>
						<input
							type="text"
							value={name}
							onChange={(e) => setName(e.target.value)}
							placeholder="Örn. Yavuz (Signer 1)"
							maxLength={100}
							className="w-full rounded-md border border-neutral-500 bg-neutral-100 px-3 py-2 text-sm text-neutral-900 placeholder-neutral-400 focus:border-blue-500 focus:outline-none dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100"
						/>
					</div>
					<div>
						<label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-400">
							Kategori
						</label>
						<select
							value={category}
							onChange={(e) => setCategory(e.target.value)}
							className="w-full rounded-md border border-neutral-500 bg-neutral-100 px-3 py-2 text-sm text-neutral-900 focus:border-blue-500 focus:outline-none dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100"
						>
							<option value="">— Seçiniz —</option>
							{CATEGORY_OPTIONS.map((c) => (
								<option key={c} value={c}>
									{c}
								</option>
							))}
						</select>
					</div>
					<div>
						<label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-400">
							Not
						</label>
						<textarea
							value={note}
							onChange={(e) => setNote(e.target.value)}
							rows={2}
							placeholder="Opsiyonel açıklama..."
							className="w-full resize-none rounded-md border border-neutral-500 bg-neutral-100 px-3 py-2 text-sm text-neutral-900 placeholder-neutral-400 focus:border-blue-500 focus:outline-none dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100"
						/>
					</div>

					{(validationError || error) && (
						<p className="text-sm text-red-600 dark:text-red-400">
							{validationError ?? error?.message}
						</p>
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
							{isSaving ? "Kaydediliyor…" : "Kaydet"}
						</button>
					</div>
				</form>
			</div>
		</div>
	);
}

// ——————————————————————————————————————————
// DeleteConfirmDialog
// ——————————————————————————————————————————
interface DeleteConfirmProps {
	entry: AddressBookEntry;
	onClose: () => void;
	onConfirm: () => Promise<void>;
	isDeleting: boolean;
}

function DeleteConfirmDialog({ entry, onClose, onConfirm, isDeleting }: DeleteConfirmProps) {
	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
			<div className="w-full max-w-sm rounded-xl border border-neutral-500 bg-neutral-100 shadow-xl dark:border-neutral-500 dark:bg-neutral-900">
				<div className="px-5 py-5">
					<h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
						Kaydı Sil
					</h2>
					<p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
						<span className="font-medium text-neutral-900 dark:text-neutral-100">{entry.name}</span>
						{" "}adresli kaydı silmek istediğinizden emin misiniz? Bu işlem geri alınamaz.
					</p>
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
							disabled={isDeleting}
							className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60"
						>
							{isDeleting ? "Siliniyor…" : "Sil"}
						</button>
					</div>
				</div>
			</div>
		</div>
	);
}

// ——————————————————————————————————————————
// CategoryBadge
// ——————————————————————————————————————————
const categoryColors: Record<string, string> = {
	signer: "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300",
	wallet: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300",
	contract: "bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300",
	team: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
};

function CategoryBadge({ category }: { category: string | null }) {
	if (!category) return <span className="text-neutral-400 dark:text-neutral-500">—</span>;
	const color = categoryColors[category] ?? "bg-neutral-100 text-neutral-600 dark:bg-neutral-900 dark:text-neutral-400";
	return (
		<span className={`rounded px-1.5 py-0.5 text-xs font-medium ${color}`}>{category}</span>
	);
}

// ——————————————————————————————————————————
// Main Page
// ——————————————————————————————————————————
export default function AddressBookPage() {
	const {
		entries,
		isLoading,
		error,
		create,
		update,
		remove,
		isCreating,
		isUpdating,
		isDeleting,
		createError,
		updateError,
	} = useAddressBook();

	const [showAddModal, setShowAddModal] = useState(false);
	const [editEntry, setEditEntry] = useState<AddressBookEntry | null>(null);
	const [deleteEntry, setDeleteEntry] = useState<AddressBookEntry | null>(null);
	const [search, setSearch] = useState("");
	const [categoryFilter, setCategoryFilter] = useState("");

	// Env'deki signer'ları import etme
	const envSigners = SAFE_CONFIG.SIGNERS;
	const existingAddresses = new Set(entries.map((e) => e.address.toLowerCase()));
	const importableSigners = envSigners.filter(
		(s) => !existingAddresses.has(s.toLowerCase()),
	);

	async function handleCreate(input: CreateAddressBookInput) {
		await create(input);
		await logSettingsAction({
			action: "address_book.create",
			description: `Address Book: "${input.name}" eklendi (${input.address.slice(0, 10)}…)`,
			params: { address: input.address, name: input.name, category: input.category },
		});
		setShowAddModal(false);
	}

	async function handleUpdate(entry: AddressBookEntry, input: CreateAddressBookInput) {
		await update(entry.id, {
			name: input.name,
			category: input.category,
			note: input.note,
		});
		await logSettingsAction({
			action: "address_book.update",
			description: `Address Book: "${entry.name}" → "${input.name}" güncellendi`,
			params: { id: entry.id, address: entry.address, changes: input },
		});
		setEditEntry(null);
	}

	async function handleDelete(entry: AddressBookEntry) {
		await remove(entry.id);
		await logSettingsAction({
			action: "address_book.delete",
			description: `Address Book: "${entry.name}" (${entry.address.slice(0, 10)}…) silindi`,
			params: { id: entry.id, address: entry.address, name: entry.name },
		});
		setDeleteEntry(null);
	}

	async function handleImportSigners() {
		let imported = 0;
		for (const signer of importableSigners) {
			const idx = envSigners.indexOf(signer) + 1;
			await create({
				address: signer,
				name: `Signer ${idx}`,
				category: "signer",
			});
			imported++;
		}
		if (imported > 0) {
			await logSettingsAction({
				action: "address_book.import",
				description: `Address Book: ${imported} env signer'ı içe aktarıldı`,
				params: { count: imported, addresses: importableSigners },
			});
		}
	}

	const filtered = entries.filter((e) => {
		const matchSearch =
			!search ||
			e.name.toLowerCase().includes(search.toLowerCase()) ||
			e.address.toLowerCase().includes(search.toLowerCase());
		const matchCategory = !categoryFilter || e.category === categoryFilter;
		return matchSearch && matchCategory;
	});

	const allCategories = [...new Set(entries.map((e) => e.category).filter(Boolean))] as string[];

	return (
		<div>
			<div className="mb-5 flex items-center justify-between">
				<div>
					<h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
						Address Book
					</h2>
					<p className="text-sm text-neutral-500 dark:text-neutral-400">
						Adres → isim/etiket eşleştirmeleri. Tüm arayüzde adresler yerine bu isimler görünür.
					</p>
				</div>
				<button
					type="button"
					onClick={() => setShowAddModal(true)}
					className="flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700"
				>
					<svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
						<path d="M10.75 4.75a.75.75 0 00-1.5 0v4.5h-4.5a.75.75 0 000 1.5h4.5v4.5a.75.75 0 001.5 0v-4.5h4.5a.75.75 0 000-1.5h-4.5v-4.5z" />
					</svg>
					Adres Ekle
				</button>
			</div>

			{/* Import signers */}
			{importableSigners.length > 0 && (
				<div className="mb-4 flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-800 dark:bg-amber-950/30">
					<svg className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
						<path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
					</svg>
					<div className="flex-1 text-sm text-amber-800 dark:text-amber-200">
						{importableSigners.length} env signer adresi henüz address book'ta yok.
					</div>
					<button
						type="button"
						onClick={handleImportSigners}
						className="rounded bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800 hover:bg-amber-200 dark:bg-amber-900/50 dark:text-amber-200 dark:hover:bg-amber-900"
					>
						Signer'ları İçe Aktar
					</button>
				</div>
			)}

			{/* Filters */}
			<div className="mb-4 flex flex-wrap gap-3">
				<input
					type="text"
					value={search}
					onChange={(e) => setSearch(e.target.value)}
					placeholder="İsim veya adres ara…"
					className="rounded-md border border-neutral-500 bg-neutral-100 px-3 py-2 text-sm text-neutral-900 placeholder-neutral-400 focus:border-blue-500 focus:outline-none dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-100"
				/>
				{allCategories.length > 0 && (
					<select
						value={categoryFilter}
						onChange={(e) => setCategoryFilter(e.target.value)}
						className="rounded-md border border-neutral-500 bg-neutral-100 px-3 py-2 text-sm text-neutral-900 focus:border-blue-500 focus:outline-none dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-100"
					>
						<option value="">Tüm kategoriler</option>
						{allCategories.map((c) => (
							<option key={c} value={c}>{c}</option>
						))}
					</select>
				)}
			</div>

			{/* Table */}
			<div className="overflow-hidden rounded-lg border border-neutral-500 bg-neutral-100 dark:border-neutral-500 dark:bg-neutral-900">
				{error && (
					<div className="border-b border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
						{error.message}
					</div>
				)}
				<table className="w-full text-sm">
					<thead>
						<tr className="border-b border-neutral-500 bg-neutral-100 dark:border-neutral-500 dark:bg-neutral-900">
							<th className="px-4 py-3 text-left text-xs font-semibold text-neutral-600 dark:text-neutral-400">
								İsim
							</th>
							<th className="px-4 py-3 text-left text-xs font-semibold text-neutral-600 dark:text-neutral-400">
								Adres
							</th>
							<th className="px-4 py-3 text-left text-xs font-semibold text-neutral-600 dark:text-neutral-400">
								Kategori
							</th>
							<th className="px-4 py-3 text-left text-xs font-semibold text-neutral-600 dark:text-neutral-400">
								Not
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
									Yükleniyor…
								</td>
							</tr>
						) : filtered.length === 0 ? (
							<tr>
								<td colSpan={5} className="px-4 py-8 text-center text-neutral-500">
									{entries.length === 0
										? "Henüz kayıt yok. Sağ üstten adres ekleyebilirsiniz."
										: "Arama kriteriyle eşleşen kayıt bulunamadı."}
								</td>
							</tr>
						) : (
							filtered.map((entry) => (
								<tr
									key={entry.id}
									className="border-b border-neutral-100 last:border-b-0 hover:bg-neutral-200 dark:border-neutral-500 dark:hover:bg-neutral-900/50"
								>
									<td className="px-4 py-3 font-medium text-neutral-900 dark:text-neutral-100">
										{entry.name}
									</td>
									<td className="px-4 py-3 font-mono text-xs text-neutral-600 dark:text-neutral-400">
										{entry.address}
									</td>
									<td className="px-4 py-3">
										<CategoryBadge category={entry.category} />
									</td>
									<td className="max-w-[180px] truncate px-4 py-3 text-neutral-500 dark:text-neutral-400">
										{entry.note ? (
											<span title={entry.note}>
												{entry.note.length > 40
													? `${entry.note.slice(0, 40)}…`
													: entry.note}
											</span>
										) : (
											"—"
										)}
									</td>
									<td className="px-4 py-3 text-right">
										<div className="flex justify-end gap-2">
											<button
												type="button"
												onClick={() => setEditEntry(entry)}
												className="rounded border border-neutral-500 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-200 dark:border-neutral-500 dark:text-neutral-300 dark:hover:bg-neutral-700"
											>
												Düzenle
											</button>
											<button
												type="button"
												onClick={() => setDeleteEntry(entry)}
												className="rounded border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-950/40"
											>
												Sil
											</button>
										</div>
									</td>
								</tr>
							))
						)}
					</tbody>
				</table>
				{filtered.length > 0 && (
					<div className="border-t border-neutral-500 px-4 py-2 text-xs text-neutral-500 dark:border-neutral-500 dark:text-neutral-400">
						{filtered.length} kayıt{entries.length !== filtered.length ? ` (toplam ${entries.length})` : ""}
					</div>
				)}
			</div>

			{/* Add Modal */}
			{showAddModal && (
				<AddressModal
					onClose={() => setShowAddModal(false)}
					onSave={handleCreate}
					isSaving={isCreating}
					error={createError}
				/>
			)}

			{/* Edit Modal */}
			{editEntry && (
				<AddressModal
					initial={editEntry}
					onClose={() => setEditEntry(null)}
					onSave={(input) => handleUpdate(editEntry, input)}
					isSaving={isUpdating}
					error={updateError}
				/>
			)}

			{/* Delete Confirm */}
			{deleteEntry && (
				<DeleteConfirmDialog
					entry={deleteEntry}
					onClose={() => setDeleteEntry(null)}
					onConfirm={() => handleDelete(deleteEntry)}
					isDeleting={isDeleting}
				/>
			)}
		</div>
	);
}
