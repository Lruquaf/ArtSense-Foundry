# Fragmented Art – Unified Auth Uygulama Planı

**Thirdweb SIWE (Sign-In With Ethereum) + JWT tabanlı merkezi kimlik doğrulama**

**Tarih:** 25 Mart 2026  
**Hedef:** Tüm frontend ve backend auth akışlarını tek standart üzerine taşıyarak `AUDIT_LOG_API_KEY` ve diğer dahili API anahtarlarını ortadan kaldırmak; dinamik admin cüzdan yönetimi eklemek.

---

## 1. Mevcut Durum Analizi

### 1.1 Tüm Auth Mekanizmaları Haritası

```
┌─────────────────────────────────────────────────────────────────────┐
│                        MEVCUT AUTH AKIŞLARI                         │
├──────────────────────┬──────────────────────┬───────────────────────┤
│  Mekanizma           │  Nerede Kullanılır    │  Değiştirilecek mi?   │
├──────────────────────┼──────────────────────┼───────────────────────┤
│ AUDIT_LOG_API_KEY    │ Dashboard→Worker      │ ✅ EVET → JWT          │
│ (static shared key)  │ /api/audit-log        │                       │
│                      │ /api/address-book     │                       │
│                      │ /api/deploy-intents   │                       │
│                      │                       │                       │
│ Kimlik doğrulama YOK │ /api/events           │ ✅ EVET → JWT          │
│                      │ /api/events/backfill  │                       │
│                      │ /api/alerts           │                       │
│                      │ /api/health (detay)   │                       │
│                      │ /api/known-contracts  │                       │
│                      │ SSE streams           │                       │
│                      │ Safe TX proxy         │                       │
│                      │                       │                       │
│ Dashboard kimlik yok │ Tüm sayfalar          │ ✅ EVET → SIWE+JWT     │
├──────────────────────┼──────────────────────┼───────────────────────┤
│ ALCHEMY_*_SIGNING_KEY│ Webhook imza doğrula  │ ❌ HAYIR (Alchemy→Wkr) │
│ (Alchemy→Worker)     │ /api/webhook/*        │ Server-to-server      │
│                      │                       │                       │
│ SAFE_API_KEY (JWT)   │ Safe Global API       │ ❌ HAYIR (Dış servis)  │
│                      │ Safe TX Service proxy │                       │
│                      │                       │                       │
│ ALCHEMY_API_KEY      │ RPC çağrıları         │ ❌ HAYIR (Dış servis)  │
│ ALCHEMY_NOTIFY_TOKEN │ Webhook var yönetimi  │ ❌ HAYIR (Dış servis)  │
│ ETHERSCAN_*_API_KEY  │ Verify + getLogs      │ ❌ HAYIR (Dış servis)  │
└──────────────────────┴──────────────────────┴───────────────────────┘
```

### 1.2 Neden AUDIT_LOG_API_KEY Kötü Bir Pratik?

1. **Statik ortak sır:** Dashboard ve Worker aynı anahtarı biliyor. Sızdığında her ikisi de tehlikeye girer.
2. **Kişisiz:** Hangi admin hangi işlemi yaptı? Bilinmiyor; tüm işlemler aynı key ile geliyor.
3. **Dinamik değil:** Yeni ekip üyesi ekleme/çıkarma için deploy gerekiyor.
4. **Zayıf değer:** Gerçek ortamda `elinde-divit-kalem-katlime-ferman-yazar` gibi tahmin edilebilir değerler atanabilir.
5. **Tek kilit, tek anahtar:** Tüm API'leri koruyan tek bir anahtarın çalınması sistemi tamamen açar.

### 1.3 Değiştirilemeyecek Mekanizmalar ve Nedenleri

| Mekanizma | Neden Değiştirilemez |
|---|---|
| `ALCHEMY_*_SIGNING_KEY` | Alchemy sunucusu payload imzalar; bu Ethereum cüzdanı değil, HMAC-SHA256. Alchemy bu sistemi kendisi belirler. |
| `SAFE_API_KEY` | Safe Global'in kendi API'sine erişim için Safe'in verdiği JWT. Bizim kontrolümüzde değil. |
| `ALCHEMY_API_KEY` | Alchemy RPC erişimi. Thirdweb Client ID de benzer şekilde harici servis kimliği. |
| `ETHERSCAN_*_API_KEY` | Etherscan'ın verify/getLogs API'sine erişim için. |

---

## 2. Hedef Mimari

### 2.1 Temel Prensipler

```
1. Tek kimlik mekanizması: SIWE (EIP-4361) imzası → JWT
2. Admin listesi DB'de saklanır, env var'da değil
3. JWT her iki serviste (dashboard + worker) aynı secret ile doğrulanır
4. Webhook endpoint'leri JWT dışında tutulur (Alchemy server-to-server)
5. Her yetkili işlem hangi admin tarafından yapıldığını kayıt altına alır
6. Session anında iptal edilebilir (admin kaldırıldığında)
```

### 2.2 Yüksek Seviyeli Mimari

