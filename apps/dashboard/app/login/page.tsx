"use client";

/**
 * Login Sayfası – SIWE (Sign-In With Ethereum)
 *
 * Akış:
 * 1. Thirdweb ConnectButton ile cüzdan bağla
 * 2. "Dashboard'a Giriş Yap" butonuna tıkla
 * 3. GET /api/auth/challenge?address=... → SIWE mesajı al
 * 4. account.signMessage(message) → imzala
 * 5. POST /api/auth/verify { payload, signature } → JWT cookie set
 * 6. /dashboard'a yönlendir
 */

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ConnectButton, useActiveAccount } from "thirdweb/react";
import { createWallet } from "thirdweb/wallets";
import { client } from "@/lib/client";
import { useTheme } from "@/lib/providers/ThemeProvider";

/** Login: yalnızca MetaMask (injected) — diğer cüzdan/social seçenekleri gösterilmez */
const loginWallets = [createWallet("io.metamask")];

interface SiwePayload {
  message: string;
  expiresAt: string;
}

export default function LoginPage() {
  const searchParams = useSearchParams();
  const account = useActiveAccount();
  const { theme } = useTheme();

  const [prefetchedChallenge, setPrefetchedChallenge] = useState<SiwePayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const didCheckSessionRef = useRef(false);

  const hasConfigError = searchParams.get("config_error") === "1";

  // Zaten oturum açıksa arka planda yönlendir.
  // httpOnly cookie JS tarafından okunamaz; /api/auth/me ile kontrol gerekli.
  // Form hemen gösterilir — redirect gelirse sayfa değişir.
  useEffect(() => {
    if (didCheckSessionRef.current) return;
    didCheckSessionRef.current = true;
    let cancelled = false;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => {
        if (!cancelled && r.ok) {
          const from = searchParams.get("from") ?? "/dashboard";
          window.location.replace(from);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [searchParams]);

  // Cüzdan bağlanır bağlanmaz challenge'i hazırla (imza adımını hızlandırır).
  useEffect(() => {
    const address = account?.address?.toLowerCase();
    if (!address) {
      setPrefetchedChallenge(null);
      return;
    }

    const controller = new AbortController();
    fetch(`/api/auth/challenge?address=${address}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) return;
        const data = await res.json();
        setPrefetchedChallenge((data as { payload?: SiwePayload }).payload ?? null);
      })
      .catch(() => {});

    return () => controller.abort();
  }, [account?.address]);

  const handleSignIn = async () => {
    if (!account) return;
    const address = account.address.toLowerCase();

    setLoading(true);
    setError(null);

    try {
      // 1. Challenge al
      let payload = prefetchedChallenge;
      if (!payload || new Date(payload.expiresAt).getTime() <= Date.now()) {
        const challengeRes = await fetch(`/api/auth/challenge?address=${address}`);
        if (!challengeRes.ok) {
          throw new Error("Challenge alinamadi");
        }
        const data = await challengeRes.json();
        payload = (data as { payload?: SiwePayload }).payload ?? null;
      }
      if (!payload) throw new Error("Challenge alinamadi");

      // 2. Mesajı imzala
      const signature = await account.signMessage({
        message: payload.message,
      });

      // 3. Verify – JWT cookie set edilir
      const verifyRes = await fetch("/api/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ payload, signature }),
      });

      if (!verifyRes.ok) {
        const data = await verifyRes.json().catch(() => ({}));
        throw new Error(
          (data as { error?: string }).error ??
            "Giriş başarısız. Bu adres yönetici listesinde olmayabilir.",
        );
      }

      // 4. Cookie gerçekten yazıldı mı kontrol et.
      // Proxy/cookie policy sorunlarında kullanıcıyı sessizce login sayfasına geri düşürmek yerine
      // anlamlı hata mesajı göstermek için kısa bir /api/auth/me doğrulaması yapıyoruz.
      const meRes = await fetch("/api/auth/me", {
        cache: "no-store",
        credentials: "same-origin",
      });
      if (!meRes.ok) {
        throw new Error(
          "Oturum cookie'si kaydedilemedi. Proxy/HTTPS ve Set-Cookie başlıklarını kontrol edin.",
        );
      }

      // 5. Yönlendir – router.push() Next.js cache'i temizlemez,
      // httpOnly cookie'yi middleware hemen göremez. Tam sayfa navigasyonu gerekli.
      const from = searchParams.get("from") ?? "/dashboard";
      window.location.href = from;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Beklenmeyen bir hata oluştu");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-neutral-100 dark:bg-gray-950 px-4">
      <div className="w-full max-w-sm space-y-8">
        {/* Logo / Başlık */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-neutral-100 border border-neutral-500 dark:bg-white/5 dark:border-white/10 mb-4">
            <span className="text-3xl">🎨</span>
          </div>
          <h1 className="text-2xl font-bold text-neutral-900 dark:text-white tracking-tight">
            ArtSense Dashboard
          </h1>
          <p className="text-sm text-neutral-500 dark:text-gray-400">
            Yönetici cüzdanınızla giriş yapın
          </p>
        </div>

        {/* Sunucu Yapılandırma Hatası */}
        {hasConfigError && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg dark:bg-red-500/10 dark:border-red-500/20">
            <p className="text-xs text-red-700 font-semibold dark:text-red-400">Sunucu Yapılandırma Hatası</p>
            <p className="text-xs text-red-600 mt-1 dark:text-red-400">
              JWT_SECRET env var eksik veya çok kısa. Sunucu loglarını kontrol edin.
            </p>
          </div>
        )}

        {/* Kart */}
        <div className="bg-neutral-100 border border-neutral-500 shadow-sm rounded-2xl p-6 space-y-5 dark:bg-white/5 dark:border-white/10 dark:shadow-none">
          {/* Cüzdan Bağlantısı */}
          <div className="space-y-1">
            <p className="text-xs font-medium text-neutral-500 uppercase tracking-wider dark:text-gray-400">
              1. Cüzdan bağla
            </p>
            <div className="flex justify-center">
              <ConnectButton
                client={client}
                wallets={loginWallets}
                theme={theme}
                connectModal={{ size: "compact", showThirdwebBranding: false }}
              />
            </div>
          </div>

          {/* Giriş Butonu */}
          {account && (
            <div className="space-y-1">
              <p className="text-xs font-medium text-neutral-500 uppercase tracking-wider dark:text-gray-400">
                2. İmzala ve giriş yap
              </p>
              <button
                onClick={handleSignIn}
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-neutral-900 text-white font-semibold rounded-xl hover:bg-neutral-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors text-sm dark:bg-white dark:text-gray-900 dark:hover:bg-gray-100"
              >
                {loading ? (
                  <>
                    <span className="w-4 h-4 border-2 border-neutral-500 border-t-white rounded-full animate-spin dark:border-gray-400 dark:border-t-gray-900" />
                    <span>İmzalanıyor…</span>
                  </>
                ) : (
                  "Dashboard'a Giriş Yap"
                )}
              </button>
            </div>
          )}

          {/* Hata Mesajı */}
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg dark:bg-red-500/10 dark:border-red-500/20">
              <p className="text-xs text-red-700 dark:text-red-400">{error}</p>
            </div>
          )}
        </div>

        {/* Alt Bilgi */}
        <p className="text-center text-xs text-neutral-400 dark:text-gray-600">
          Yalnızca yetkili admin cüzdanları giriş yapabilir.
          <br />
          İmzalama işlemi hiçbir işlem ücreti gerektirmez.
        </p>
      </div>
    </div>
  );
}
