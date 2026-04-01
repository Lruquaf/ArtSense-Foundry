/**
 * Next.js Middleware – JWT Auth Koruması
 *
 * Her sayfada ve API isteğinde çalışır (Edge Runtime).
 *
 * Strateji:
 * - Public path'ler → doğrudan geçir (/login, /api/auth/*, statik dosyalar)
 * - Diğer sayfalar → JWT cookie yok/geçersiz → /login'e yönlendir
 * - API route'ları → JWT cookie yok/geçersiz → 401 JSON
 *
 * Önemli: Middleware yalnızca JWT imzasını doğrular (hızlı, DB yok).
 * DB revocation kontrolü /api/auth/me ve kritik route handler'larda yapılır.
 */

import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";

const AUTH_COOKIE_NAME = "auth-token";

// Public path'ler – auth gerektirmez
const PUBLIC_PAGE_PREFIXES = ["/login"];
const PUBLIC_API_PREFIXES = [
  "/api/auth/challenge",
  "/api/auth/verify",
  "/api/auth/me",
  "/api/auth/logout",
  // Alchemy → dashboard HTTPS; route handler WORKER_API_URL ile worker’a passthrough (JWT yok)
  "/api/webhook",
];

// Statik dosyalar ve Next.js internals – her zaman izin ver
const ALWAYS_ALLOW_PREFIXES = [
  "/_next/",
  "/favicon.ico",
  "/robots.txt",
  "/.well-known/",
];

function isPublicPath(pathname: string): boolean {
  if (ALWAYS_ALLOW_PREFIXES.some((p) => pathname.startsWith(p))) return true;
  if (PUBLIC_PAGE_PREFIXES.some((p) => pathname.startsWith(p))) return true;
  if (PUBLIC_API_PREFIXES.some((p) => pathname.startsWith(p))) return true;
  return false;
}

function isApiPath(pathname: string): boolean {
  return pathname.startsWith("/api/");
}

async function getJwtSecret(): Promise<Uint8Array | null> {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) return null;
  return new TextEncoder().encode(secret);
}

export async function middleware(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;

  // Public path'leri atla
  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const token = request.cookies.get(AUTH_COOKIE_NAME)?.value;

  // Token yoksa → yönlendir veya 401
  if (!token) {
    if (isApiPath(pathname)) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("from", pathname);
    return NextResponse.redirect(loginUrl);
  }

  // JWT imzasını doğrula (DB yok – hızlı)
  const secret = await getJwtSecret();
  if (!secret) {
    // JWT_SECRET yapılandırılmamış – kritik sunucu yapılandırma hatası.
    // Bu durum /dashboard gibi protected sayfaları /login'e yönlendirir ve
    // başarılı giriş sonrası bile loop'a neden olabilir.
    // Çözüm: JWT_SECRET env var'ını en az 32 karakter uzunluğunda ayarlayın.
    // Üretmek için: openssl rand -hex 64
    console.error(
      "[middleware] KRITIK: JWT_SECRET env var eksik veya çok kısa (min 32 karakter). " +
      "Dashboard erişimi engellenecek. Çözüm: openssl rand -hex 64 ile JWT_SECRET üretin.",
    );
    if (isApiPath(pathname)) {
      return NextResponse.json(
        { error: "Server configuration error: JWT_SECRET not configured" },
        { status: 500 },
      );
    }
    // /login?config_error=1 ile yönlendir ki kullanıcı neden loop'ta olduğunu anlasın
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("config_error", "1");
    return NextResponse.redirect(loginUrl);
  }

  try {
    const { payload } = await jwtVerify(token, secret);

    // Admin bilgisini downstream header'lara ekle (route handler'larda kullanılabilir)
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-admin-address", (payload.sub as string) ?? "");
    requestHeaders.set("x-admin-label", (payload.label as string) ?? "");

    return NextResponse.next({
      request: { headers: requestHeaders },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[middleware] JWT doğrulama hatası:", msg, "| path:", pathname);

    const response = isApiPath(pathname)
      ? NextResponse.json(
          { error: "Invalid or expired session" },
          { status: 401 },
        )
      : NextResponse.redirect(new URL("/login", request.url));

    // Geçersiz cookie'yi temizle
    response.cookies.set(AUTH_COOKIE_NAME, "", {
      httpOnly: true,
      maxAge: 0,
      path: "/",
      sameSite: "lax",
    });

    return response;
  }
}

export const config = {
  matcher: [
    /*
     * Şunları hariç tut:
     * - _next/static (static files)
     * - _next/image (image optimization)
     * - favicon.ico
     * Geri kalanları eşleştir
     */
    "/((?!_next/static|_next/image|favicon\\.ico).*)",
  ],
};