```
┌─────────────────────────────────────────────────────────────────────┐
│                         HEDEF MİMARİ                                │
│                                                                     │
│  Browser          Dashboard (Next.js)         Worker (Express)      │
│  ─────────        ──────────────────         ─────────────────      │
│                                                                     │
│  Cüzdan ──SIWE──► /api/auth/challenge                               │
│  imzası  ◄──────  ← SIWE mesajı                                     │
│          ──────►  /api/auth/verify                                  │
│          ◄──────  ← JWT cookie (httpOnly)                           │
│                                                                     │
│  Sayfa   ──────►  middleware.ts                                     │
│  isteği           JWT kontrol                                       │
│                   DB: isActiveAdmin?                                │
│                   ↓ geçerliyse                                      │
│                   Sayfa render                                      │
│                                                                     │
│  API     ──────►  /api/audit-log  ──JWT Bearer──►  Worker           │
│  çağrısı          (BFF Proxy)                      JWT middleware   │
│                                                    DB: isActive?    │
│                                                    ↓ geçerliyse     │
│                                                    İşlem            │
│                                                                     │
│                   /api/webhook/* ────────────────► Worker           │
│  Alchemy ──────►  (doğrudan)                       HMAC verify      │
│  sunucu                                            (değişmez)       │
└─────────────────────────────────────────────────────────────────────┘
```

### 2.3 JWT Tasarımı

```json
// Header
{ "alg": "HS256", "typ": "JWT" }

// Payload
{
  "sub": "0x7dd935c530e0dc017ff5b1110182296f0793f363",  // admin address (lowercase)
  "label": "Yavuz - Signer 1",                          // admin label
  "jti": "550e8400-e29b-41d4-a716-446655440000",        // benzersiz ID (revocation için)
  "iat": 1711360000,
  "exp": 1711360000 + 604800  // 7 gün
}

// Secret: JWT_SECRET env var (64+ hex karakter)
```

### 2.4 Session Revocation Stratejisi

**Problem:** Admin DB'den kaldırıldığında elindeki JWT hâlâ 7 gün geçerli.

**Çözüm: Her istekte DB kontrolü**

Dashboard middleware ve Worker auth middleware, her istekte şunu kontrol eder:
```
JWT geçerli mi? → Evet
DB'de isActiveAdmin(address) → Evet → İzin ver
                             → Hayır → 401, cookie temizle
```

Bu sayede admin kaldırıldığı anda (DB update) sonraki istekte access kesilir.
Dezavantajı: Her istekte 1 DB sorgusu (\~1ms, düşük trafikli admin panel için kabul edilebilir).

**Optimizasyon:** Sonuçu Next.js cache veya kısa süreli in-memory cache (30 saniye) ile önbelleğe al.

---

## 3. Yeni Veritabanı Şeması

Mevcut `schema.prisma`'ya 2 yeni model eklenir.

### 3.1 AdminWallet (Yetkili Admin Cüzdanlar)

```prisma
/// Dashboard ve Worker API'sine erişim yetkisi olan cüzdan adresleri.
/// AUDIT_LOG_API_KEY'in yerini alan dinamik admin listesi.
model AdminWallet {
  id              String    @id @default(uuid())
  address         String    @unique @db.VarChar(42)  // lowercase 0x adres
  label           String    @db.VarChar(100)         // gorunen isim (orn. "Yavuz - Signer 1")
  addedBy         String?   @db.VarChar(42)          // ekleyen admin adresi (bootstrap için null)
  isActive        Boolean   @default(true)
  deactivatedAt   DateTime?
  deactivatedBy   String?   @db.VarChar(42)          // kaldıran admin adresi
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt

  @@index([address, isActive])
  @@map("admin_wallets")
}
```

### 3.2 SiweNonce (SIWE Replay Koruması)

```prisma
/// SIWE login akışında nonce replay saldırısını önlemek için.
/// Her nonce tek kullanımlık ve 5 dakika geçerli.
model SiweNonce {
  id        String   @id @default(uuid())
  address   String   @db.VarChar(42)   // hangi adres için üretildi (lowercase)
  nonce     String   @unique           // rastgele string (16+ karakter)
  expiresAt DateTime                   // üretimden 5 dakika sonra
  usedAt    DateTime?                  // kullanıldıktan sonra işaretlenir (cleanup için)
  createdAt DateTime @default(now())

  @@index([address])
  @@index([expiresAt])
  @@map("siwe_nonces")
}
```

### 3.3 packages/db Yeni Fonksiyonları

`packages/db/src/auth.ts` olarak yeni bir modül eklenir ve `index.ts`'e export edilir:

```typescript
// Admin yönetimi
getActiveAdmins(): Promise<AdminWallet[]>
getAdminByAddress(address: string): Promise<AdminWallet | null>
isActiveAdmin(address: string): Promise<boolean>
addAdminWallet(address, label, addedBy): Promise<AdminWallet>
deactivateAdminWallet(address, deactivatedBy): Promise<AdminWallet>

// Bootstrap
getActiveAdminCount(): Promise<number>

// SIWE nonce yönetimi
createSiweNonce(address: string): Promise<string>     // nonce üret + DB'ye kaydet
consumeSiweNonce(address, nonce): Promise<boolean>    // doğrula + sil (tek kullanım)
cleanExpiredNonces(): Promise<void>                   // cron temizliği
```

---

## 4. Dashboard Auth Akışı – Detaylı

### 4.1 Yeni API Rotaları

