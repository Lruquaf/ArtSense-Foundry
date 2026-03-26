# Fragmented Art – Güvenlik, Gizlilik ve Performans Denetim Raporu

**Tarih:** 25 Mart 2026  
**Kapsam:** Tüm uygulama katmanları (dashboard, worker, packages/db, infra)  
**Amaç:** Üretime geçiş öncesi uçtan uca risk tespiti ve iyileştirme önerileri

---

## 1. Proje Mimarisi ve Akış Özeti

### 1.1 Genel Yapı

```
Fragmented Art (Monorepo)
├── apps/
│   ├── dashboard/   → Next.js 15 (App Router) – Frontend + BFF proxy katmanı
│   └── worker/      → Express.js – Backend API, webhook işleyici, backfill motoru
├── packages/
│   ├── db/          → Prisma ORM – PostgreSQL erişim katmanı
│   ├── contracts/   → ABI, deployment JSON, explorer helpers
│   └── event-grouping/ → On-chain event gruplama mantığı
├── foundry/         → Solidity sözleşmeleri (ArtSenseV3, ArtSenseV1, Factory)
└── infra/           → Docker Compose, ngrok, ortam konfigürasyonu
```

### 1.2 Bileşen Rolleri

| Bileşen | Teknoloji | Görev |
|---|---|---|
| Dashboard | Next.js 15, Thirdweb, Viem, Safe SDK | Yönetim arayüzü, Safe multisig işlemleri, tx builder |
| Worker | Express.js, Viem, Prisma | Alchemy webhook alımı, event backfill, alert üretimi, kontrat doğrulama |
| DB Package | Prisma + PostgreSQL | Tüm veri erişimi (event, alert, audit log, address book, verify job) |
| Contracts Package | TypeScript | ABI tanımları, RPC URL üretimi, explorer URL'leri |

### 1.3 Ana Akışlar

#### Akış 1 – On-Chain Event İşleme (Webhook)
```
Alchemy → POST /api/webhook/artsense → İmza Doğrulama → Payload Parse
→ ABI Decode (ArtSenseV3) → DB'ye Batch Insert → SSE Broadcast
→ Event Alert Kontrolü → Slack/Email Bildirimi
```

#### Akış 2 – Backfill (Gap Recovery)
```
Tetikleyici (webhook fail / cron / manual)
→ getKnownContracts() → Etherscan getLogs API
→ ABI Decode → DB Batch Insert → SSE Emit → Alert
```

#### Akış 3 – Factory (Yeni Kontrat Deploy)
```
Safe Multisig Proposal → Factory Webhook → ArtSenseCreated Decode
→ addKnownContract() → Alchemy Webhook Variable Güncelleme
→ VerifyJob Enqueue → Etherscan Verification (async)
```

#### Akış 4 – Dashboard TX Builder
```
Kullanıcı Cüzdan Bağlantısı (Thirdweb/MetaMask)
→ Safe Mod: Safe SDK → Proposal → İmzalama → Execute
→ EOA Mod: Doğrudan Viem ile on-chain tx
→ Audit Log → Worker /api/audit-log
```

#### Akış 5 – SSE (Gerçek Zamanlı Güncelleme)
```
Worker SSE /api/events/stream → EventSource (dashboard)
Worker SSE /api/alerts/stream → EventSource (dashboard)
Bağlantı koptuğunda: exponential backoff yeniden bağlanma
```

---

## 2. Mevcut Güvenlik Durumu – Genel Değerlendirme

| Kategori | Mevcut Durum | Risk Seviyesi |
|---|---|---|
| Webhook İmza Doğrulama | Uygulanmış (HMAC-SHA256) | ✅ İyi |
| Audit Log API Key | timingSafeEqual, rate limiting | ✅ İyi |
| Address Book API | timingSafeEqual, rate limiting | ✅ İyi |
| Deploy Intents API | timingSafeEqual | ✅ İyi |
| Events API | **Kimlik doğrulama yok** | 🔴 Kritik |
| Backfill Endpoint | **Kimlik doğrulama yok** | 🔴 Kritik |
| Alerts API | **Kimlik doğrulama yok** | 🔴 Kritik |
| Safe TX Service Proxy | **Auth/rate limit yok** | 🔴 Kritik |
| Health Endpoint | **Bilgi ifşası** | 🟠 Yüksek |
| Gizli Anahtar Yönetimi | **.env.local'de gerçek değerler** | 🔴 Kritik |
| CORS | Webhook `origin: "*"` | 🟠 Yüksek |
| HTTPS / Güvenlik Headers | **Eksik** | 🔴 Kritik |
| Veritabanı Erişim Kontrolü | Postgres dışarıya açık | 🔴 Kritik |

