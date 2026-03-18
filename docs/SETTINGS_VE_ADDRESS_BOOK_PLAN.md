# Settings Sayfası ve Address Book — Analiz & İmplementasyon Planı

> Hazırlanma: Mart 2026  
> Kapsam: Address Book, Alchemy Webhook Yönetimi, Safe Wallet Yönetimi, Auth  
> Durum: **Analiz / Planlama** (kod değişikliği yok)

---

## İçindekiler

1. [Mevcut Durum Analizi](#1-mevcut-durum-analizi)
2. [Address Book — Detaylı Analiz ve Plan](#2-address-book--detaylı-analiz-ve-plan)
3. [Alchemy Webhook Yönetimi](#3-alchemy-webhook-yönetimi)
4. [Safe Wallet Yönetimi](#4-safe-wallet-yönetimi)
5. [Authentication](#5-authentication)
6. [Settings Sayfası UI Mimarisi](#6-settings-sayfası-ui-mimarisi)
7. [Genel İmplementasyon Sırası](#7-genel-i̇mplementasyon-sırası)

---

## 1. Mevcut Durum Analizi

### Proje Yapısı

```
apps/
  dashboard/          → Next.js App Router (TypeScript, Tailwind, TanStack Query)
  worker/             → Hono API (event feed, webhook, backfill)
packages/
  contracts/          → ABI'lar
infra/
  .env                → Tüm ortam değişkenleri
```

### Adreslerle İlgili Mevcut Sorunlar

#### 1. Signer'lar Env'den Okunuyor
`apps/dashboard/lib/safe/config.ts`:
```ts
get SIGNERS(): `0x${string}`[] {
  return [
    process.env.NEXT_PUBLIC_SAFE_SIGNER_1,
    process.env.NEXT_PUBLIC_SAFE_SIGNER_2,
    process.env.NEXT_PUBLIC_SAFE_SIGNER_3,
  ].filter(Boolean);
}
```
`SafeProposalCard.tsx`'te signer'lar `shortenAddress(signer)` formatında gösteriliyor —
isim bilgisi yok.

#### 2. `shortenAddress()` Her Yerde Kullanılıyor
Adresi ham (kısaltılmış) gösteren yerler:
| Dosya | Konum | Ne Gösteriliyor |
|---|---|---|
| `SafeProposalCard.tsx` | satır 397 | `SAFE_CONFIG.SIGNERS` listesi |
| `AuditLogTable.tsx` | satır 408–413 | `log.fromAddress` |
| `AuditLogTable.tsx` | satır 10–14 | Genel `shortenAddress` helper |
| `SafeProposalCard.tsx` | satır 15–19 | Genel `shortenAddress` helper |
| `format.ts` | satır 20–24 | Genel `shortenAddress` export |

#### 3. Veritabanı
Mevcut Prisma schema'da tek model var: `Event`. Address book için yeni tablo gerekiyor.

#### 4. Settings Sayfası Yok
`Navigation.tsx`'teki mevcut nav item'lar: Dashboard, Events, Alerts, Actions, Factory, Logs.
Settings hiç yok.

---

## 2. Address Book — Detaylı Analiz ve Plan

### 2.1 Konsept

**Address Book**: `0x adres → isim/etiket` eşleştirmesi.  
Tüm proje genelinde `shortenAddress(addr)` yerine önce address book'a bakılır,
kayıt varsa **isim** gösterilir, yoksa kısaltılmış adres gösterilir.

Kullanım senaryoları:
- Safe signer'ları: `0x7dD9…3363` → `"Yavuz (Signer 1)"`
- Bilinen cüzdanlar: `0xE5E9…49B` → `"Finans Cüzdanı"`
- Harici kontratlar, multisig'ler, vb.

### 2.2 Veritabanı Şeması

`apps/dashboard/prisma/schema.prisma`'ya eklenecek yeni model:

```prisma
model AddressBook {
  id        String   @id @default(cuid())
  address   String   @unique @db.VarChar(42)  // lowercase 0x adres
  name      String   @db.VarChar(100)          // görünen isim
  category  String?  @db.VarChar(50)           // "signer" | "wallet" | "contract" | "team" | null
  note      String?  @db.Text                  // opsiyonel açıklama
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@index([address])
  @@index([category])
  @@map("address_book")
}
```

**Notlar:**
- `address` lowercase tutulur (checksummed adres girişte normalize edilir)
- `category` enum değil string — ileride genişletilebilir
- DB-level `@unique` constraint — aynı adres iki kez kayıt edilemez

### 2.3 API Route Tasarımı

`apps/dashboard/app/api/settings/address-book/` altında:

```
GET    /api/settings/address-book          → tüm kayıtlar
POST   /api/settings/address-book          → yeni kayıt
PATCH  /api/settings/address-book/[id]     → güncelle (name, category, note)
DELETE /api/settings/address-book/[id]     → sil
```

**GET Response:**
```json
{
  "items": [
    {
      "id": "cuid...",
      "address": "0x7dd935c530e0dc017ff5b1110182296f0793f363",
      "name": "Yavuz (Signer 1)",
      "category": "signer",
      "note": null,
      "createdAt": "...",
      "updatedAt": "..."
    }
  ],
  "total": 1
}
```

**POST Body:**
```json
{
  "address": "0x7dD935C530e0Dc017ff5b1110182296f0793f363",
  "name": "Yavuz (Signer 1)",
  "category": "signer",
  "note": "Opsiyonel not"
}
```

**Validasyon:**
- `address`: EIP-55 checksum veya lowercase `0x[0-9a-fA-F]{40}` formatında olmalı
- `name`: 1–100 karakter arası
- `category`: optional, max 50 karakter

### 2.4 Frontend Hook Tasarımı

**`useAddressBook` hook** — `apps/dashboard/lib/hooks/useAddressBook.ts`:

```ts
interface AddressBookEntry {
  id: string;
  address: string;   // lowercase
  name: string;
  category: string | null;
  note: string | null;
}

interface UseAddressBookResult {
  entries: AddressBookEntry[];
  isLoading: boolean;
  error: Error | null;
  resolveAddress: (addr: string, fallback?: "shorten" | "full") => string;
  create: (input: CreateInput) => Promise<void>;
  update: (id: string, input: UpdateInput) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

function useAddressBook(): UseAddressBookResult
```

**`resolveAddress` Fonksiyonu:**
```ts
// Örnek davranış:
resolveAddress("0x7dD935C530e0Dc017ff5b1110182296f0793f363")
// → "Yavuz (Signer 1)"  (kayıt varsa)
// → "0x7dD9…3363"       (kayıt yoksa, varsayılan: shorten)
// → "0x7dD935...f363"   (fallback: "full")
```

**Cache Stratejisi:**
- TanStack Query ile `staleTime: 5 * 60_000` (5 dakika)
- Ekleme/silme/güncelleme sonrası `invalidateQueries`
- Tüm lookup'lar in-memory Map üzerinden O(1)

### 2.5 Proje Genelinde Entegrasyon

Address book kurulduktan sonra güncellenecek yerler:

#### A) `SafeProposalCard.tsx` — Signer Listesi
```tsx
// Mevcut (satır ~382–401):
{SAFE_CONFIG.SIGNERS.map((signer) => (
  <span key={signer}>
    {shortenAddress(signer)} {signed && "✓"}
  </span>
))}

// Sonrası:
{SAFE_CONFIG.SIGNERS.map((signer) => (
  <span key={signer} title={signer}>
    {resolveAddress(signer)} {signed && "✓"}
  </span>
))}
```

#### B) `AuditLogTable.tsx` — `fromAddress` Alanı
```tsx
// Mevcut (satır ~407):
<div className="break-all font-mono text-xs">
  {log.fromAddress}
</div>

// Sonrası:
<div className="font-mono text-xs" title={log.fromAddress}>
  {resolveAddress(log.fromAddress)}
</div>
```

#### C) `format.ts` — `resolveAddress` Global Wrapper
Address book context dışında kullanım için server-safe fallback:
```ts
// Kullanım: sadece client-side component'lerde hook üzerinden
// Diğer yerlerde: shortenAddress() kalmaya devam eder
```

**Entegrasyon Notu:** `resolveAddress` sadece **client component**'lerde (hook aracılığıyla)
kullanılabilir. Server component'lerde adres hâlâ `shortenAddress()` ile kısaltılır;
bu beklenen bir davranış.

### 2.6 Settings UI — Address Book Sekmesi

```
┌─────────────────────────────────────────────────────────────┐
│  Address Book                              [+ Add Address]  │
├─────────────────────────────────────────────────────────────┤
│  Search: [_______________]  Category: [All ▼]               │
├─────────────────────────────────────────────────────────────┤
│  NAME               ADDRESS          CATEGORY   ACTIONS     │
│  ─────────────────────────────────────────────────────────  │
│  Yavuz (Signer 1)   0x7dD9…3363      signer     [Edit][Del] │
│  Finans Cüzdanı     0xE5E9…49B       wallet     [Edit][Del] │
│  Mehmet (Signer 3)  0xa686…898       signer     [Edit][Del] │
└─────────────────────────────────────────────────────────────┘
```

**Add/Edit Modal:**
```
┌──────────────────────────────────┐
│  Add Address                     │
│                                  │
│  Address: [0x________________]   │
│  Name:    [________________]     │
│  Category: [signer ▼]           │
│  Note:    [________________]     │
│                     [Cancel][Save]│
└──────────────────────────────────┘
```

### 2.7 Önceden Yükleme (Seed)

Settings'e girildiğinde mevcut env signer'ları otomatik öneri olarak gösterilebilir:
- `NEXT_PUBLIC_SAFE_SIGNER_1` → `"Signer 1"` (isim önerisi, kullanıcı değiştirebilir)
- Kullanıcı "Import from env" butonuna basarak tek tıkla seed'leyebilir

---

## 3. Alchemy Webhook Yönetimi

### 3.1 Mevcut Durum

Mevcut webhook konfigürasyonu tamamen statik / env-bazlı:
- `ALCHEMY_FACTORY_WEBHOOK_SIGNING_KEY`
- `ALCHEMY_ARTSENSE_WEBHOOK_SIGNING_KEY`
- `ALCHEMY_NOTIFY_TOKEN`
- `ALCHEMY_CUSTOM_WEBHOOK_ID`

Worker'da bu değerler hardcoded okunuyor; UI'dan yönetim yok.

### 3.2 Alchemy Notify API

Alchemy'nin [Notify API](https://docs.alchemy.com/reference/notify-api-quickstart) şu endpoint'leri sunar:

```
GET  /v2/dashboard/webhooks               → webhook listesi
POST /v2/dashboard/webhooks               → yeni webhook oluştur
PUT  /v2/dashboard/webhooks/{webhook_id}  → güncelle (aktif/pasif, addresses)
DEL  /v2/dashboard/webhooks/{webhook_id}  → sil
GET  /v2/dashboard/webhook-addresses      → address filter listesi
POST /v2/dashboard/webhook-addresses      → address ekle
DEL  /v2/dashboard/webhook-addresses      → address çıkar
```

Auth: `X-Alchemy-Token: {ALCHEMY_NOTIFY_TOKEN}` header'ı.

### 3.3 Mimari Karar: Proxy vs Direct

**Seçenek A: Dashboard → Alchemy API (direct)**
- Basit: Next.js server action veya `/api/settings/webhooks` proxy route
- `ALCHEMY_NOTIFY_TOKEN` server-side'da tutulur, frontend'e expose edilmez
- **Önerilen yaklaşım**

**Seçenek B: Worker'a webhook CRUD endpoint'leri eklenir**
- Worker zaten Alchemy ile konuşuyor, mantıklı olabilir
- Daha az Next.js API route

**Karar:** Seçenek A — dashboard'da `/api/settings/webhooks/[...path]` proxy route.
Worker'ı değiştirmek gerekmez.

### 3.4 DB Gerekliliği

Webhook'lar Alchemy tarafında tutulur, local DB'de kaydetmeye gerek yok.
Tek istisnâ: signing key'ler — bunlar Alchemy'den döndürülmüyor (tek seferlik gösteriliyor).
Signing key'lerin **settings page** üzerinden güncellenebilmesi için DB kaydı gerekebilir.

**Alternatif:** Signing key'ler env'de kalır, sadece `ALCHEMY_NOTIFY_TOKEN` ile
webhook CRUD işlemleri yapılır. Signing key güncelleme ihtiyacı olursa ayrıca ele alınır.

### 3.5 Settings UI — Webhooks Sekmesi

```
┌─────────────────────────────────────────────────────────────┐
│  Alchemy Webhooks                       [+ Create Webhook]  │
├─────────────────────────────────────────────────────────────┤
│  ID               TYPE         STATUS    ADDRESSES  ACTIONS │
│  ─────────────────────────────────────────────────────────  │
│  wh_034itlc1…     ADDRESS      ● Active  3          [Edit]  │
│  wh_abc123…       NFT_ACTIVITY ● Active  1          [Edit]  │
└─────────────────────────────────────────────────────────────┘
```

**Edit Modal:**
- Webhook type'ı göster (readonly)
- Network / Chain ID
- Address filter listesi (ekle/çıkar)
- Aktif/pasif toggle
- Signing key: masked gösterim, "Rotate" butonu

### 3.6 İmplementasyon Gereksinimleri

1. Prisma'da değişiklik yok (Alchemy'de tutuluyor)
2. `/api/settings/webhooks/[...path]` → Alchemy Notify API proxy
3. `ALCHEMY_NOTIFY_TOKEN` server env'de kalır
4. `useWebhooks()` hook — React Query ile Alchemy API'si fetch
5. Webhook settings sekmesi UI

---

## 4. Safe Wallet Yönetimi

### 4.1 Mevcut Durum

Safe konfigürasyonu tamamen env-bazlı:
```env
NEXT_PUBLIC_SAFE_ADDRESS=0x6259...
NEXT_PUBLIC_SAFE_SIGNER_1=0x7dD9...
NEXT_PUBLIC_SAFE_SIGNER_2=0xE5E9...
NEXT_PUBLIC_SAFE_SIGNER_3=0xa686...
NEXT_PUBLIC_SAFE_THRESHOLD=2
NEXT_PUBLIC_SAFE_CHAIN_ID=11155111
```

`useSafeMetadata` hook'u Safe Transaction Service API'sinden gerçek owner listesini
çekiyor (K-2 kapsamında zaten var). Yani **gerçek signer listesi** API'den geliyor,
env sadece fallback/önce-yükleme için.

### 4.2 Ne İsteniyor?

1. **Safe wallet adresini** settings'ten değiştirebilmek
2. **Signer listesini** görüntülemek (Safe TX Service'ten çekilen gerçek liste)
3. Signer'lara Address Book'tan isim atamak (önceki feature ile entegre)

### 4.3 Mimari Karar: DB vs Env

**Sorun:** `NEXT_PUBLIC_*` env değişkenleri build-time'da bake ediliyor — runtime'da
değiştirmek Next.js'in restart'ını gerektiriyor.

**Seçenek A: DB'de Safe Config Kaydı**
```prisma
model SafeConfig {
  id          String   @id @default(cuid())
  safeAddress String   @db.VarChar(42)
  chainId     Int
  threshold   Int
  isActive    Boolean  @default(true)
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  @@map("safe_config")
}
```
- Runtime'da değiştirilebilir
- Env ile hibrit: env yoksa DB'den oku, DB yoksa env'den

**Seçenek B: Env Değerleri Kalır, UI Sadece Görüntüler**
- Settings'te Safe adresini ve signer'ları göster (readonly)
- Signer'lara Address Book'tan isim ver
- Değiştirmek isteyince env'i manuel güncelle
- Daha basit, daha az risk

**Öneri:** Faz 4.1 için **Seçenek B** (görüntüleme + Address Book entegrasyonu),
sonraki fazda Seçenek A (DB'de tutma).

### 4.4 Settings UI — Safe Wallet Sekmesi

```
┌─────────────────────────────────────────────────────────────┐
│  Safe Wallet Configuration                                  │
├─────────────────────────────────────────────────────────────┤
│  Safe Address                                               │
│  0x625907d2976c7f237CdF92c514F5F8EcE6A8ccBE  [View on Safe]│
│  Network: Sepolia (11155111)                                │
├─────────────────────────────────────────────────────────────┤
│  Owners & Signers (from Safe TX Service)     Threshold: 2/3 │
│  ─────────────────────────────────────────────────────────  │
│  ● Yavuz (Signer 1)   0x7dD9…3363  [Edit Name]             │
│  ● Finans Cüzdanı     0xE5E9…49B   [Edit Name]             │
│  ● Mehmet (Signer 3)  0xa686…898   [Edit Name]             │
│                                                             │
│  [Edit Name] → Address Book'a ekler/günceller               │
└─────────────────────────────────────────────────────────────┘
```

---

## 5. Authentication

### 5.1 Mevcut Durum

Şu an hiç auth yok — dashboard herkese açık (ya da network-level korumalı).

### 5.2 Seçenekler

#### A) Wallet-Based Auth (Sign-In with Ethereum / SIWE)
- Kullanıcı MetaMask ile imzalar
- Session token verilir (JWT veya cookie)
- Safe signer'lar otomatik "admin" olarak tanınır
- Avantaj: Web3-native, ek password yok
- Dezavantaj: MetaMask zorunlu, ekstra kütüphane gerekiyor

**Stack Seçenekleri:**
- `next-auth` + SIWE adapter (en yaygın)
- Thirdweb Auth (zaten `thirdweb` kullanıyoruz — kolay entegrasyon)
- Iron Session + SIWE (lightweight)

**Thirdweb Auth tercih gerekçesi:** Proje zaten `thirdweb/react` kullanıyor
(`useActiveAccount`, `useActiveWalletChain`). Aynı SDK ile auth eklemek en az
sürtünmeli seçenek.

#### B) Klasik Auth (Email + Password)
- `next-auth` ile credentials provider
- DB'de user tablosu
- 2FA opsiyonel
- Avantaj: Her cihazdan, wallet gerektirmez
- Dezavantaj: Web3 projesine yabancı, password yönetimi

#### C) Hybrid (Wallet OR Password)
- Her ikisini de destekler
- En fazla geliştirme efor

### 5.3 Öneri

**Thirdweb Auth** ile wallet-based SIWE — en az efor, mevcut stack ile uyumlu.

Aşamalar:
1. `@thirdweb-dev/auth` paketi ekle
2. `NEXTAUTH_SECRET` env ekle
3. `/api/auth/[...thirdweb]` route ekle
4. Middleware ile protected routes tanımla
5. Layout'ta auth guard

**Güvenlik notu:** Auth eklenmeden önce **Address Book API** unauthenticated olmamalı.
Bu nedenle auth, settings sayfasıyla birlikte (veya önce) implementasyona alınmalı.

---

## 6. Settings Sayfası UI Mimarisi

### 6.1 Route Yapısı

```
app/
  settings/
    page.tsx              → redirect to /settings/address-book
    layout.tsx            → settings layout (sidebar nav)
    address-book/
      page.tsx            → Address Book CRUD
    webhooks/
      page.tsx            → Alchemy webhook yönetimi
    safe/
      page.tsx            → Safe wallet görüntüleme
    (auth – ileride)
      page.tsx
```

### 6.2 Settings Layout

```
┌─────────────────────────────────────────────────────────────┐
│  Settings                                                   │
├──────────────┬──────────────────────────────────────────────┤
│ Address Book │                                              │
│ Webhooks     │         (selected tab content)               │
│ Safe Wallet  │                                              │
│ Auth (later) │                                              │
└──────────────┴──────────────────────────────────────────────┘
```

Sidebar navigasyonu, mevcut `Navigation.tsx` bar'ından bağımsız bir settings-iç nav.

### 6.3 Navigation'a "Settings" Eklenmesi

`Navigation.tsx`'teki `navItems` dizisine eklenmesi:
```ts
{ href: "/settings", label: "Settings" }
```

---

## 7. Genel İmplementasyon Sırası

### Faz 1 — Address Book (Öncelikli)

**Adım 1: DB Migrasyonu**
- `address_book` tablosu Prisma schema'ya eklenir
- Migration çalıştırılır

**Adım 2: API Routes**
- `GET/POST /api/settings/address-book`
- `PATCH/DELETE /api/settings/address-book/[id]`
- Input validasyonu (adres formatı, name uzunluğu)
- Adres normalize: lowercase + EIP-55 checksum kontrolü

**Adım 3: Frontend Hook**
- `useAddressBook()` — TanStack Query
- `resolveAddress(addr)` utility fonksiyonu
- Cache: 5 dakika stale time

**Adım 4: Settings Sayfası**
- `/settings` route + layout
- `/settings/address-book` page
- CRUD UI (tablo, modal, form validasyonu)
- "Import from env" — env signer'larını seed'le
- Navigation'a "Settings" linki ekle

**Adım 5: Entegrasyon**
- `SafeProposalCard.tsx` signer listesi
- `AuditLogTable.tsx` fromAddress alanı
- (Gerekirse diğer bileşenler)

### Faz 2 — Alchemy Webhook Yönetimi

**Adım 1:** `/api/settings/webhooks/[...path]` proxy route
**Adım 2:** `useWebhooks()` hook
**Adım 3:** `/settings/webhooks` page UI

### Faz 3 — Safe Wallet Settings

**Adım 1:** `/settings/safe` page — readonly görüntüleme
**Adım 2:** Signer'lar için "Edit Name" → Address Book entegrasyonu
**Adım 3:** (İleride) DB'de SafeConfig kaydı ile runtime güncelleme

### Faz 4 — Authentication

**Adım 1:** Thirdweb Auth paket kurulumu
**Adım 2:** Auth API route + middleware
**Adım 3:** Protected routes
**Adım 4:** Login sayfası

---

## Ek: Teknik Kararlar Özeti

| Konu | Karar | Gerekçe |
|---|---|---|
| Address Book storage | PostgreSQL (Prisma) | Zaten var, tutarlı |
| Address normalization | lowercase + checksum kontrol | EIP-55 uyumlu |
| Webhook storage | Alchemy tarafında, local DB yok | Tek kaynak |
| Safe config (kısa vade) | Env kalır, UI readonly | Az risk, yeterli |
| Safe config (uzun vade) | DB SafeConfig tablosu | Runtime değişiklik |
| Auth (ilk versiyon) | Thirdweb Auth (SIWE) | Mevcut stack |
| Settings layout | Sidebar nav, ayrı sub-pages | Skalabilir |
| Hook caching | TanStack Query, 5 dk stale | Tutarlı, zaten var |

---

## Ek: `resolveAddress` Kullanım Prensibi

```
Adres bir yerde gösterilecek
        │
        ▼
  Client component mi?
   ├─ Evet → useAddressBook() hook al → resolveAddress(addr) çağır
   └─ Hayır (Server) → shortenAddress(addr) kullan (değişiklik yok)
```

Bu prensip, address book'un kademeli entegrasyona izin verir:
önce en sık görülen yerlere (SafeProposalCard, AuditLogTable) eklenir,
zamanla diğer bileşenlere yayılır.