```
apps/dashboard/app/api/auth/
├── challenge/route.ts    → GET  – SIWE mesajı üret
├── verify/route.ts       → POST – İmzayı doğrula, JWT cookie set
├── logout/route.ts       → POST – Cookie temizle
├── me/route.ts           → GET  – Mevcut oturumun adres + label bilgisi
└── admins/
    ├── route.ts          → GET (liste), POST (ekle)
    └── [address]/route.ts → DELETE (kaldır)
```

### 4.2 Challenge Endpoint (SIWE Mesajı)

```
GET /api/auth/challenge?address=0x...

İşlem:
1. address parametresini al ve validate et (0x + 40 hex karakter)
2. cryptoRandomBytes(16).toString('hex') ile nonce üret
3. SiweNonce tablosuna ekle (expiresAt = now + 5 dakika)
4. thirdweb/auth generatePayload() ile SIWE mesajı oluştur:
   - domain: process.env.NEXT_PUBLIC_APP_URL
   - uri: process.env.NEXT_PUBLIC_APP_URL
   - chainId: (SAFE_CONFIG.CHAIN_ID)
   - nonce: üretilen nonce
   - expirationTime: 5 dakika

Yanıt: { payload: SiweMessage }
```

### 4.3 Verify Endpoint (JWT Oluştur)

```
POST /api/auth/verify
Body: { payload: SiweMessage, signature: string }

İşlem:
1. thirdweb/auth verifyPayload() ile imzayı doğrula
   → recovered address = payload.address
   → domain, chainId, URI kontrolü
   → expirationTime kontrolü

2. consumeSiweNonce(address, payload.nonce)
   → Nonce DB'de var mı?
   → expiresAt geçmemiş mi?
   → Evet → DB'den sil (tek kullanım garantisi)
   → Hayır → 401

3. isActiveAdmin(address)
   → Evet → devam
   → Hayır → 401 "Bu adres yönetici listesinde değil"

4. jose.SignJWT ile JWT oluştur:
   { sub: address, label: admin.label, jti: randomUUID(), iat, exp: +7d }
   jwt.sign(secret = JWT_SECRET)

5. cookies().set("auth-token", jwt, {
     httpOnly: true, secure: true, sameSite: "lax",
     maxAge: 7 * 24 * 60 * 60, path: "/"
   })

Yanıt: { address, label }
```

### 4.4 Next.js Middleware (Tüm Rotaları Koru)

```typescript
// apps/dashboard/middleware.ts

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  
  // Public rotalar (auth gerektirmez)
  const publicPaths = [
    '/login',
    '/api/auth/challenge',
    '/api/auth/verify',
    '/api/auth/logout',
    '/_next',
    '/favicon.ico',
  ];
  
  if (publicPaths.some(p => pathname.startsWith(p))) {
    return NextResponse.next();
  }
  
  // JWT cookie kontrol
  const token = request.cookies.get('auth-token')?.value;
  if (!token) {
    return NextResponse.redirect(new URL('/login', request.url));
  }
  
  try {
    // JWT imza doğrulama (sadece signature, DB kontrolü yok - performans)
    const { payload } = await jwtVerify(token, jwtSecret);
    
    // Header'a admin bilgisi ekle (route handler'larda kullanılabilir)
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set('x-admin-address', payload.sub as string);
    requestHeaders.set('x-admin-label', payload.label as string);
    
    return NextResponse.next({ request: { headers: requestHeaders } });
  } catch {
    // Geçersiz veya süresi dolmuş JWT
    const response = NextResponse.redirect(new URL('/login', request.url));
    response.cookies.delete('auth-token');
    return response;
  }
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
```

**Önemli:** Middleware yalnızca JWT imzasını doğrular (hızlı, DB yok). DB'deki aktif admin kontrolü:
- Dashboard BFF route handler'larda kritik işlemler için
- Worker'da her istekte

### 4.5 Login Sayfası

```
apps/dashboard/app/login/page.tsx

Bileşenler:
1. "ArtSense Dashboard" başlığı + kısa açıklama
2. Thirdweb <ConnectButton> (mevcut wallets: MetaMask, Coinbase, Rainbow...)
3. Cüzdan bağlandıysa → "Dashboard'a Giriş Yap" butonu
4. Buton tıklandığında:
   a. GET /api/auth/challenge?address={account.address}
   b. account.signMessage(challenge.payload) → signature
   c. POST /api/auth/verify { payload, signature }
   d. Başarıysa → router.push('/dashboard')
   e. Hata → "Bu adres yönetici listesinde değil" mesajı
5. İşlem sırasında loading spinner
```

---

## 5. Worker Auth Akışı – Detaylı

### 5.1 JWT Middleware (Express)

```typescript
// apps/worker/src/middleware/auth.ts

export async function jwtAuthMiddleware(
  req: Request, res: Response, next: NextFunction
): Promise<void> {
  
  // Authorization: Bearer <jwt>
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  
  const token = authHeader.slice(7);
  
  try {
    const { payload } = await jwtVerify(token, jwtSecret);
    const address = payload.sub as string;
    
    // DB'de aktif admin mi? (revocation kontrolü)
    const isAdmin = await isActiveAdmin(address);
    if (!isAdmin) {
      res.status(401).json({ error: 'Admin access revoked' });
      return;
    }
    
    // Request context'e ekle
    (req as AuthenticatedRequest).adminAddress = address;
    (req as AuthenticatedRequest).adminLabel = payload.label as string;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}
```