---

## 3. Kritik Güvenlik Bulguları

### BUL-001 🔴 KRITIK – Gerçek Gizli Anahtarlar Kaynak Kodda

**Konum:** `apps/dashboard/.env.local`

**Sorun:**  
`.env.local` dosyası `.gitignore`'da yer almasına rağmen, dosya sisteminde gerçek üretim değerleri barındırmaktadır:

```
NEXT_PUBLIC_THIRDWEB_CLIENT_ID=21f36dd04987bf4df5800e0609931856
NEXT_PUBLIC_ALCHEMY_API_KEY=9IMygUhLhuDAnDaALVuvQ-tPPo8-9vQ5
AUDIT_LOG_API_KEY=elinde-divit-kalem-katlime-ferman-yazar
SAFE_API_KEY=eyJhbGciOiJFUzI1NiIsInR5cCI6... (gerçek JWT)
```

**Riskler:**
- `NEXT_PUBLIC_ALCHEMY_API_KEY` istemci tarafında bundle'a gömülür → tarayıcı DevTools ile herkes görebilir
- `AUDIT_LOG_API_KEY` değeri Türkçe bir cümle ifadesidir; kriptografik olarak güvensizdir, tahmin edilebilir
- `SAFE_API_KEY` JWT token sızması, Safe API üzerinde yetkisiz işlemlere yol açar
- `.env.local` yanlışlıkla commit'lenirse tüm sistemin güvenliği tehlikeye girer

**Düzeltme:**
- Tüm gerçek anahtarları **derhal döndürün** (rotate)
- `AUDIT_LOG_API_KEY` için en az 32 karakterlik kriptografik rasgele değer kullanın: `openssl rand -hex 32`
- Üretime gidecek gizli anahtarları **vault** (HashiCorp Vault, AWS Secrets Manager, Doppler) üzerinde yönetin
- `NEXT_PUBLIC_ALCHEMY_API_KEY` için Alchemy Dashboard'da domain kısıtlaması tanımlayın
- `NEXT_PUBLIC_THIRDWEB_CLIENT_ID` için Thirdweb Dashboard'da domain whitelist yapın

---

### BUL-002 🔴 KRITIK – Kimlik Doğrulaması Olmayan Yazma Endpoint'leri

**Konum:** `apps/worker/src/routes/events.ts`, `apps/worker/src/routes/alerts.ts`, `apps/worker/src/routes/known-contracts.ts`

**Sorun:**

```
POST /api/events/backfill      → Auth YOK
POST /api/known-contracts/:address/verify-reset  → Auth YOK
PATCH /api/alerts/:id/read     → Auth YOK
PATCH /api/alerts/read-all     → Auth YOK
```

**Riskler:**
- Herhangi biri `POST /api/events/backfill` çağırarak pahalı Etherscan taramalarını tekrar tekrar tetikleyebilir → **Hizmet Dışı Bırakma (DoS)**
- `POST /api/known-contracts/:address/verify-reset` ile keyfi kontratların verify job'ları sıfırlanabilir
- Alert okundu işaretleme herkes tarafından yapılabilir

**Düzeltme:**
- Tüm POST/PATCH/DELETE endpoint'lerine `AUDIT_LOG_API_KEY` doğrulaması ekleyin
- Backfill endpoint için ayrıca IP whitelist veya ek gizli anahtar zorunlu tutun

---

### BUL-003 🔴 KRITIK – Safe Transaction Service Proxy – Korumasız

**Konum:** `apps/dashboard/app/api/safe-tx-service/[...path]/route.ts`

