# Fragmented Art – Audit Durum Raporu & Üretime Hazırlık Analizi

**Tarih:** 26 Mart 2026  
**Kapsam:** SECURITY_PRIVACY_PERFORMANCE_AUDIT.md bulgularının mevcut durum analizi + yeni tespit edilen sorunlar + Dev → Prod geçiş rehberi  
**Yöntem:** Canlı kaynak kodu statik analizi (25 Mart 2026 audit'inin ardından yapılan değişiklikler dahil)

---

## 1. Önceki Audit Bulgularının Güncel Durumu

### 1.1 Tam Çözüme Kavuşan Bulgular ✅

#### BUL-002 — Kimlik Doğrulamasız Yazma Endpoint'leri
**Durum: ÇÖZÜLDÜ**

`server.ts`'de tüm yazma/okuma rotaları `jwtAuthMiddleware` ile korunmuş durumda. Üç katmanlı güvenlik mimarisi eksiksiz uygulanmış:
1. `middleware.ts` (Next.js Edge): JWT imzasını cookie'den doğrular, geçersizse `/login`'e yönlendirir
2. `/api/worker/[...path]/route.ts` (BFF proxy): Cookie'den JWT alır, `Authorization: Bearer` olarak worker'a iletir
3. `jwtAuthMiddleware` (Worker): Bearer token imzasını doğrular + `isActiveAdmin` DB kontrolü yapar

`POST /api/events/backfill`, `POST /api/known-contracts/:address/verify-reset`, `PATCH /api/alerts/*` rotalarının tümü artık JWT gerektirir. BFF proxy `GET`, `POST`, `PATCH` metodlarını destekliyor; `DELETE` BFF üzerinden geçmiyor (ancak worker seviyesinde JWT korumalı route'lar var).

#### BUL-004 — Veritabanı Portu Dışarıya Açık
**Durum: ÇÖZÜLDÜ (prod için)**

`docker-compose.yaml`'da port `5432:5432` satırları comment'e alınmış, yerine açıklayıcı yorum eklenmiş. PostgreSQL yalnızca Docker iç ağından (`artsense-infra_default`) erişilebilir. `docker-compose.dev.yaml`'da port kasıtlı olarak açık bırakılmış (Prisma migrate/studio için gerekli) — bu bilinçli bir karar.

#### BUL-005 — HTTPS ve Güvenlik HTTP Başlıkları Eksik
**Durum: ÇÖZÜLDÜ (uygulama katmanında)**

`next.config.js`'e `buildSecurityHeaders()` fonksiyonu eklenmiş. Dev/prod ortamları için ayrı CSP politikaları tanımlanmış:
- Her iki ortamda: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`
- Yalnızca prod: `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`
- Prod CSP: `connect-src` kısıtlanmış (Alchemy, Thirdweb, WalletConnect, Safe Global), `upgrade-insecure-requests` eklenmiş
- Dev CSP: webpack HMR için `unsafe-eval` ve `localhost:*` izni

**Kalan eksiklik:** `script-src` hâlâ `unsafe-inline` içeriyor (Next.js hydration script'leri nedeniyle zorunlu). Nonce tabanlı CSP ile bu kaldırılabilir ama önemli geliştirme maliyeti gerektirir.

#### BUL-006 — Webhook İmza Doğrulama Timing-Safe Değil
**Durum: ÇÖZÜLDÜ**

`webhook.ts`'de `verifyAlchemySignature` fonksiyonu, imzayı ve digest'i `createHmac('sha256', normalizeKey)` ile 32 byte'lık sabit uzunluklu buffer'lara dönüştürüyor ve ardından `timingSafeEqual` ile karşılaştırıyor. Signing key log'laması tamamen kaldırılmış.

#### BUL-007 — Ngrok ile Dashboard'un Korumasız İnternete Açılması
**Durum: BÜYÜK ÖLÇÜDE ÇÖZÜLDÜ**

`middleware.ts` artık tüm dashboard sayfa ve API rotalarını JWT ile koruyor. Login sayfası ve auth endpoint'leri (`/api/auth/challenge`, `/api/auth/verify`, `/api/auth/me`, `/api/auth/logout`) public olarak açık bırakılmış. JWT yoksa sayfa istekleri `/login`'e yönlendiriliyor, API istekleri `401` dönüyor. Ngrok artık yalnızca `worker:3000`'i tünelliyor (dev compose'da), dashboard'u değil.

**Kalan sorun:** `docker-compose.yaml` (prod) ngrok servisini hâlâ içeriyor ve `dashboard:5173`'ü tünelliyor. Prod'da ngrok kullanılmamalı.

#### BUL-008 — Health Endpoint Hassas Bilgi İfşası
**Durum: ÇÖZÜLDÜ**

`health.ts` iki router'a ayrılmış: `publicRouter` (`GET /api/health`) ve `detailRouter` (`GET /api/health/detail`). Public endpoint prod'da yalnızca `{ status, timestamp }` döndürüyor. Detaylı bilgiler (`lastError`, `lastRunSummary`, backfill istatistikleri) JWT korumalı `/api/health/detail`'de. Public endpoint için `healthLimiter` (prod: 30/dk) uygulanmış.

#### BUL-010 — SSE Endpoint'leri Kimlik Doğrulamasız
**Durum: ÇÖZÜLDÜ**

`GET /api/events/stream` ve `GET /api/alerts/stream` endpoint'leri `jwtAuthMiddleware` altına alınmış. BFF proxy bu path'leri SSE streaming modunda işliyor: upstream `ReadableStream`'i doğrudan yanıt olarak iletiyor (bellek buffer yok), `request.signal` ile istemci bağlantısı koptuğunda worker SSE slot'u serbest kalıyor. `sseLimiter` (prod: 5dk'da 15 bağlantı/IP) SSE path'lerine ayrıca uygulanmış.

#### BUL-012 — Hassas Bilgilerin Console Log'a Yazılması
**Durum: ÇÖZÜLDÜ**

`webhook.ts`'de `JSON.stringify(payload, null, 2)` ve tam payload yapısı log'laması `process.env.NODE_ENV !== "production"` koşuluyla sarılmış. Signing key bilgileri artık hiçbir durumda log'a yazılmıyor.

#### BUL-014 — İç Hata Mesajları API Yanıtlarında İfşası
**Durum: ÇÖZÜLDÜ**

`server.ts` global error handler: `IS_PROD ? {} : { message: err.message }`. Prod'da `err.message` (DB şema bilgisi, dosya yolu, internal URL içerebilir) yanıta dahil edilmiyor.

#### BUL-015 — requestId Kriptografik Olarak Güvensiz
**Durum: ÇÖZÜLDÜ**

`routes/webhook.ts`'de `Math.random()` yerine `randomBytes(8).toString("hex")` kullanılıyor. Tüm webhook handler'larında (artsense, factory, artsense-v1) bu değişiklik uygulanmış.

#### BUL-016 — Docker Compose Varsayılan DB Parolası
**Durum: ÇÖZÜLDÜ (prod), bilinçli devam (dev)**

`docker-compose.yaml`'da `${POSTGRES_PASSWORD:?POSTGRES_PASSWORD env var must be set}` — fallback yok, değer set edilmezse container başlamıyor. `docker-compose.dev.yaml`'da `:-dev_password` fallback yorum ile gerekçelendirilmiş (dev kolaylığı için bilinçli tercih).

#### BUL-017 — Safe İmzalamasında `any` Type Cast
**Durum: BÜYÜK ÖLÇÜDE ÇÖZÜLDÜ**

`signing.ts`'de `as any` kaldırılmış. `SafeTxWithBatch` intersection tipi tanımlanmış. Ancak `proposal.ts`'de SafeApiKit'e veri iletirken `safeTransactionData: normalizedData as any` ve `safeTransaction.data as unknown as Record<string, unknown>` ifadeleri hâlâ mevcut — SafeApiKit'in yetersiz tip tanımlarından kaynaklanıyor, eslint-disable yorumlarıyla işaretlenmiş.

#### GİZ-001 — Cüzdan Adresleri Log'a Yazılıyor
**Durum: ÇÖZÜLDÜ**

`NODE_ENV !== "production"` kontrolü ile üretimde payload log'laması tamamen devre dışı.

#### GİZ-002 — Safe İmzacı Adresleri Client-Side Bundle'a Gömülüyor
**Durum: ÇÖZÜLDÜ**

`docker-compose.yaml` ve `docker-compose.dev.yaml` build arg listelerinden `NEXT_PUBLIC_SAFE_SIGNER_1/2/3` kaldırılmış. İmzacı adresleri artık DB'de yönetiliyor.

#### PERF-002 — Webhook'ta Her Çağrıda Full Payload Log'lama
**Durum: ÇÖZÜLDÜ** (BUL-012 ile aynı)

#### PERF-003 — Her Webhook Çağrısında DB'den Known Contracts Sorgusu
**Durum: ÇÖZÜLDÜ**

`contracts-cache.ts` (yeni dosya) 60 saniyelik TTL ile in-memory cache sağlıyor. `getCachedKnownContracts()` webhook işlemede, `getCachedKnownContract(address)` event alert kontrolünde kullanılıyor. Factory webhook'ta `addKnownContract()` sonrası `invalidateContractsCache()` çağrılarak cache anında geçersiz kılınıyor.

#### PERF-004 — SSE Bağlantı Sayısı Sınırsız
**Durum: ÇÖZÜLDÜ**

`sse-emitter.ts`'de `MAX_SSE_CONNECTIONS = IS_PROD ? 50 : 200` tanımlanmış. `setMaxListeners(MAX_SSE_CONNECTIONS + 10)` her iki emitter için ayarlanmış. Slot acquire/release mekanizması mevcut.

#### PERF-005 — checkEventAlert Her Event İçin Ayrı DB Sorgusu
**Durum: ÇÖZÜLDÜ**

`event-alerts.ts`, `getKnownContract()` yerine `getCachedKnownContract()` kullanıyor. Backfill sırasında yüzlerce event işlenirken N adet DB sorgusu önleniyor.

#### PERF-007 — Known Contracts Endpoint'i Önbellekleme Yok
**Durum: ÇÖZÜLDÜ**

`known-contracts.ts` route'una `Cache-Control: public, max-age=30, stale-while-revalidate=60` header'ı eklenmiş. BFF proxy bu header'ı downstream'e geçiriyor.

#### E-01 — Dashboard Kimlik Doğrulama Eksik
**Durum: ÇÖZÜLDÜ**

SIWE (Sign-In With Ethereum) + JWT tabanlı tam auth sistemi uygulanmış. `middleware.ts` Edge Runtime'da çalışıyor. Challenge/verify/me/logout endpoint'leri mevcut. Admin yönetimi (`/api/auth/admins`) JWT korumalı.

#### E-02 — Worker API Global Rate Limiting Eksik
**Durum: ÇÖZÜLDÜ**

`rate-limiter.ts` (yeni dosya) üç preset tanımlıyor: `readLimiter` (prod: 120/dk), `sseLimiter` (prod: 5dk'da 15), `healthLimiter` (prod: 30/dk). Dev'de sseLimiter atlanıyor (HMR reconnect döngüsü için). Express-rate-limit `standardHeaders: true` ile RFC uyumlu `RateLimit-*` header'ları dönüyor.

#### E-04 — Güvenlik HTTP Başlıkları Eksik
**Durum: ÇÖZÜLDÜ** (BUL-005 ile aynı)

#### E-07 — Startup Env Doğrulama Eksik
**Durum: ÇÖZÜLDÜ**

`validate-env.ts` (yeni dosya) worker başlamadan önce kritik değişkenleri kontrol ediyor. Eksik veya geçersiz değerde `process.exit(1)`. `JWT_SECRET < 32 karakter` her ortamda hata. `CORS_ORIGIN` prod'da zorunlu.

#### E-09 — Known Contracts In-Memory Cache Eksik
**Durum: ÇÖZÜLDÜ** (PERF-003 ile aynı)

#### E-10 — Request Body Boyut Limiti Eksik
**Durum: ÇÖZÜLDÜ**

`server.ts`'de tüm JSON endpoint'lere `json({ limit: '512kb' })` uygulanmış. Webhook endpoint'i için özel `text({ type: "*/*", limit: "2mb" })` (payload boyutu göz önüne alınarak).

#### E-11 — Audit Log Erişim Yetki Kısıtlaması
**Durum: ÇÖZÜLDÜ**

`/api/audit-log`, `/api/address-book`, `/api/deploy-intents` rotaları artık `jwtAuthMiddleware` gerektiriyor. Eski API key bazlı auth kaldırılmış.

---

### 1.2 Kısmen Çözülen Bulgular ⚠️

#### BUL-001 — Gerçek Gizli Anahtarlar Kaynak Kodda
**Durum: KISMI**

`.gitignore`'da `.env` ve `.env.*` pattern'leri ile `infra/.env` ve `apps/**/.env.local` dosyaları commit koruması altında. Ancak disk üzerindeki `infra/.env` dosyası analiz edildiğinde şu değerlerin **aynı kaldığı** görülmektedir:

- `NEXT_PUBLIC_ALCHEMY_API_KEY=9IMygUhLhuDAnDaALVuvQ-tPPo8-9vQ5` — audit'teki değerle aynı, **rotate edilmemiş**
- `NEXT_PUBLIC_THIRDWEB_CLIENT_ID=21f36dd04987bf4df5800e0609931856` — audit'teki değerle aynı, **rotate edilmemiş**
- `NGROK_AUTHTOKEN`, `SLACK_ALERT_WEBHOOK_URL`, `ETHERSCAN_SEPOLIA_API_KEY` — plaintext
- `SAFE_API_KEY` — yeni JWT değeri (farklı), muhtemelen rotate edilmiş
- `AUDIT_LOG_API_KEY` — kaldırılmış (JWT auth'a geçildiği için) ✅
- `POSTGRES_PASSWORD=teyzesidefterdarolan` — Türkçe cümle, kriptografik olarak güvensiz, **değiştirilmemiş**

Secrets vault entegrasyonu yapılmamış; değerler hâlâ düz metin dosyalarda.

#### BUL-003 — Safe Transaction Service Proxy Korumasız
**Durum: KISMI**

`safe-tx-service/[...path]/route.ts`'e önemli güvenlik katmanları eklenmiş:
- `auth-token` cookie kontrolü → eksikse 401
- In-memory rate limiter (60 istek/60s, per `x-admin-address`)
- `PUT`, `PATCH` metodları engellendi (405), yalnızca `GET`, `POST`, `DELETE` izinli
- Path traversal pattern'leri reddediliyor
- Path'in `tx-service` ile başlaması zorunlu

**Kalan sorunlar:**
- Rate limiter process-local in-memory `Map` — process restart'ta sıfırlanır, multi-instance çalışmaz
- `DELETE` metodu hâlâ açık — Safe proposal'ları silinebilir
- Worker BFF proxy (`/api/worker/`) ile kıyaslandığında middleware.ts JWT kontrolüne güveniyor; worker-proxy'nin çift katman (middleware + BFF) korumasına kıyasla tek katman

#### BUL-009 — CORS Yapılandırması
**Durum: KISMI**

`validate-env.ts` production'da `CORS_ORIGIN` eksikse `process.exit(1)` veriyor. Bu sorunu kaynakta önlüyor. Ancak:
- `/api/webhook` için `cors({ origin: "*" })` hâlâ mevcut (server-to-server webhook için teknik olarak gereksiz ama işlevsel zarar vermiyor)
- Global app CORS'u `CORS_ORIGIN ?? "http://localhost:5173"` — validate-env prod'da zorunlu tuttuğu için bu fallback'e düşmez, ancak kod okunurken yanıltıcı olabilir

#### BUL-011 — Boş Body Webhook Bypass'ı
**Durum: KISMI**

`routes/webhook.ts`'de `x-alchemy-signature` header'ının varlığı `body` kontrolünden önce yapılıyor (header yoksa → 401). Ancak signature header mevcut ve body boşsa, imza doğrulaması çalıştırılmadan `200 OK` dönüyor. Bu Alchemy health check davranışı olarak bilinçli bırakılmış (yorum satırında belirtilmiş), ancak body boş olsa bile imza doğrulamasının yapılması daha güvenli olurdu.

#### BUL-013 — SafeEqual Uzunluk Bilgisi Timing Sızıntısı
**Durum: KISMI / İLGİSİZ**

Audit log, address book, deploy-intents route'ları artık JWT auth kullanıyor. Eski API key bazlı `safeEqual` fonksiyonu bu route'larda artık kullanılmıyor. Bununla birlikte `safeEqual` benzeri bir implementasyonun başka yerde kullanılıp kullanılmadığı kontrol edilmeli.

#### E-03 — HTTPS Zorlama + TLS
**Durum: KISMI / HOSTING BAĞIMLI**

`next.config.js`'de prod CSP'ye `upgrade-insecure-requests` eklenmiş ve HSTS header'ı var. Ancak gerçek TLS termination bir reverse proxy veya hosting platformu tarafından sağlanmalı; bu codebase içinde nginx/Caddy konfigürasyonu yok. Docker compose'da TLS'yi sonlandıracak bir servis tanımlı değil.

#### E-05 — Secrets Vault Entegrasyonu
**Durum: ÇÖZÜLMEDI**

Tüm sırlar hâlâ `.env` dosyalarında düz metin. Doppler, AWS Secrets Manager, HashiCorp Vault gibi bir vault çözümü entegre edilmemiş.

#### E-06 — Dağıtık Backfill Kilidi
**Durum: ÇÖZÜLMEDI**

`backfill-lock.ts` hâlâ in-memory boolean. Worker yeniden başlarsa kilit sıfırlanır, birden fazla worker instance çalışırsa çakışma riski var. Redis veya DB advisory lock uygulanmamış.

#### E-08 — PostgreSQL SSL/TLS Bağlantısı
**Durum: KISMI**

`docker-compose.yaml` ve `docker-compose.dev.yaml`'da `DATABASE_URL`'e `?sslmode=${POSTGRES_SSL_MODE:-disable}` eklendi. Bu, `POSTGRES_SSL_MODE=require` ile prod'da SSL etkinleştirilebileceği anlamına geliyor. Ancak:
- Varsayılan hâlâ `disable`
- `validate-env.ts`'de `POSTGRES_SSL_MODE` için bir kontrol yok
- Postgres container'da SSL yapılandırması yok; cloud DB (RDS, Supabase, Neon) kullanılıyorsa dışarıdan sağlanması gerekiyor

#### E-12 — GDPR/KVKK Uyum Değerlendirmesi
**Durum: ÇÖZÜLMEDI**

Cüzdan adresleri, audit log kayıtları, address book verileri için veri saklama politikası, silme hakkı ve şifreleme değerlendirmesi yapılmamış.

#### PERF-006 — Spike Tracking Verileri Bellek Tabanlı
**Durum: ÇÖZÜLMEDI**

`event-alerts.ts`'deki `refundSpikeByContract`, `proceedsPaidSpikeByContract`, `v1Web2RefundSpikeByContract` Map'leri hâlâ in-memory. Worker restart sonrası spike tespiti sıfırdan başlıyor.

#### PERF-008 — includeSiblings Default True
**Durum: ÇÖZÜLMEDI**

`events.ts` route'unda `includeSiblings` varsayılan değeri `true`. Tip filtresi ile sorgu yapıldığında aynı transaction'daki tüm event'ler ikinci sorgu ile çekiliyor. Dashboard hook'u da `includeSiblings=false` değilse true gönderiyor.

---

### 1.3 Çözülmeyen / İlgisizleşen Bulgular

| Bulgu | Durum | Not |
|---|---|---|
| BUL-018 (Alchemy Notify Token) | Devam | Token hâlâ env'de düz metin; vault ile çözülmeli |
| GİZ-003 (Audit Log Kişisel Veri) | Kısmen | Auth kısıtlandı ✅, GDPR değerlendirmesi yok ❌ |
| GİZ-004 (Address Book Kişisel Veri) | Kısmen | Auth kısıtlandı ✅, veri saklama politikası yok ❌ |

---

## 2. Yeni Tespit Edilen Kritik Sorunlar (Audit'te Yer Almayan)

### YENİ-001 🔴 KRITIK — Worker Port 3000 Prod Compose'da Dışarıya Açık

**Konum:** `infra/docker-compose.yaml`

```yaml
worker:
  ports:
    - "3000:3000"   # Hem dev hem PROD compose'da açık
```

**Sorun:**  
BFF proxy mimarisinin temel amacı, tüm client erişiminin dashboard üzerinden geçmesini sağlamak ve worker'ı doğrudan erişimden izole etmektir. Ancak `docker-compose.yaml` (production) worker portunu host'a bağlamakta, bu da BFF'in tüm güvenlik katmanlarını (middleware.ts JWT kontrolü + BFF auth forwarding) bypass eden doğrudan `http://<sunucu-ip>:3000` erişimine olanak tanımaktadır.

**Saldırı senaryosu:**  
- Worker URL'i (`sunucu-ip:3000`) bilinirse `POST /api/webhook/artsense` HMAC bypass denenebilir
- `/api/health` metadata alınabilir (prod'da minimal ama yine de bilgi)
- Brute-force rate limiting üzerinden JWT token kırmaya çalışılabilir

**Düzeltme:**
```yaml
# worker servisinden ports kaldırılmalı:
worker:
  # ports kaldırıldı — yalnızca Docker iç ağından (dashboard BFF'ten) erişilebilir
  expose:
    - "3000"   # Yalnızca internal Docker network'e expose
```

---

### YENİ-002 🔴 KRITIK — infra/.env Gerçek Credential'ları İçeriyor (Kısmen Rotate Edilmemiş)

**Konum:** `infra/.env`

**Sorun:**  
`infra/.env` gitignore kapsamında olduğu için commit edilmiyor, ancak disk üzerindeki değerler analiz edildiğinde BUL-001'de bahsedilen Alchemy API key ve Thirdweb client ID'nin hâlâ aynı olduğu görülmektedir. Audit'ten bu yana 24 saati aşkın süre geçmiş, bu credential'lar rotate edilmemiş demektir.

Ayrıca dikkat çekici değerler:
- `POSTGRES_PASSWORD=teyzesidefterdarolan` — Türkçe bir cümle ifadesi; hem kısa hem de dictionary saldırılarına açık
- `NGROK_AUTHTOKEN` — ngrok hesabına tam erişim verir; sızdırılırsa saldırgan kendi tünel'lerine yönlendirme yapabilir
- `SAFE_API_KEY` — Safe API JWT; hesabın tüm multisig işlemlerine yazma izni içerebilir

**Düzeltme:**
```bash
# Tüm anahtarları derhal döndürün:
# 1. Alchemy Dashboard → API Keys → Regenerate
# 2. Thirdweb Dashboard → Settings → Regenerate Client ID
# 3. Safe Auth Service → Revoke current JWT, issue new one
# 4. Alchemy Webhook Signing Keys → Regenerate (3 adet)
# 5. ngrok → Dashboard → Authtoken → Regenerate

# Güvenli parola üretimi:
openssl rand -hex 32   # POSTGRES_PASSWORD için
openssl rand -hex 64   # JWT_SECRET için
```

---

### YENİ-003 🟠 YÜKSEK — BFF Worker Proxy Method/Path Kısıtlaması Yok

**Konum:** `apps/dashboard/app/api/worker/[...path]/route.ts`

**Sorun:**  
BFF proxy `GET`, `POST`, `PATCH` metodlarını herhangi bir path kısıtlaması olmaksızın worker'a iletmektedir. Worker seviyesinde JWT koruması mevcuttur; ancak BFF katmanında hangi path'lerin hangi metotlara izin verdiğine dair bir allowlist bulunmamaktadır.

Örnek: `PATCH /api/worker/alerts/read-all` ile tüm alert'ler okundu işaretlenebilir. Bu JWT authentication gerektiriyor (iyi), ancak BFF proxysi hangi admin hangi işlemi yapabilir sorusuna cevap vermiyor (yetkilendirme/authorization yoktur). Worker da aynı şekilde yalnızca authentication yapıp yetkilendirme yapmıyor.

**Not:** Bu sistemin admin-only bir panel olduğu düşünüldüğünde risk düşük, ancak ileride çoklu admin rol sistemi gerekirse önemli hale gelecek.

---

### YENİ-004 🟠 YÜKSEK — health/detail Error Handler'da Hata Mesajı Açık

**Konum:** `apps/worker/src/routes/health.ts`, satır 111

```typescript
// detailRouter catch bloğu — NODE_ENV kontrolü YOK
message: error instanceof Error ? error.message : "Unknown error",
```

**Sorun:**  
`publicRouter`'ın catch bloğu iç detayları gizlerken, `detailRouter`'ın catch bloğu `error.message`'ı her zaman (prod dahil) döndürmektedir. JWT gerektirmesi bu riski azaltıyor; ancak `server.ts`'deki global error handler ile tutarsız bir davranış.

---

### YENİ-005 🟠 YÜKSEK — JWT Token Revocation Eksik Coverage

**Konum:** `apps/dashboard/middleware.ts`

**Sorun:**  
`middleware.ts` yalnızca JWT imzasını doğruluyor (DB sorgusu yok — hız için bilinçli). DB revocation kontrolü "kritik route handler'larda" yapıldığı belirtilmiş. Ancak worker BFF proxy `jwtAuthMiddleware`'inin her istekte `isActiveAdmin` DB kontrolü yapıp yapmadığı kritik önem taşıyor.

Senaryo: Admin kaldırıldığında (veya devre dışı bırakıldığında), JWT süresi dolana kadar (token expiry'ye kadar) worker API'lerine erişim devam edebilir — eğer `jwtAuthMiddleware` her istekte DB revocation kontrolü yapmıyorsa.

Worker middleware'inin (`middleware/auth.ts`) her istekte `isActiveAdmin` DB kontrolü yaptığı bildirilmiş. Bu doğrulanmalı ve expiry süresi gözden geçirilmeli.

---

### YENİ-006 🟠 YÜKSEK — Yapılandırılmış Log Sistemi (Structured Logging) Yok

**Durum:** Tüm uygulama katmanlarında `console.log/error/warn` kullanılıyor.

**Sorunlar:**
- Üretim log yönetim sistemleriyle (Datadog, Loki, CloudWatch) entegrasyon zorlaşır
- Log level'ları (`debug`, `info`, `warn`, `error`) programatik olarak kontrol edilemiyor
- Yapılandırılmamış log'lar PII (cüzdan adresi, tx hash) içerip içermediği denetlenemiyor
- Log rotation ve boyut yönetimi yoktur
- Timestamp formatları tutarsız olabilir

**Önerilen:** pino (performanslı, Next.js ile uyumlu) veya winston

---

### YENİ-007 🟡 ORTA — Prod Compose'da Ngrok Servisi

**Konum:** `infra/docker-compose.yaml`

```yaml
ngrok:
  command: http dashboard:5173 --log=stdout
```

**Sorun:**  
Dashboard artık JWT ile korunsa da ngrok production ortamında kullanılmamalıdır:
- Ngrok URL'leri değişebilir (free tier), production'da tutarsızlık yaratır
- Ngrok trafiği ngrok sunucularından geçer — veri gizliliği açısından sorunlu
- Proper production kurulumu: nginx/Caddy/Traefik + Let's Encrypt TLS sertifikası

---

### YENİ-008 🟡 ORTA — NEXT_PUBLIC_API_URL BFF Fallback Zincirine Dahil

**Konum:** `apps/dashboard/app/api/worker/[...path]/route.ts`, satır 29-32

```typescript
const WORKER_API_URL =
  process.env.WORKER_API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??   // build-time embedded public var!
  "http://localhost:3000";
```

**Sorun:**  
`NEXT_PUBLIC_API_URL` bir build-time public değişkenidir — tarayıcı bundle'ına gömülür. Server-side BFF proxy'nin bu değişkene fallback etmesi, client-side ve server-side URL'lerinin birbirinin yerine geçmesine yol açabilir. Prod'da `WORKER_API_URL=http://worker:3000` set edilmesi bu fallback'e düşmeyi önler; ancak konfigürasyon hatası durumunda yanlış URL kullanılabilir.

`validate-env.ts`'de `WORKER_API_URL` (dashboard tarafında) henüz doğrulanmıyor.

---

### YENİ-009 🟡 ORTA — Dockerfile Güvenlik Eksiklikleri (Bilinmiyor)

**Konum:** `apps/dashboard/Dockerfile`, `apps/worker/Dockerfile` (analiz edilmedi)

Doğrulanması gereken konular:
- Container'ların `root` yerine non-root kullanıcıyla çalışması (`USER node` veya özel user)
- Multi-stage build ile geliştirme bağımlılıkları production image'dan çıkarılmış mı?
- `COPY --chown` ile dosya sahipliği
- `.dockerignore` dosyalarının güncel ve kapsamlı olması
- Base image sürümü pinned mi? (`node:20-alpine` gibi)

---

### YENİ-010 🟡 ORTA — Prisma Connection Pool Konfigürasyonu Yok

**Sorun:**  
Prod ortamında yük altında Prisma default connection pool ayarları yetersiz kalabilir. Özellikle:
- Worker'da webhook + backfill + SSE eşzamanlı çalışırken DB bağlantı havuzu tükenebilir
- Dashboard'da auth route'ları doğrudan Prisma kullanıyor; BFF proxy ile aynı anda çok sayıda istek gelebilir
- `DATABASE_URL`'de `connection_limit` ve `pool_timeout` parametreleri tanımlı değil

**Önerilen:**
```
DATABASE_URL=postgresql://...?connection_limit=10&pool_timeout=10
```

---

### YENİ-011 🟡 ORTA — CORS Origin Konfigürasyonu: Worker BFF Akışında Gereksizlik

**Sorun:**  
Dashboard client → Dashboard BFF proxy → Worker akışında, worker'ın CORS konfigürasyonu (`CORS_ORIGIN`) teorik olarak sadece server-to-server iletişim için geçerlidir ve tarayıcı direkt worker'a erişemez. Ancak bu, tüm client-side kod'un BFF üzerinden gittiğini varsayar.

`lib/api.ts`'de `fetchSystemStatus` fonksiyonu `getApiBaseUrl()` + `/api/health` ile doğrudan worker URL'i kullanıyor. Eğer `NEXT_PUBLIC_API_URL` browser'dan erişilebilir bir URL ise bu cross-origin istek CORS ile engellenebilir. İncelenmeli.

---

### YENİ-012 🟡 ORTA — Circuit Breaker / Retry Stratejisi Yok

**Sorun:**  
Alchemy, Etherscan, Slack, Safe API gibi dış servislere yapılan çağrılarda circuit breaker pattern uygulanmamış. Bu servislerin birisi geçici down olduğunda:
- Backfill Etherscan çağrıları timeout'a kadar bekler → worker thread'i bloke edebilir
- Slack notification hataları request zincirini etkileyebilir
- Safe TX proxy çağrıları aniden yavaşlayabilir

---

## 3. Dev → Staging/Prod Geçiş Rehberi

### 3.1 Ön Koşullar — Geçiş Öncesi Zorunlu Adımlar

```
[ ] 1. Tüm credential'ları rotate et (YENİ-002 + BUL-001)
[ ] 2. Worker portunu prod compose'dan kapat (YENİ-001)
[ ] 3. Prod için reverse proxy konfigürasyonu hazırla (nginx/Caddy)
[ ] 4. Domain ve TLS sertifikası temin et (Let's Encrypt veya commercial)
[ ] 5. Prod DB sunucusunu hazırla (cloud DB önerilir: Supabase, Neon, RDS)
[ ] 6. Prod ortam dosyalarını oluştur (infra/.env.prod veya vault)
```

---

### 3.2 Secrets Rotasyon ve Yönetimi

```bash
# Her credential için rotate:
# Alchemy → Dashboard → API Keys sekmesi
# Thirdweb → Dashboard → Settings → API Keys
# Safe → Safe Auth Service → revoke + reissue
# Alchemy Webhook Signing Keys (3 adet) → Webhooks sekmesi

# Kriptografik güvenli değerler üret:
openssl rand -hex 32   # POSTGRES_PASSWORD
openssl rand -hex 64   # JWT_SECRET (128 karakter)

# Alchemy API key'i için domain whitelist:
# Dashboard → API Keys → Allowed Domains → production domain ekle

# Thirdweb client ID için domain whitelist:
# Dashboard → Settings → API Keys → Allowed Domains

# Opsiyonel vault entegrasyonu:
# Doppler: doppler setup && doppler run -- docker compose up
# AWS Secrets Manager + ecs-vault-env sidecar
```

---

### 3.3 İnfrastruktur Değişiklikleri

**Worker port'unu kapat (`docker-compose.yaml`):**
```yaml
worker:
  expose:
    - "3000"     # Sadece iç ağa, host'a değil
  # ports bloğunu kaldır
```

**Ngrok'u kaldır, nginx/Caddy ekle (`docker-compose.yaml`):**
```yaml
# ngrok servisi kaldırılır

caddy:
  image: caddy:2-alpine
  ports:
    - "80:80"
    - "443:443"
  volumes:
    - ./Caddyfile:/etc/caddy/Caddyfile
    - caddy_data:/data
  depends_on:
    - dashboard
```

**Örnek Caddyfile:**
```caddyfile
dashboard.artsense.xyz {
    reverse_proxy dashboard:5173
}
```

**PostgreSQL SSL (`infra/.env.prod`):**
```env
POSTGRES_SSL_MODE=require
DATABASE_URL=postgresql://artsense:${POSTGRES_PASSWORD}@<cloud-db-host>:5432/artsense_prod?sslmode=require
```

---

### 3.4 Ortam Değişkenleri — Prod'a Özgü Ayarlar

```env
# === KRİTİK — Her değer rotate edilmeli ===

NODE_ENV=production

# Auth
JWT_SECRET=<openssl rand -hex 64 ile üretilmiş, MIN 64 karakter>

# Database
POSTGRES_PASSWORD=<openssl rand -hex 32>
POSTGRES_SSL_MODE=require
DATABASE_URL=postgresql://artsense:${POSTGRES_PASSWORD}@<db-host>:5432/artsense_prod?sslmode=require

# CORS — prod dashboard domain'i
CORS_ORIGIN=https://dashboard.artsense.xyz

# SIWE domain — JWT'nin aud claim'i ve login form için
NEXT_PUBLIC_APP_URL=https://dashboard.artsense.xyz

# Worker iç URL (Docker container-to-container)
WORKER_API_URL=http://worker:3000

# Alchemy (domain whitelist yapıldıktan sonra)
NEXT_PUBLIC_ALCHEMY_API_KEY=<yeni key>
ALCHEMY_ARTSENSE_WEBHOOK_SIGNING_KEY=<yeni key>
ALCHEMY_FACTORY_WEBHOOK_SIGNING_KEY=<yeni key>
ALCHEMY_ARTSENSE_V1_WEBHOOK_SIGNING_KEY=<yeni key>
ALCHEMY_NOTIFY_TOKEN=<yeni token>

# Thirdweb (domain whitelist sonrası)
NEXT_PUBLIC_THIRDWEB_CLIENT_ID=<yeni key>
THIRDWEB_CLIENT_ID=<yeni key>

# Safe
SAFE_API_KEY=<yeni JWT>

# Etherscan
ETHERSCAN_SEPOLIA_API_KEY=<yeni key>

# Slack
SLACK_ALERT_WEBHOOK_URL=<yeni webhook>

# Ngrok — PRODUCTION'DA KULLANILMAMALI
# NGROK_AUTHTOKEN kaldır
```

---

### 3.5 Veritabanı Geçişi

```bash
# 1. Prod DB'yi hazırla (cloud provider'da instance oluştur)
# 2. Migrations'ı uygula (migrate deploy, migrate dev değil):
DATABASE_URL=<prod-url> npx prisma migrate deploy

# 3. İlk admin'i bootstrap et:
# INITIAL_ADMIN_ADDRESS ve INITIAL_ADMIN_LABEL env'e ekle
# Worker ilk başlangıçta bootstrapInitialAdmin() çağırır
# Başarıyla eklendikten sonra bu iki değişkeni kaldır

# 4. Seed data (gerekirse):
DATABASE_URL=<prod-url> npx prisma db seed
```

---

### 3.6 Alchemy Webhook Konfigürasyonu

```
[ ] Prod deployment URL'i belli olduğunda:
    - Alchemy Dashboard → Webhooks → ArtSense webhook URL'ini güncelle:
      https://dashboard.artsense.xyz/api/webhook/artsense (ya da ngrok yerine gerçek URL)
    - Factory webhook URL'ini güncelle:
      https://dashboard.artsense.xyz/api/webhook/factory
    - ArtSenseV1 webhook URL'ini güncelle (varsa)
    - Her webhook için yeni signing key üret

[ ] ALCHEMY_ARTSENSE_WEBHOOK_SIGNING_KEY → .env.prod'a yaz
[ ] ALCHEMY_FACTORY_WEBHOOK_SIGNING_KEY → .env.prod'a yaz
[ ] Custom webhook variable (contract addresses) → production'da test et
```

---

### 3.7 SIWE / Auth Akışı Doğrulaması

```
[ ] NEXT_PUBLIC_APP_URL=https://dashboard.artsense.xyz ayarlı
[ ] middleware.ts JWT_SECRET, worker jwtAuthMiddleware JWT_SECRET ile AYNI
[ ] Dashboard'da /login sayfasına eriş, MetaMask/Safe wallet ile giriş yap
[ ] auth-token cookie'nin httpOnly, secure, sameSite=lax olarak set edildiğini doğrula
[ ] JWT expiry süresi kabul edilebilir mi? (örn. 24 saat, 7 gün)
[ ] Admin revocation: DB'den admin sil → aynı JWT ile istek yap → 401 gelmeli
[ ] /api/auth/me ile session durumunu kontrol et
```

---

### 3.8 SSE ve BFF Proxy Testi

```
[ ] /api/worker/events/stream üzerinden SSE bağlantısı kur
    - Browser DevTools → Network → EventStream veya curl ile test et
[ ] SSE bağlantısında JWT yokken 401 geldiğini doğrula
[ ] sseLimiter: 5dk'da 15'ten fazla bağlantı kurulmaya çalışıldığında 429 geldiğini doğrula
[ ] Bağlantı kopunca exponential backoff yeniden bağlanmanın çalıştığını doğrula
[ ] Worker yeniden başladığında SSE istemcilerinin yeniden bağlandığını doğrula
[ ] MAX_SSE_CONNECTIONS=50 limitini test et (50'yi geç → 503 beklenir)
```

---

### 3.9 Webhook Akışı Testi

```
[ ] Alchemy Webhook test payload gönder → DB'ye yazıldığını doğrula
[ ] Geçersiz signature ile webhook gönder → 401 gelmeli
[ ] Signature header'sız istek → 401 gelmeli
[ ] POST /api/events/backfill → JWT olmadan doğrudan → 401 gelmeli
[ ] POST /api/events/backfill → JWT ile BFF üzerinden → başarılı olmalı
[ ] Factory webhook → yeni kontrat eklendikten sonra knownContracts cache'inin invalidate edildiğini doğrula
```

---

### 3.10 Güvenlik HTTP Başlıkları Kontrolü

```bash
# Headers'ı kontrol et:
curl -I https://dashboard.artsense.xyz

# Beklenen yanıt başlıkları:
# strict-transport-security: max-age=63072000; includeSubDomains; preload
# x-frame-options: DENY
# x-content-type-options: nosniff
# referrer-policy: strict-origin-when-cross-origin
# permissions-policy: camera=(), microphone=(), geolocation=()
# content-security-policy: default-src 'self'; script-src 'self' 'unsafe-inline'; ...
```

---

### 3.11 Rate Limiter ve DoS Koruması Testi

```
[ ] GET /api/events → 120'den fazla istek/dk → 429 gelmeli (prod'da)
[ ] GET /api/health → 30'dan fazla istek/dk → 429 gelmeli
[ ] express-rate-limit proxy trust: Eğer nginx arkasındaysa trust proxy ayarı gerekebilir
    app.set('trust proxy', 1);  — IP'nin doğru alınması için
    (rate-limiter.ts'e eklenebilir)
```

---

### 3.12 Monitoring ve Alerting Kurulumu

```
[ ] UptimeRobot/Pingdom → GET /api/health endpoint'ini izle (1 dk aralık)
[ ] Sentry DSN → worker ve dashboard'a ekle (YENİ-006 önerisine paralel)
[ ] Log aggregation → Loki + Grafana veya Datadog
[ ] DB backup otomasyonu → günlük snapshot, 7 gün retention
[ ] Disk kullanımı alarmi (PostgreSQL volume için)
[ ] Slack alert webhook testi → manuel alert tetikle
```

---

### 3.13 Prod Öncesi Kontrol Listesi (Özet)

```
Secrets & Konfigürasyon:
[ ] Tüm API anahtarları rotate edildi
[ ] POSTGRES_PASSWORD kriptografik olarak güvenli (openssl rand -hex 32)
[ ] JWT_SECRET min 64 karakter (openssl rand -hex 64)
[ ] CORS_ORIGIN production domain
[ ] NODE_ENV=production tüm servislerde
[ ] NEXT_PUBLIC_APP_URL production HTTPS URL'i
[ ] WORKER_API_URL=http://worker:3000 (internal)
[ ] DATABASE_URL SSL parametresi içeriyor

İnfrastruktur:
[ ] Worker portu (3000) host'a açık DEĞİL
[ ] PostgreSQL portu (5432) host'a açık DEĞİL
[ ] Ngrok servis production compose'dan kaldırıldı
[ ] Reverse proxy (nginx/Caddy) TLS ile yapılandırıldı
[ ] HTTPS → HTTP redirect aktif
[ ] Alchemy webhook URL'leri production domain'e güncellendi
[ ] Prisma migrations uygulandı (migrate deploy)
[ ] İlk admin bootstrap tamamlandı, INITIAL_ADMIN_* env'den kaldırıldı

Güvenlik:
[ ] Güvenlik HTTP başlıkları browser ile doğrulandı
[ ] SIWE login akışı end-to-end test edildi
[ ] JWT revocation testi yapıldı
[ ] SSE auth testi yapıldı (JWT olmadan 401)
[ ] Backfill auth testi yapıldı (JWT olmadan 401)
[ ] Webhook imza doğrulama testi yapıldı (geçersiz sig → 401)
[ ] Rate limiter testi yapıldı

Performans & Operasyon:
[ ] Known contracts cache çalışıyor (webhook'ta DB sorgusu yok)
[ ] SSE connection limit çalışıyor (50 üzeri → 503)
[ ] Health endpoint izleme kuruldu
[ ] Backup stratejisi belirlendi ve test edildi
[ ] Structured logging (pino/winston) — opsiyonel ama önerilir
[ ] Prisma connection pool prod yükü için ayarlandı
```

---

## 4. Öncelik Matrisi — Üretime Geçmeden Önce

### Zorunlu (Blokerlere Girebilecek Sorunlar)

| # | Sorun | Kategori | İşlem |
|---|---|---|---|
| 1 | Worker port 3000 prod'da açık (YENİ-001) | Güvenlik | `docker-compose.yaml`'dan ports kaldır |
| 2 | Tüm credential'ların rotate edilmesi (BUL-001 + YENİ-002) | Güvenlik | Her platform'dan yenile |
| 3 | POSTGRES_PASSWORD güvenli değil | Güvenlik | `openssl rand -hex 32` |
| 4 | Reverse proxy + TLS (E-03) | Güvenlik | nginx/Caddy konfigürasyonu |
| 5 | Ngrok prod compose'dan kaldırılmalı (YENİ-007) | Güvenlik | Servis bloğunu sil |
| 6 | Alchemy domain whitelist (BUL-001) | Güvenlik | Dashboard'da ekle |
| 7 | Thirdweb domain whitelist (BUL-001) | Güvenlik | Dashboard'da ekle |

### Kısa Vadeli (İlk Ay)

| # | Sorun | Kategori | İşlem |
|---|---|---|---|
| 8 | Yapılandırılmış logging (YENİ-006) | Operasyon | pino entegrasyonu |
| 9 | health/detail error message ifşası (YENİ-004) | Güvenlik | NODE_ENV kontrolü ekle |
| 10 | WORKER_API_URL dashboard validate-env'e ekle (YENİ-008) | Güvenilirlik | Kontrol ekle |
| 11 | Prisma connection pool (YENİ-010) | Performans | DATABASE_URL parametreleri |
| 12 | includeSiblings default false (PERF-008) | Performans | Default değeri değiştir |
| 13 | trust proxy rate-limiter için (YENİ-011 bağlantılı) | Güvenlik | `app.set('trust proxy', 1)` |
| 14 | Dockerfile güvenlik review (YENİ-009) | Güvenlik | Non-root user, multi-stage |

### Orta Vadeli (İlk Çeyrek)

| # | Sorun | Kategori | İşlem |
|---|---|---|---|
| 15 | Secrets vault entegrasyonu (E-05) | Güvenlik | Doppler veya AWS SM |
| 16 | Dağıtık backfill kilidi (E-06) | Güvenilirlik | Redis advisory lock |
| 17 | Spike tracking Redis'e taşı (PERF-006) | Güvenilirlik | Redis counter + TTL |
| 18 | Nonce tabanlı CSP (BUL-005 kalan) | Güvenlik | Next.js nonce impl. |
| 19 | Circuit breaker dış servisler için (YENİ-012) | Güvenilirlik | opossum veya custom |
| 20 | GDPR/KVKK değerlendirmesi (E-12) | Uyum | Hukuki değerlendirme |
| 21 | Sentry entegrasyonu | Operasyon | Error tracking |

---

## 5. Risk Matrisi — Güncel Durum

| Kategori | Kritik | Yüksek | Orta | Çözüldü |
|---|---|---|---|---|
| **Güvenlik** | 2 (YENİ-001, BUL-001 kalan) | 4 (YENİ-003,4,5,7) | 5 | 14 |
| **Gizlilik** | 0 | 1 (E-12 GDPR) | 1 | 4 |
| **Performans** | 0 | 0 | 3 (PERF-006,8, YENİ-010) | 8 |
| **Güvenilirlik** | 0 | 1 (E-06 backfill lock) | 2 (YENİ-009,12) | 3 |
| **TOPLAM** | **2** | **6** | **11** | **29** |

Audit öncesinde 10 kritik bulgu vardı. Şu an **2 kritik** kaldı (worker port açıklığı ve rotate edilmemiş credential'lar) — bunların ikisi de kod değişikliği veya operasyonel adımlarla hızla giderilebilir.

---

*Bu rapor kaynak kodu statik analizi ile üretilmiştir. Dinamik test (penetrasyon testi, yük testi) ayrıca yapılmalıdır.*