### 5.2 Hangi Route'lara Uygulanır?

```typescript
// apps/worker/src/server.ts'de değişecek bölüm

// 1. Webhook: DEĞİŞMEZ (Alchemy → Worker, Alchemy signing key)
app.use("/api/webhook", cors({ origin: "*" }), text({ type: "*/*" }), webhookRoutes);

// 2. Health (public versiyon – yalnızca status: ok/degraded):
app.use("/api/health", healthPublicRoutes);
// Health (detaylı – admin only):
app.use("/api/health/detail", jwtAuthMiddleware, healthDetailRoutes);

// 3. Tüm diğer route'lar: JWT zorunlu
app.use("/api/events", jwtAuthMiddleware, json(), eventsRoutes);
app.use("/api/alerts", jwtAuthMiddleware, json(), alertsRoutes);
app.use("/api/audit-log", jwtAuthMiddleware, json(), auditLogRoutes);
app.use("/api/known-contracts", jwtAuthMiddleware, knownContractsRoutes);
app.use("/api/deploy-intents", jwtAuthMiddleware, json(), deployIntentsRoutes);
app.use("/api/address-book", jwtAuthMiddleware, json(), addressBookRoutes);
app.use("/api/artsense-v1", jwtAuthMiddleware, artSenseV1Routes);
```

### 5.3 Worker'dan AUDIT_LOG_API_KEY Kaldırma

```typescript
// KALDIRILANLAR:
// - apps/worker/src/routes/audit-log.ts → AUDIT_LOG_API_KEY middleware
// - apps/worker/src/routes/address-book.ts → AUDIT_LOG_API_KEY middleware
// - apps/worker/src/routes/deploy-intents.ts → AUDIT_LOG_API_KEY middleware
// Bunların tamamı artık jwtAuthMiddleware ile korunuyor
```

---

## 6. Dashboard BFF Proxy Değişiklikleri

Mevcut pattern:
```typescript
// ESKI: x-api-key: AUDIT_LOG_API_KEY
headers.set("x-api-key", AUDIT_LOG_API_KEY);
```

Yeni pattern:
```typescript
// YENİ: Authorization: Bearer <JWT cookie'den alınan token>
const cookieStore = await cookies();
const token = cookieStore.get('auth-token')?.value;
if (!token) {
  return Response.json({ error: 'Not authenticated' }, { status: 401 });
}
headers.set("Authorization", `Bearer ${token}`);
```

**Etkilenen dosyalar:**
- `apps/dashboard/app/api/audit-log/route.ts`
- `apps/dashboard/app/api/audit-log/[id]/route.ts`
- `apps/dashboard/app/api/settings/address-book/route.ts`
- `apps/dashboard/app/api/settings/address-book/[id]/route.ts`
- `apps/dashboard/app/api/deploy-intents/route.ts`

**NOT:** `apps/dashboard/app/api/safe-tx-service/[...path]/route.ts` için JWT geçirme **yapılmaz** — bu dış Safe Global API'ye gider, kendi `SAFE_API_KEY`'i kullanır. Ancak bu route'a middleware ile auth eklenir (sadece authenticated user erişebilir).

---

## 7. Admin Yönetim Sistemi

### 7.1 Bootstrap (İlk Admin)

Hiç admin yokken kimse giriş yapamaz. Bootstrap için iki seçenek:

**Seçenek A (Önerilir): Prisma seed dosyası**
```
pnpm db:seed
```
`packages/db/prisma/seed.ts` → `INITIAL_ADMIN_ADDRESS` env var'dan ilk admini ekler.

**Seçenek B: Otomatik bootstrap**
Worker veya Dashboard startup'ta: `getActiveAdminCount() === 0` ise `INITIAL_ADMIN_ADDRESS` env var'dan ilk admin eklenir. Bu env var'ı sonradan kaldırabilirsiniz (daha dinamik ama potansiyel confusion yaratır).

### 7.2 Admin Yönetim API'si (Worker)

```
GET  /api/auth/admins
  → Aktif admin listesi (address, label, addedBy, createdAt)
  → Auth: jwtAuthMiddleware

POST /api/auth/admins
  Body: { address: string, label: string }
  → İşlemler:
    1. Ethereum adres formatı doğrula (0x + 40 hex)
    2. Zaten aktif mi? → 409 Conflict
    3. addAdminWallet(address, label, req.adminAddress)
  → Auth: jwtAuthMiddleware

DELETE /api/auth/admins/:address
  → İşlemler:
    1. Kendini kaldırmaya çalışıyor mu? → 400
    2. Son admin mı? → 400 (en az 1 aktif admin zorunlu)
    3. deactivateAdminWallet(address, req.adminAddress)
  → Auth: jwtAuthMiddleware
```

### 7.3 Admin Yönetim Dashboard BFF

```
apps/dashboard/app/api/auth/admins/route.ts        → GET, POST
apps/dashboard/app/api/auth/admins/[address]/route.ts → DELETE
```

Bunlar JWT cookie'yi Bearer token olarak worker'a iletir.

### 7.4 Settings Sayfası – "Admin Wallets" Sekmesi

**Mevcut:** `settings/address-book` tek sekme  
**Yeni:** `settings/address-book` + `settings/admin-wallets` (yeni sekme)