**Sorun:**  
Dashboard, `/api/safe-tx-service/*` altındaki TÜM istekleri (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`) Safe Global API'ye yönlendirmektedir. Herhangi bir kimlik doğrulama, oran sınırlaması veya path kısıtlaması yoktur.

```typescript
// Tüm HTTP metodları proxy'leniyor
export async function GET(...) { return proxySafeRequest(...) }
export async function POST(...) { return proxySafeRequest(...) }
export async function PUT(...) { return proxySafeRequest(...) }
export async function PATCH(...) { return proxySafeRequest(...) }
export async function DELETE(...) { return proxySafeRequest(...) }
```

**Riskler:**
- Dashboard URL'ini bilen herkes `SAFE_API_KEY`'i kullanarak Safe API'ye isteğe bağlı sorgu/işlem gönderebilir
- Safe üzerindeki proposal'ları silme (`DELETE`) veya onay ekleme mümkün olabilir
- Rate limit yokluğu nedeniyle Safe API kotası tüketilebilir

**Düzeltme:**
- Proxy'e kimlik doğrulama katmanı ekleyin (oturum bazlı ya da ek API key)
- İzin verilen path'leri whitelist edin (örneğin yalnızca `GET` izinli path'ler)
- Rate limiting ekleyin
- `DELETE` ve `PUT` metodlarını devre dışı bırakın

---

### BUL-004 🔴 KRITIK – Veritabanı Portu Dışarıya Açık

**Konum:** `infra/docker-compose.yaml`

```yaml
postgres:
  ports:
    - "5432:5432"
```

**Sorun:**  
PostgreSQL portu host'a bağlanmıştır. Sunucu güvenlik duvarı kısıtlaması yoksa dışarıdan doğrudan DB bağlantısı mümkündür.

**Düzeltme:**
- Üretimde `ports` kaldırılmalı; yalnızca iç Docker ağı üzerinden erişim sağlanmalıdır
- DB'ye yalnızca `worker` container'ı erişebilmeli
- Üretim ortamında DB bağlantısı şifrelenmiş (SSL/TLS) olmalıdır

---

### BUL-005 🔴 KRITIK – HTTPS ve Güvenlik HTTP Başlıkları Eksik

**Sorun:**  
Next.js `next.config.js` veya herhangi bir ara katmanda şu başlıklar eksiktir:

- `Strict-Transport-Security` (HSTS)
- `Content-Security-Policy` (CSP)
- `X-Frame-Options`
- `X-Content-Type-Options`
- `Referrer-Policy`
- `Permissions-Policy`

**Riskler:**
- XSS saldırıları (CSP yokluğu)
- Clickjacking (X-Frame-Options yokluğu)
- MITM saldırıları (HSTS yokluğu)

**Düzeltme:**
```javascript
// next.config.js
const securityHeaders = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Content-Security-Policy', value: "default-src 'self'; ..." },
];
```

---

### BUL-006 🔴 KRITIK – Webhook İmza Doğrulama – Timing-Safe Değil

**Konum:** `apps/worker/src/lib/webhook.ts`, satır 70

```typescript
if (signature === digest) return true;  // Doğrudan string karşılaştırması
```

**Sorun:**  
`===` operatörü zamanlama saldırısına (timing attack) açıktır. Saldırgan imzanın kaç karakterinin doğru tahmin edildiğini yanıt sürelerini ölçerek belirleyebilir.

**Düzeltme:**
```typescript
import { timingSafeEqual } from 'crypto';

const signatureBuffer = Buffer.from(signature, 'hex');
const digestBuffer = Buffer.from(digest, 'hex');
if (signatureBuffer.length === digestBuffer.length && timingSafeEqual(signatureBuffer, digestBuffer)) {
  return true;
}
```

---

### BUL-007 🔴 KRITIK – Ngrok ile Dashboard'un Genel İnternete Açılması

**Konum:** `infra/docker-compose.yaml`

```yaml
ngrok:
  command: http dashboard:5173 --log=stdout
```

**Sorun:**  
Dashboard kimlik doğrulama olmaksızın ngrok aracılığıyla genel internete açılıyor. Bu, blockchain yönetim arayüzüne tam erişim demektir.

**Riskler:**
- Safe TX builder, yönetim işlevleri, audit loglar herkes tarafından erişilebilir
- Ngrok URL'i bilinirse tüm worker API'ye dolaylı erişim mümkün

**Düzeltme:**
- Dashboard'a kimlik doğrulama katmanı ekleyin (Next.js middleware + session)
- ngrok sadece yerel geliştirme içindir; üretimde kullanılmamalıdır
- Üretimde VPN veya IP whitelist ile erişim kısıtlayın

---

### BUL-008 🟠 YÜKSEK – Health Endpoint Hassas Bilgi İfşa Ediyor

**Konum:** `apps/worker/src/routes/health.ts`

**Sorun:**  
`GET /api/health` kimlik doğrulama gerektirmeksizin şunları döndürüyor:
- Webhook hata mesajları (`webhookLastError`)
- Backfill hata mesajları (`backfillLastError`)
- Backfill çalışma zamanları ve istatistikleri

Bu bilgiler saldırganlara sistemin iç durumu hakkında ipucu verir.

**Düzeltme:**
- Health endpoint'e API key doğrulaması veya IP kısıtlaması ekleyin
- Harici monitoring (UptimeRobot, Prometheus) için yalnızca `{ "status": "ok" | "degraded" }` döndüren ayrı bir public endpoint oluşturun
- Detaylı hata bilgilerini ayrı, korumalı bir endpoint'e taşıyın

---

### BUL-009 🟠 YÜKSEK – CORS Yapılandırması

**Konum:** `apps/worker/src/server.ts`

```typescript
app.use("/api/webhook", cors({ origin: "*" }));
```

**Sorun:**  
Webhook endpoint'i tüm origin'lere açık. Webhook'lar gerçekten server-to-server olduğundan bu CORS başlığı teknik açıdan gereksizdir; ancak `origin: "*"` ile combined `credentials: true` yapılandırması potansiyel karışıklık yaratır.

Üretimde `CORS_ORIGIN` ayarlanmazsa `http://localhost:5173` varsayılan değer olarak kalır; bu da üretimde CORS'un tamamen kırılması anlamına gelir.

