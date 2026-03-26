"use client";

/**
 * useAdminWallets – Admin cüzdan listesini yönetir.
 *
 * GET /api/auth/admins  → liste çek
 * POST /api/auth/admins → admin ekle
 * DELETE /api/auth/admins/:address → admin kaldır
 *
 * TanStack Query cache: 30 saniye. Her mutasyon sonrası invalidate edilir.
 */

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";

// ─── Tipler ──────────────────────────────────────────────────────────────────

export interface AdminWallet {
  id: string;
  address: string;
  label: string;
  addedBy: string | null;
  createdAt: string;
}

// ─── Query Key ───────────────────────────────────────────────────────────────

export const ADMIN_WALLETS_QUERY_KEY = ["admin-wallets"] as const;

// ─── API Fonksiyonları ────────────────────────────────────────────────────────

async function fetchAdminWallets(): Promise<AdminWallet[]> {
  const res = await fetch("/api/auth/admins", { cache: "no-store" });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(
      (data as { error?: string }).error ??
        `Admin listesi alınamadı: ${res.status}`,
    );
  }
  const data = await res.json();
  return (data.admins ?? []) as AdminWallet[];
}

async function apiAddAdmin(params: {
  address: string;
  label: string;
}): Promise<AdminWallet> {
  const res = await fetch("/api/auth/admins", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok)
    throw new Error(data.error ?? "Admin eklenemedi");
  return data.admin as AdminWallet;
}

async function apiRemoveAdmin(address: string): Promise<void> {
  const res = await fetch(
    `/api/auth/admins/${encodeURIComponent(address)}`,
    { method: "DELETE" },
  );
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(
      (data as { error?: string }).error ?? "Admin kaldırılamadı",
    );
  }
}

// ─── Hook ────────────────────────────────────────────────────────────────────

export function useAdminWallets() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ADMIN_WALLETS_QUERY_KEY,
    queryFn: fetchAdminWallets,
    staleTime: 30_000,
    retry: 1,
  });

  const addMutation = useMutation({
    mutationFn: apiAddAdmin,
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ADMIN_WALLETS_QUERY_KEY }),
  });

  const removeMutation = useMutation({
    mutationFn: apiRemoveAdmin,
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ADMIN_WALLETS_QUERY_KEY }),
  });

  return {
    admins: query.data ?? [],
    isLoading: query.isLoading,
    error: query.error,
    // Mutations
    addAdmin: (address: string, label: string) =>
      addMutation.mutateAsync({ address, label }),
    removeAdmin: (address: string) => removeMutation.mutateAsync(address),
    isAdding: addMutation.isPending,
    isRemoving: removeMutation.isPending,
    addError: addMutation.error,
    removeError: removeMutation.error,
    // Reset error state
    resetAddError: () => addMutation.reset(),
    resetRemoveError: () => removeMutation.reset(),
  };
}