```
settings/layout.tsx → settingsTabs dizisine "Admin Wallets" eklenir

settings/admin-wallets/page.tsx
├── Admin listesi tablosu:
│   ┌────────────────────┬────────────────┬───────────────┬─────────┐
│   │ Adres              │ Etiket         │ Ekleyen       │ Tarih   │
│   ├────────────────────┼────────────────┼───────────────┼─────────┤
│   │ 0x7dD9...f363      │ Yavuz – S1     │ (bootstrap)   │ Mart 25 │
│   │ 0xE5E9...49B       │ Signer 2       │ 0x7dD9...     │ Mart 25 │
│   └────────────────────┴────────────────┴───────────────┴─────────┘
│
├── "Admin Ekle" butonu → Modal:
│   - Ethereum adresi alanı (0x doğrulama)
│   - Etiket alanı (zorunlu)
│   - Kaydet butonu
│
└── Her satırda "Kaldır" butonu:
    - Kendisi → devre dışı + tooltip "Kendinizi kaldıramazsınız"
    - Son admin → devre dışı + tooltip "En az 1 admin gerekli"
    - Diğerleri → onay diyalogu → kaldır
```

### 7.5 Admin Yönetim Güvenlik Kuralları

| Kural | Zorlama Yeri |
|---|---|
| Yalnızca aktif admin admin yönetebilir | Worker JWT middleware |
| Kendini kaldıramazsın | Worker DELETE handler |
| Son aktif admin kaldırılamaz | Worker DELETE handler (count kontrolü) |
| Aynı adres iki kez eklenemez | DB unique constraint |
| Adres formatı geçerli olmalı | Worker POST handler |
| Adres ekleme/kaldırma audit log'a yazılır | Worker → AuditLog tablosu |

---

## 8. Oturum Yönetimi ve UX

### 8.1 Oturum Bilgisi (useAuth Hook)

```typescript
// apps/dashboard/lib/hooks/useAuth.ts
// GET /api/auth/me → { address, label, exp }
// Dashboard'un her yerinde mevcut admin bilgisine erişim
// Navigation'da "0x7dD9...f363 (Yavuz – S1)" gösterimi
```

### 8.2 Cüzdan Değişikliği

Kullanıcı MetaMask'ta hesap değiştirirse:
```typescript
// Actions sayfasında zaten var: useActiveAccount()
// Auth için: account address değiştiğinde mevcut session ile yeni adres eşleşmiyor mu?
// → logout + /login yönlendirme
```

### 8.3 Logout

```
Navigation'da "Çıkış Yap" butonu:
→ POST /api/auth/logout
→ Cookie temizle
→ router.push('/login')
```

### 8.4 Oturum Süresi Dolması

JWT süresi dolduğunda (7 gün sonra):
- Middleware → 401 → /login yönlendirme
- Kullanıcı yeniden SIWE imzalaması gerekir

---

## 9. Yeni / Değişen Ortam Değişkenleri

### 9.1 Eklenenler

| Değişken | Nerede | Açıklama |
|---|---|---|
| `JWT_SECRET` | Dashboard + Worker | JWT imzalama/doğrulama gizli anahtarı. `openssl rand -hex 64` ile üret. Her iki servis de aynı değeri kullanır. |
| `INITIAL_ADMIN_ADDRESS` | Worker (yalnızca ilk kurulum) | Bootstrap için ilk admin adresi. Seed sonrası kaldırılabilir. |
| `NEXT_PUBLIC_APP_URL` | Dashboard | SIWE domain kontrolü için (örn. `https://dashboard.artsense.xyz`). |

### 9.2 Kaldırılanlar

| Değişken | Neden Kaldırılıyor |
|---|---|
| `AUDIT_LOG_API_KEY` | JWT ile tamamen değiştiriliyor |
| `NEXT_PUBLIC_SAFE_SIGNER_1/2/3` | Safe signer kontrolü artık DB'den (`AdminWallet`) yapılıyor; NEXT_PUBLIC değil |

**Not:** `NEXT_PUBLIC_SAFE_ADDRESS` kalmaya devam eder — bu Safe multisig işlemleri için hâlâ gerekli.

### 9.3 Değişmeyenler (Listesi)

```
ALCHEMY_ARTSENSE_WEBHOOK_SIGNING_KEY   → Kalır (Alchemy webhook imzası)
ALCHEMY_FACTORY_WEBHOOK_SIGNING_KEY    → Kalır
ALCHEMY_ARTSENSE_V1_WEBHOOK_SIGNING_KEY → Kalır
SAFE_API_KEY                           → Kalır (Safe Global API)
ALCHEMY_API_KEY                        → Kalır (RPC)
NEXT_PUBLIC_ALCHEMY_API_KEY            → Kalır (client RPC)
NEXT_PUBLIC_THIRDWEB_CLIENT_ID         → Kalır (Thirdweb client)
NEXT_PUBLIC_SAFE_ADDRESS               → Kalır (Safe multisig)
ETHERSCAN_*_API_KEY                    → Kalır (verify/getLogs)
DATABASE_URL                           → Kalır
CORS_ORIGIN                            → Kalır
PORT                                   → Kalır
WORKER_NETWORK / CHAIN_ID              → Kalır
WORKER_RPC_URL                         → Kalır
ALCHEMY_NOTIFY_TOKEN                   → Kalır
SLACK_ALERT_WEBHOOK_URL                → Kalır
RESEND_API_KEY / ALERT_EMAIL_*         → Kalır
```