**Düzeltme:**
- Webhook endpoint için CORS'u tamamen kaldırın (server-to-server için gerekli değil)
- `CORS_ORIGIN` ortam değişkenini üretimde kesinlikle ayarlayın
- Ortam değişkeni yoksa başlangıçta hata verin (`fail fast`)

---

### BUL-010 🟠 YÜKSEK – SSE Endpoint'leri Kimlik Doğrulamasız ve Açık

**Konum:** `apps/worker/src/routes/events.ts`, `apps/worker/src/routes/alerts.ts`

```
GET /api/events/stream  → Herkese açık SSE
GET /api/alerts/stream  → Herkese açık SSE
```

**Sorun:**  
Gerçek zamanlı blockchain event'leri ve operasyonel alert'ler (Withdraw, RoleGranted, OwnershipTransferred gibi kritik olaylar) kimlik doğrulaması yapılmadan herkese yayınlanmaktadır.

**Düzeltme:**
- SSE endpoint'lerine token bazlı kimlik doğrulama ekleyin
- Dashboard'da SSE bağlantısı kurulmadan önce geçici token alın

---

### BUL-011 🟠 YÜKSEK – Boş Body Webhook Bypass'ı

**Konum:** `apps/worker/src/routes/webhook.ts`

```typescript
const body = typeof req.body === "string" ? req.body : "";
if (body.length === 0) {
    return res.json({ success: true, eventsProcessed: 0, ... });
}
```

**Sorun:**  
İmza header'ı olmaksızın gönderilen boş body istekleri `200 OK` döndürüyor. Bu, Alchemy dışı kaynaklara webhook'un açık olduğunu doğrular ve bazı monitoring araçlarının yanlış başarı sayması anlamına gelir.

**Düzeltme:**
- Boş body kontrolünü imza doğrulamasından **sonra** yapın
- En azından imza header varlığını önceden kontrol edin

---

### BUL-012 🟠 YÜKSEK – Hassas Bilgilerin Console Log'a Yazılması

**Konum:** `apps/worker/src/lib/webhook.ts`

```typescript
// Satır 159-160
console.log("[webhook] Full payload structure:");
console.log(JSON.stringify(payload, null, 2));
```

**Sorun:**  
Her webhook isteğinde tam payload (cüzdan adresleri, token ID'leri, işlem hash'leri dahil) log'a yazılıyor. Üretim log sistemi bu verileri depoluyorsa gizlilik ihlali oluşur.

Ayrıca şu bilgiler de log'a yazılıyor:
- Signing key uzunluğu
- İmza önekleri (`signaturePrefix: signature.substring(0, 10)`)

**Düzeltme:**
- `NODE_ENV === "production"` kontrolü ile verbose log'ları devre dışı bırakın
- Payload içeriğini asla tam olarak log'lamayın; yalnızca boyut/metadata log'layın
- Signing key bilgilerini debug modda bile log'lamayın

---

### BUL-013 🟡 ORTA – SafeEqual Fonksiyonu – Uzunluk Bilgisi Sızıyor

**Konum:** `apps/worker/src/routes/audit-log.ts`, `address-book.ts`, `deploy-intents.ts`

```typescript
function safeEqual(left: string, right: string): boolean {
    const leftBuffer = Buffer.from(left);
    const rightBuffer = Buffer.from(right);
    if (leftBuffer.length !== rightBuffer.length) {
        return false;  // Uzunluk farklıysa hızlı dönüş → timing leak
    }
    return timingSafeEqual(leftBuffer, rightBuffer);
}
```

