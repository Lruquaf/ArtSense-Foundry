"use client";

/**
 * useAuth – Mevcut oturum bilgisini yönetir.
 *
 * GET /api/auth/me ile admin bilgisini çeker (30 saniyelik cache).
 * logout() çağrıldığında POST /api/auth/logout → /login yönlendirme.
 * Thirdweb cüzdan adresi oturumdaki adresle eşleşmiyorsa otomatik logout.
 */

import { useCallback, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useActiveAccount } from "thirdweb/react";

export interface AuthAdmin {
  address: string;
  label: string;
  exp: number;
}

export const AUTH_ME_QUERY_KEY = ["auth", "me"] as const;

async function fetchAuthMe(): Promise<AuthAdmin | null> {
  const res = await fetch("/api/auth/me", { cache: "no-store" });
  if (res.status === 401) return null;
  if (!res.ok) throw new Error("Auth kontrolü başarısız");
  return res.json() as Promise<AuthAdmin>;
}

export function useAuth() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const walletAccount = useActiveAccount();

  const {
    data: admin,
    isLoading,
    error,
  } = useQuery<AuthAdmin | null>({
    queryKey: AUTH_ME_QUERY_KEY,
    queryFn: fetchAuthMe,
    // 5 dakika stale → gereksiz DB çağrısı azalır
    staleTime: 5 * 60_000,
    // Window focus'ta refetch: false → her sekme geçişinde DB sorgusu tetiklenmez.
    // Kullanıcı aktif olduğunda staleTime dolunca otomatik yenileme yeterli.
    refetchOnWindowFocus: false,
    retry: false,
  });

  const logout = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Cookie temizlenemese bile yönlendir
    }
    queryClient.removeQueries({ queryKey: AUTH_ME_QUERY_KEY });
    router.push("/login");
  }, [queryClient, router]);

  // Thirdweb cüzdan adresi değiştiğinde, mevcut oturum farklı adrese aitse logout yap
  useEffect(() => {
    if (!admin || !walletAccount) return;
    const sessionAddress = admin.address.toLowerCase();
    const walletAddress = walletAccount.address.toLowerCase();
    if (sessionAddress !== walletAddress) {
      logout();
    }
  }, [walletAccount, admin, logout]);

  return {
    admin: admin ?? null,
    isLoading,
    isAuthenticated: !!admin,
    error,
    logout,
  };
}