---

## 10. Paket Bağımlılıkları

### 10.1 packages/db

```bash
# Yeni paket gerekmez, sadece schema ve fonksiyon eklemeleri
```

### 10.2 apps/dashboard

```bash
npm install jose
# thirdweb/auth zaten thirdweb v5 içinde mevcut
# Ayrıca: siwe paketi yerine thirdweb/auth kullanacağız
```

### 10.3 apps/worker

```bash
npm install jose
# thirdweb zaten worker/package.json'da mevcut
```

---

## 11. Adım Adım Uygulama Planı

### FAZA 1: Altyapı (packages/db + Prisma)
**Tahmini süre: 2-3 saat**

**Adım 1.1 – Prisma Schema Güncelleme**
```
packages/db/prisma/schema.prisma
→ AdminWallet modeli ekle
→ SiweNonce modeli ekle
```

**Adım 1.2 – Migration Oluştur**
```bash
cd apps/worker
pnpm db:migrate  # prisma migrate dev --name add_auth_tables
```

**Adım 1.3 – DB Fonksiyonları Yaz**
```
packages/db/src/auth.ts
→ Admin CRUD fonksiyonları
→ Nonce fonksiyonları
→ packages/db/src/index.ts'e export ekle
```

**Adım 1.4 – Seed Dosyası**
```
packages/db/prisma/seed.ts
→ INITIAL_ADMIN_ADDRESS env var'dan ilk admin ekle
→ package.json'a seed script ekle
```

---

### FAZA 2: Worker JWT Middleware + Admin API
**Tahmini süre: 3-4 saat**

**Adım 2.1 – JWT Utility**
```
apps/worker/src/lib/jwt.ts
→ verifyJwt(token): Promise<JwtPayload>
→ JWT_SECRET env var doğrulama
```

**Adım 2.2 – Auth Middleware**
```
apps/worker/src/middleware/auth.ts
→ jwtAuthMiddleware(req, res, next)
→ isActiveAdmin DB kontrolü dahil
```

**Adım 2.3 – Admin Routes**
```
apps/worker/src/routes/auth.ts
→ GET  /api/auth/admins
→ POST /api/auth/admins
→ DELETE /api/auth/admins/:address
```

**Adım 2.4 – server.ts Güncelleme**
```
apps/worker/src/server.ts
→ /api/auth/admins route ekle
→ Mevcut route'lara jwtAuthMiddleware ekle
→ AUDIT_LOG_API_KEY middleware'lerini kaldır
→ Webhook route'larına dokunma
```

**Adım 2.5 – Nonce Temizleme Cron**
```
apps/worker/src/index.ts
→ setInterval(cleanExpiredNonces, 10 * 60 * 1000) ekle (10 dakikada bir)
```

---

### FAZA 3: Dashboard Auth API + Middleware
**Tahmini süre: 3-4 saat**

**Adım 3.1 – JWT Utility (Dashboard)**
```
apps/dashboard/lib/auth/jwt.ts
→ verifyJwt(token): Promise<JwtPayload | null>
→ Middleware'de kullanılacak
```

**Adım 3.2 – SIWE Auth API Routes**
```
apps/dashboard/app/api/auth/challenge/route.ts  → GET
apps/dashboard/app/api/auth/verify/route.ts     → POST
apps/dashboard/app/api/auth/logout/route.ts     → POST
apps/dashboard/app/api/auth/me/route.ts         → GET
```

**Adım 3.3 – Admin API Routes (BFF)**
```
apps/dashboard/app/api/auth/admins/route.ts          → GET, POST
apps/dashboard/app/api/auth/admins/[address]/route.ts → DELETE
(Bu route'lar JWT cookie'yi Bearer token olarak worker'a iletir)
```

**Adım 3.4 – Middleware**
```
apps/dashboard/middleware.ts
→ JWT cookie kontrol
→ Public path'leri hariç tut
→ Geçersizse /login yönlendir
```

---

### FAZA 4: Login Sayfası
**Tahmini süre: 2-3 saat**

**Adım 4.1 – Login Page**
```
apps/dashboard/app/login/page.tsx
→ ConnectButton (Thirdweb, mevcut wallets)
→ "Sign In" butonu (cüzdan bağlandıktan sonra aktif)
→ SIWE challenge → sign → verify akışı
→ Hata mesajları (yetkisiz adres, imza reddi, vb.)
```

**Adım 4.2 – Auth Context/Hook**
```
apps/dashboard/lib/hooks/useAuth.ts
→ GET /api/auth/me ile mevcut admin bilgisi
→ logout() fonksiyonu
→ Navigation'da kullanılacak
```

---

### FAZA 5: Dashboard BFF Proxy Güncelleme
**Tahmini süre: 1-2 saat**

**Adım 5.1 – API Key Referanslarını JWT ile Değiştir**
```
Güncellenen dosyalar:
→ app/api/audit-log/route.ts
→ app/api/audit-log/[id]/route.ts
→ app/api/settings/address-book/route.ts
→ app/api/settings/address-book/[id]/route.ts
→ app/api/deploy-intents/route.ts

Her dosyada:
AUDIT_LOG_API_KEY → headers.authorization = "Bearer " + jwt_cookie
```