**Sorun:**  
Uzunluk kontrolü zamanlama saldırısına karşı korumayı kısmen devre dışı bırakır. Saldırgan, uzunluk kontrolünün ne zaman geçildiğini ölçerek anahtar uzunluğunu tahmin edebilir.

**Düzeltme:**
```typescript
function safeEqual(left: string, right: string): boolean {
    // Her iki değeri de sabit uzunluğa hash'le, sonra karşılaştır
    const leftBuf = createHmac('sha256', 'compare-key').update(left).digest();
    const rightBuf = createHmac('sha256', 'compare-key').update(right).digest();
    return timingSafeEqual(leftBuf, rightBuf);
}
```

---

### BUL-014 🟡 ORTA – İç Hata Mesajları API Yanıtlarında İfşa Ediliyor

**Konum:** `apps/worker/src/server.ts`

```typescript
res.status(500).json({
    error: "Internal server error",
    message: err.message,  // Yığın izi bilgisi veya DB hata detayları
    timestamp: new Date().toISOString(),
});
```

**Sorun:**  
`err.message` alanı üretimde DB şema bilgisi, dosya yolu, dahili servis URL'leri gibi hassas bilgiler içerebilir.

**Düzeltme:**
- Üretimde hata mesajlarını genel tutun: `"An error occurred. Contact support."`
- Ayrıntılı hataları yalnızca log'a (server-side) yazın

---

### BUL-015 🟡 ORTA – requestId Kriptografik Olarak Güvensiz

**Konum:** `apps/worker/src/routes/webhook.ts`

```typescript
const requestId = Math.random().toString(36).substring(7);
```

**Sorun:**  
`Math.random()` kriptografik olarak güvenli değildir. requestId tahmin edilebilir olabilir.

**Düzeltme:**
```typescript
import { randomBytes } from 'crypto';
const requestId = randomBytes(8).toString('hex');
```

---

### BUL-016 🟡 ORTA – Docker Compose'da Varsayılan Veritabanı Parolası

**Konum:** `infra/docker-compose.yaml`

```yaml
POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:-dev_password}
```

**Sorun:**  
`POSTGRES_PASSWORD` ortam değişkeni ayarlanmazsa `dev_password` kullanılır. Üretim ortamında bu değer kullanılırsa ciddi risk oluşturur.

**Düzeltme:**
- `:-dev_password` varsayılanını kaldırın, ortam değişkeni zorunlu hale getirin
- Üretim `docker-compose.yaml`'da `dev_password` fallback'ini tamamen kaldırın

---

### BUL-017 🟡 ORTA – Safe İmzalamasında `any` Type Cast

**Konum:** `apps/dashboard/lib/safe/signing.ts`

```typescript
const transactions = (pendingTx as any).transactions ?? [...]
```

**Sorun:**  
`as any` type cast, tip güvenliğini ortadan kaldırır ve beklenmedik veri yapıları runtime'da sessizce yanlış davranışa yol açabilir.

---

### BUL-018 🟡 ORTA – Alchemy Notify Token Yönetimi

**Konum:** `apps/worker/src/lib/alchemy-notify-api.ts`

```
ALCHEMY_NOTIFY_TOKEN → X-Alchemy-Token başlığı ile gönderiliyor
```

**Sorun:**  
Alchemy Notify token'ı webhook değişkenlerini güncelleme yetkisi verir. Token sızması, saldırganın webhook adres listesine keyfi adres eklemesine olanak tanır.

---

## 4. Gizlilik Bulguları

### GİZ-001 🔴 KRITIK – Cüzdan Adresleri Tam Olarak Log'a Yazılıyor

**Sorun:**  
`webhook.ts`'de tüm payload `console.log(JSON.stringify(payload, null, 2))` ile log'a yazılmaktadır. Bu payload içinde alıcı/gönderici cüzdan adresleri, token ID'leri ve finansal işlem detayları yer alır.

Üretim log yönetim sistemi (Datadog, Loki, CloudWatch vb.) bu verileri uzun süre saklayabilir.

**Düzeltme:**
- Üretimde payload log'lamayı tamamen kapatın
- Geliştirme modunda bile kişisel veri içeren alanları maskeleyin: `0x1234...abcd`

---

### GİZ-002 🟠 YÜKSEK – Safe İmzacı Adresleri Client-Side Bundle'a Gömülüyor

**Konum:** `apps/dashboard/lib/safe/config.ts`

```typescript
SAFE_ADDRESS: process.env.NEXT_PUBLIC_SAFE_ADDRESS
NEXT_PUBLIC_SAFE_SIGNER_1 / _2 / _3
```

**Sorun:**  
Safe wallet ve imzacı adresleri `NEXT_PUBLIC_` prefix ile istemci tarafına gömülmektedir. Bu adresler tarayıcıdan erişilebilir.

Blockchain'de zaten public olan bu bilgiler burada kabul edilebilir; ancak üretimde Safe imzacı adreslerinin açıklanması hedefli phishing saldırılarına zemin hazırlar.

**Değerlendirme:** Blockchain'deki public bilgi olduğu için orta öncelikli; ancak imzacı adreslerini bundle'a gömmek yerine server-side'dan sunmak daha güvenlidir.

---

### GİZ-003 🟠 YÜKSEK – Audit Log API'si Kişisel Veriler İçeriyor

**Konum:** `apps/worker/src/routes/audit-log.ts`

**Sorun:**  
Audit log kayıtları; cüzdan adresleri (`fromAddress`), Safe transaction hash'leri, kontrat parametreleri gibi verileri saklar. `GET /api/audit-log` endpoint'i bu verileri sayfalama ile döndürmektedir. Üretimde GDPR/KVKK kapsamında değerlendirilebilir.

**Düzeltme:**
- Audit log sorgularında cüzdan adresi arama yapıldığında tam adresi ifşa etmekten kaçının
- Üretimde hassas alanları (params gibi) şifreli saklayın
- Audit log erişim yetkisini kısıtlayın (yalnızca admin)

---

### GİZ-004 🟡 ORTA – Address Book Kişisel Veri Sayılabilir

**Konum:** `apps/worker/src/routes/address-book.ts`

**Sorun:**  
Address book; cüzdan adresleri, isimler, kategori ve notlar içermektedir. Bu veriler gerçek kişilere ait ise KVKK/GDPR kapsamına girer. Veri saklama politikası, silme hakkı ve şifreleme konularında değerlendirme yapılmalıdır.

---

## 5. Performans Bulguları

### PERF-001 🔴 KRITIK – Backfill Kilidi Bellek Tabanlı (Distributed Değil)

**Konum:** `apps/worker/src/lib/backfill-lock.ts`

**Sorun:**  
Backfill kilidi bir in-memory boolean değişkenidir. Worker container yeniden başlarsa kilit sıfırlanır. Birden fazla worker instance çalışıyorsa aynı bloklar eş zamanlı taranabilir.

**Düzeltme:**
- Redis veya PostgreSQL tabanlı advisory lock kullanın
- En azından DB'de bir `is_running` flag ve `started_at` timestamp saklayın

---

### PERF-002 🔴 KRITIK – Webhook'ta Her Çağrıda Full Payload Log'lama

**Konum:** `apps/worker/src/lib/webhook.ts`

**Sorun:**  
Her webhook isteğinde `JSON.stringify(payload, null, 2)` çalıştırılarak tüm payload hem belleğe alınıp hem de stdout'a yazılmaktadır. Yoğun blockchain aktivitesinde bu ciddi I/O ve bellek baskısı oluşturur.

**Düzeltme:**
- Production modunda verbose log'ları tamamen kaldırın
- Log level sistemi (debug/info/warn/error) kullanın

---

### PERF-003 🟠 YÜKSEK – Her Webhook Çağrısında DB'den Known Contracts Sorgusu

**Konum:** `apps/worker/src/lib/webhook.ts`

```typescript
const [knownAddresses, factoryAddr] = await Promise.all([
    getKnownContracts(),
    Promise.resolve(getFactoryAddress()),
]);
```

**Sorun:**  
Her webhook payload işleminde PostgreSQL'e `getKnownContracts()` sorgusu atılmaktadır. Kontrat listesi sık değişmemesine rağmen her seferinde DB'den okunmaktadır.

**Düzeltme:**
- `getKnownContracts()` sonucunu TTL bazlı (30-60 saniye) bellek önbelleğe alın
- Yeni kontrat eklendiğinde önbelleği geçersiz kılın

---

### PERF-004 🟠 YÜKSEK – SSE Bağlantı Sayısı Sınırsız

**Konum:** `apps/worker/src/routes/events.ts`, `apps/worker/src/routes/alerts.ts`

**Sorun:**  
Her `GET /api/events/stream` ve `GET /api/alerts/stream` isteği yeni bir açık HTTP bağlantısı oluşturur. Bağlantı sayısı sınırsızdır. Node.js EventEmitter'ın varsayılan listener limiti 10'dur; aşıldığında `MaxListenersExceededWarning` oluşur.