**Adım 5.2 – Safe TX Service Proxy Auth**
```
app/api/safe-tx-service/[...path]/route.ts
→ SAFE_API_KEY kullanımı DEĞİŞMEZ
→ Ancak: middleware bu route'u da kapsar → yalnızca auth'd kullanıcılar erişir
```

---

### FAZA 6: Admin Wallets Settings Sayfası
**Tahmini süre: 3-4 saat**

**Adım 6.1 – Settings Layout Güncelle**
```
apps/dashboard/app/settings/layout.tsx
→ settingsTabs dizisine "Admin Wallets" ekle:
  { href: "/settings/admin-wallets", label: "Admin Wallets" }
```

**Adım 6.2 – Admin Wallets Sayfası**
```
apps/dashboard/app/settings/admin-wallets/page.tsx
→ useAdminWallets() hook (GET /api/auth/admins)
→ Admin listesi tablosu (address, label, addedBy, tarih)
→ "Admin Ekle" modal (adres + etiket)
→ "Kaldır" butonu + onay diyalogu
→ Kendini kaldırma ve son admin koruma UI mesajları
```

**Adım 6.3 – useAdminWallets Hook**
```
apps/dashboard/lib/hooks/useAdminWallets.ts
→ TanStack Query ile liste yönetimi
→ addAdmin(address, label)
→ removeAdmin(address)
```

---

### FAZA 7: Navigation Güncelleme + UX
**Tahmini süre: 1-2 saat**

**Adım 7.1 – Navigation'a Oturum Gösterimi**
```
apps/dashboard/components/Navigation.tsx
→ useAuth() hook ile mevcut admin bilgisi
→ Sağ üstte: "0x7dD9...f363 • Yavuz S1  [Çıkış]"
→ ConnectButton'u kaldır (login sayfasında zaten var)
→ Cüzdan bağlantısı disconnect edilirse → logout + /login
```

**Adım 7.2 – ChainGuard Entegrasyon**
```
Mevcut <ChainGuard> bileşeni zaten yanlış ağ uyarısı yapıyor
→ Auth ile entegre et: sadece authenticated kullanıcıya göster
```

---

### FAZA 8: Temizlik + Test
**Tahmini süre: 2-3 saat**

**Adım 8.1 – Ortam Değişkeni Temizliği**
```
apps/worker/.env.example
→ AUDIT_LOG_API_KEY satırını kaldır
→ JWT_SECRET, INITIAL_ADMIN_ADDRESS ekle

apps/dashboard/.env.example (eğer varsa) veya .env.local.example
→ AUDIT_LOG_API_KEY satırını kaldır
→ JWT_SECRET, NEXT_PUBLIC_APP_URL ekle
→ NEXT_PUBLIC_SAFE_SIGNER_1/2/3 kaldır

infra/.env.example
→ AUDIT_LOG_API_KEY kaldır
→ JWT_SECRET ekle
→ INITIAL_ADMIN_ADDRESS ekle

infra/docker-compose.yaml
→ AUDIT_LOG_API_KEY kaldır (her iki serviste)
→ JWT_SECRET ekle (her iki servise)
```

**Adım 8.2 – Gereksiz Kod Kaldır**
```
apps/dashboard/lib/safe/config.ts
→ SAFE_CONFIG.SIGNERS → NEXT_PUBLIC_SAFE_SIGNER_* referanslarını kaldır
→ isSafeSigner() → artık DB'den yapılacak → kaldır veya DB'ye yönlendir

apps/worker/src/lib/config.ts
→ getWorkerNetwork() safe signer referansları (varsa) temizle
```

**Adım 8.3 – AUDIT_LOG_API_KEY Kodu Kaldır**
```
apps/worker/src/routes/audit-log.ts    → API key middleware kaldır
apps/worker/src/routes/address-book.ts → API key middleware kaldır
apps/worker/src/routes/deploy-intents.ts → API key middleware kaldır
```

**Adım 8.4 – Nonce Temizleme**
```
packages/db/prisma/schema.prisma'ya eklenmiş index:
@@index([expiresAt]) → Düzenli temizlik için optimize
```

---

## 12. Güvenlik Analizi – Yeni Sistemin Güçlü Yönleri

| Özellik | Eski Sistem | Yeni Sistem |
|---|---|---|
| Frontend auth | Yok | SIWE + JWT, middleware ile tüm rotalar korumalı |
| Backend auth | Statik API key | Kişisel JWT, her istekte DB doğrulama |
| Admin yönetimi | Env var (deploy gerekir) | DB tablosu, canlı güncelleme |
| Session revocation | İmkânsız | Anında (admin deactivate → sonraki istekte kesilir) |
| Kim ne yaptı? | Bilinmiyor | Her JWT'de `sub` (admin address) + audit log |
| Timing attack | safeEqual uzunluk sızıyor | JWT doğrulama sabit zamanlı (jose dahili) |
| Replay saldırısı | - | SIWE nonce tek kullanımlık, 5 dk TTL |
| Phishing | - | SIWE mesajı domain + URI içerir; farklı domain imzalanmaz |

---

## 13. Güvenlik Analizi – Yeni Sistemin Zayıf Yönleri ve Hafifletme