**Düzeltme:**
- EventEmitter'da `setMaxListeners(100)` gibi gerçekçi bir limit belirleyin
- Bağlantı başına kaynak tüketimini izleyin
- Maksimum eş zamanlı SSE bağlantı sayısını sınırlayın (örneğin 50)

---

### PERF-005 🟠 YÜKSEK – checkEventAlert Her Event İçin Ayrı DB Sorgusu

**Konum:** `apps/worker/src/lib/event-alerts.ts`

```typescript
const known = await getKnownContract(contractAddress);
```

**Sorun:**  
Her event işlenirken `getKnownContract()` çağrısı yapılmaktadır. Backfill sırasında yüzlerce event işlendiğinde bu yüzlerce ayrı DB sorgusuna dönüşür.

**Düzeltme:**
- Batch işlemlerinde kontrat bilgilerini toplu önceden yükleyin
- Kısa süreli (5-10 dakika) in-memory LRU cache uygulayın

---

### PERF-006 🟡 ORTA – Spike Tracking Verileri Bellek Tabanlı, Kalıcı Değil

**Konum:** `apps/worker/src/lib/event-alerts.ts`

**Sorun:**  
`refundSpikeByContract`, `proceedsPaidSpikeByContract` Map'leri worker yeniden başladığında sıfırlanır. Spike tespiti güvenilmez hale gelir.

**Düzeltme:**
- Redis ile kısa süreli TTL bazlı sayaçlar kullanın
- Ya da restart sonrasında spike alert'ini kabul edilebilir gecikmeli olarak yeniden başlatın

---

### PERF-007 🟡 ORTA – Known Contracts ve Events Endpoint'lerinde Önbellekleme Yok

**Konum:** `apps/worker/src/routes/known-contracts.ts`, `apps/worker/src/routes/events.ts`

**Sorun:**  
`GET /api/known-contracts` her çağrıda DB'ye gider. Dashboard her navigation'da bu endpoint'i çağırırsa gereksiz yük oluşur.

**Düzeltme:**
- `GET /api/known-contracts` için `Cache-Control: max-age=30` header'ı ekleyin
- Dashboard tarafında React Query cache süresini artırın

---

### PERF-008 🟡 ORTA – Event Sorgusu siblings Join'i Performans Riski

**Konum:** `apps/worker/src/routes/events.ts`

```typescript
if (type && result.events.length > 0 && includeSiblings) {
    const txHashes = [...new Set(result.events.map((e) => e.transactionHash))];
    const siblings = await getEventsByTxHashes(txHashes);
```

**Sorun:**  
Tip filtresi ile sorgu yapıldığında aynı transaction'daki tüm event'ler ikinci bir sorgu ile çekiliyor. `txHashes` array büyük olursa N+1 problemi benzeri bir durum oluşabilir.

**Düzeltme:**
- `includeSiblings` varsayılanını `false` yapın
- Büyük `txHashes` array'leri için sayı sınırı koyun

---

## 6. Eksik Kontroller (Üretime Gitmeden Önce Zorunlu)

| # | Eksik Özellik | Etki | Öncelik |
|---|---|---|---|
| E-01 | Dashboard kimlik doğrulama (oturum/JWT) | Tüm yönetim arayüzü açık | 🔴 Kritik |
| E-02 | Worker API'de global rate limiting (events, alerts, health) | DoS açığı | 🔴 Kritik |
| E-03 | HTTPS zorlama + TLS sertifika yönetimi | MITM saldırıları | 🔴 Kritik |
| E-04 | Güvenlik HTTP başlıkları (CSP, HSTS, X-Frame vb.) | XSS, Clickjacking | 🔴 Kritik |
| E-05 | Secrets vault entegrasyonu | API key yönetimi | 🔴 Kritik |
| E-06 | Dağıtık backfill kilidi (Redis/DB) | Eşzamanlı run riski | 🟠 Yüksek |
| E-07 | Worker startup'ta kritik env değişkenleri doğrulama | Sessiz hatalı konfigürasyon | 🟠 Yüksek |
| E-08 | PostgreSQL SSL/TLS bağlantısı | DB trafiği şifrelenmemiş | 🟠 Yüksek |
| E-09 | Known contracts in-memory cache | Her webhook DB sorgusu | 🟠 Yüksek |
| E-10 | Request body boyut limiti (tüm endpoint'ler) | Bellek DoS | 🟡 Orta |
| E-11 | Audit log erişim yetki kısıtlaması (admin-only) | Veri sızıntısı | 🟡 Orta |
| E-12 | GDPR/KVKK uyum değerlendirmesi | Yasal yükümlülük | 🟡 Orta |

---

## 7. Fazlalık / Kaldırılması Önerilen Unsurlar

| Unsur | Konum | Gerekçe |
|---|---|---|
| `console.log(JSON.stringify(payload, null, 2))` | `webhook.ts` | Üretimde gereksiz, gizlilik riski |
| Signing key debug log (`signaturePrefix`) | `webhook.ts` | Güvenlik riski |
| `@deprecated` fonksiyonlar (`getContractAddress`, `getContractAddressString`) | `config.ts` | Kod karmaşıklığı |
| Docker Compose'daki ngrok servisi | `docker-compose.yaml` | Üretimde kullanılmamalı |
| `suppressHydrationWarning` | `app/layout.tsx` | Hydration sorunlarını maskeliyor |

---

## 8. İyileştirme Önerileri – Öncelik Sırasıyla

### Acil (Üretime Geçmeden)

1. **Tüm gerçek API anahtarlarını döndürün** – Thirdweb, Alchemy, Safe API key, Audit Log key
2. **Dashboard'a kimlik doğrulama ekleyin** – NextAuth.js veya Clerk ile session yönetimi
3. **Worker API'deki açık endpoint'leri koruyun** – backfill, health (detaylı), SSE
4. **Güvenlik HTTP başlıklarını ekleyin** – Next.js `headers()` konfigürasyonu
5. **HTTPS zorlayın** – Reverse proxy (Nginx/Caddy) veya hosting platformu üzerinden
6. **PostgreSQL portunu kapatın** – `docker-compose.yaml`'dan `ports: "5432:5432"` kaldırın
7. **Webhook timing-safe karşılaştırma** – `timingSafeEqual` kullanın

### Kısa Vadeli (İlk Ay)

8. **Known contracts önbellekleme** – TTL bazlı in-memory cache
9. **Dağıtık backfill kilidi** – Redis veya DB tabanlı
10. **Log level sistemi** – pino veya winston ile structured logging
11. **Request body size limit** – `express.json({ limit: '1mb' })`
12. **SSE bağlantı limiti** – maksimum eş zamanlı bağlantı sayısı

### Orta Vadeli (İlk Çeyrek)

13. **Secrets vault** – Doppler, AWS Secrets Manager veya HashiCorp Vault
14. **Merkezi hata izleme** – Sentry entegrasyonu
15. **GDPR/KVKK uyum değerlendirmesi** – veri işleme kayıtları
16. **Veritabanı bağlantı havuzu optimizasyonu** – Prisma connection pool ayarları
17. **Spike tracking için Redis** – Restart-resistant sayaçlar

---

## 9. Güvenli Konfigürasyon Kontrol Listesi (Deployment Öncesi)

```
[ ] AUDIT_LOG_API_KEY → 32+ karakterlik kriptografik rastgele değer
[ ] POSTGRES_PASSWORD → varsayılan 'dev_password' değil
[ ] CORS_ORIGIN → gerçek production domain
[ ] NEXT_PUBLIC_ALCHEMY_API_KEY → Alchemy'de domain whitelist yapılmış
[ ] NEXT_PUBLIC_THIRDWEB_CLIENT_ID → Thirdweb'de domain whitelist yapılmış
[ ] DATABASE_URL → SSL parametresi eklenmiş (?sslmode=require)
[ ] Worker port 3000 → dışarıya açık değil (yalnızca iç ağ)
[ ] PostgreSQL port 5432 → dışarıya açık değil
[ ] Ngrok → production'da devre dışı
[ ] HTTPS → etkin ve zorunlu
[ ] Güvenlik başlıkları → next.config.js'te yapılandırılmış
[ ] NODE_ENV=production → tüm servislerde
[ ] Verbose webhook log'lama → devre dışı
```

---

## 10. Özet Risk Matrisi

| Kategori | Kritik | Yüksek | Orta | Düşük |
|---|---|---|---|---|
| **Güvenlik** | 7 | 4 | 4 | 1 |
| **Gizlilik** | 1 | 2 | 1 | 0 |
| **Performans** | 2 | 3 | 3 | 0 |
| **TOPLAM** | **10** | **9** | **8** | **1** |

**Kritik bulgular sayısı: 10** — Bu bulguların tamamı üretime geçmeden önce çözülmelidir.

---

*Bu rapor kaynak kodu statik analizi ile üretilmiştir. Dinamik test (penetrasyon testi, yük testi) ayrıca yapılmalıdır.*