| Zafiyet | Risk | Hafifletme |
|---|---|---|
| JWT_SECRET sızarsa | Tüm session'lar taklit edilebilir | Vault kullanımı; rotasyon mekanizması; ayrıca DB kontrolü saldırganı durdurur (adminlerde değil) |
| Cookie çalınırsa (XSS) | Session hijack | httpOnly=true → JS erişimi yok; CSP ile XSS önleme |
| Cookie çalınırsa (network) | Session hijack | Secure=true → yalnızca HTTPS; HSTS |
| 7 günlük uzun TTL | Çalınan JWT uzun süre geçerli | Her istekte isActiveAdmin() DB kontrolü sayesinde deactivate anında keser |
| Admin bootstrap güvensizliği | INITIAL_ADMIN_ADDRESS ortamda kalırsa | Seed sonrası env var'ı sil; worker başlarken "bootstrap kullanıldı, kaldır" uyarısı ver |
| Wallet "bağlı" ama imza yok | Kullanıcı cüzdanı açık bırakırsa oturumu taklit edemez | Sunucu JWT'yi doğrular; cüzdan bağlantısı ≠ oturum açık |

---

## 14. Audit Bulgularına Etkisi (Karşılaştırma)

| Bulgu | Önceki Durum | Bu Plan Sonrası |
|---|---|---|
| E-01 Dashboard auth yok | 🔴 Kritik | ✅ Tamamen çözülür |
| BUL-001 .env'de gerçek key | 🔴 Kritik | Kısmen çözülür (AUDIT_LOG_API_KEY kaldırılır, diğerleri kalır) |
| BUL-002 Açık yazma endpoint'leri | 🔴 Kritik | ✅ Tamamen çözülür (tüm endpoint'ler JWT ile korumalı) |
| BUL-003 Safe TX proxy korumasız | 🔴 Kritik | ✅ Tamamen çözülür (middleware kapsar) |
| BUL-007 Ngrok herkes açık | 🔴 Kritik | ✅ Tamamen çözülür (login zorunlu) |
| BUL-008 Health detay ifşası | 🟠 Yüksek | ✅ Tamamen çözülür (/health/detail JWT gerektirir) |
| BUL-010 SSE herkese açık | 🟠 Yüksek | ✅ Tamamen çözülür (JWT middleware SSE'yi kapsar) |
| BUL-013 safeEqual timing leak | 🟡 Orta | ✅ Tamamen çözülür (JWT → jose, dahili timing-safe) |
| GİZ-002 Signer adresleri NEXT_PUBLIC | 🟠 Yüksek | ✅ Çözülür (NEXT_PUBLIC_SAFE_SIGNER_* kaldırılır) |
| **Çözülmeyenler** | | |
| BUL-004 DB portu açık | 🔴 Kritik | ❌ Infrastructure (docker-compose değişikliği) |
| BUL-005 HTTPS/güvenlik headers | 🔴 Kritik | ❌ next.config.js + hosting değişikliği |
| BUL-006 Webhook timing-safe | 🔴 Kritik | ❌ webhook.ts kod değişikliği |
| BUL-012 Verbose logging | 🟠 Yüksek | ❌ webhook.ts kod değişikliği |

---

## 15. Toplam Değerlendirme

### Bu Plan Neyi Kapsıyor?

Bu plan, projenin tüm **dahili** kimlik ve yetkilendirme mekanizmasını tek bir standarda oturtmaktadır:

```
Tek kimlik standardı:  Ethereum cüzdan sahibi = SIWE imzası = JWT oturumu
Tek admin listesi:     AdminWallet tablosu (DB)
Tek sır:               JWT_SECRET (iki servis arasında paylaşılır)
Değişmeyen dışsal:     Alchemy, Safe, Etherscan (harici servisler)
```

### Geliştirici Deneyimi Değişikliği

**Eskiden:**
```bash
# .env.local'de:
AUDIT_LOG_API_KEY=elinde-divit-kalem-...
NEXT_PUBLIC_SAFE_SIGNER_1=0x7dD9...
NEXT_PUBLIC_SAFE_SIGNER_2=0xE5E9...
NEXT_PUBLIC_SAFE_SIGNER_3=0xa686...
```

**Sonradan:**
```bash
# .env.local'de sadece:
JWT_SECRET=64-karakter-random-hex

# İlk kurulumda bir kez:
INITIAL_ADMIN_ADDRESS=0x7dD9...  # seed sonrası kaldır

# Geri kalanı DB'de (settings/admin-wallets sayfasından yönetilir)
```

### Uygulama Süresi

| Faz | Süre |
|---|---|
| Faz 1: DB altyapısı | 2-3 saat |
| Faz 2: Worker JWT + admin API | 3-4 saat |
| Faz 3: Dashboard auth API + middleware | 3-4 saat |
| Faz 4: Login sayfası | 2-3 saat |
| Faz 5: BFF proxy güncelleme | 1-2 saat |
| Faz 6: Admin Wallets settings | 3-4 saat |
| Faz 7: Navigation UX | 1-2 saat |
| Faz 8: Temizlik + test | 2-3 saat |
| **TOPLAM** | **~17-25 saat** |

---

*Bu plan, projenin mevcut bağımlılıklarını (thirdweb v5, jose uyumluluğu, Prisma, PostgreSQL) temel alarak hazırlanmıştır. Dış servislere (Alchemy, Safe, Etherscan) ait yapılandırmalara dokunulmamıştır.*
