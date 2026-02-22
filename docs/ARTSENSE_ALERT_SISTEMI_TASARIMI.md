# ArtSense Alert Sistemi – Tasarım Dokümanı

**Tarih:** 4 Şubat 2026  
**Durum:** Tasarım ve Planlama  
**Amaç:** Operasyonel ve event tabanlı alert'lerin tanımı, akışları, seviye/tipleri ve UI görüntülemesi

---

## İçindekiler

1. [Genel Bakış](#1-genel-bakış)
2. [Alert Tipi ve Seviye Sistemi](#2-alert-tipi-ve-seviye-sistemi)
3. [Operasyonel Alert'ler](#3-operasyonel-alertler)
4. [Event Tabanlı Alert'ler](#4-event-tabanlı-alertler)
5. [Akış Diyagramları](#5-akış-diyagramları)
6. [UI Görüntüleme Tasarımı](#6-ui-görüntüleme-tasarımı)
7. [Veri Modeli Önerisi](#7-veri-modeli-önerisi)
8. [Bildirim Kanalları](#8-bildirim-kanalları)
9. [Kontrat Event Referansı](#9-kontrat-event-referansı)
10. [Uygulama Adımları](#10-uygulama-adımları)

---

## 1. Genel Bakış

### 1.1 Hedef

- **Tek merkez:** Tüm alert'ler dashboard üzerinden görüntülenir
- **Bildirim:** Alert oluştuğunda Slack ve/veya Email'e de gönderilir
- **Bağımsızlık:** Üçüncü parti monitoring SaaS kullanılmaz
- **Sınırlı senaryo:** Az sayıda, net tanımlı alert kuralı

### 1.2 Alert Kaynakları

| Kaynak | Açıklama |
|--------|----------|
| **Operasyonel** | Worker, webhook, DB, backfill ile ilgili hata veya eşik aşımı |
| **Event tabanlı** | Zincir event'leri işlenirken belirli koşulların sağlanması (büyük withdraw, refund spike vb.) |

### 1.3 Mevcut Altyapı ile Entegrasyon

- **Worker:** Event'leri işlerken alert koşullarını kontrol eder; alert oluşturur
- **SystemStatus:** Webhook/backfill hata durumları zaten takip ediliyor (`webhookLastErrorAt`, `backfillLastErrorAt`); alert sistemi bunu genişletir
- **Problem 1 çözümü:** Retry Queue ve DLQ **kullanılmıyor**. Uygulanan yaklaşım: in-memory retry (1–2 kez, aynı request içinde), tüm denemeler başarısız olursa **Gap Backfill** tetiklenir. Alert'ler bu akışa göre tasarlanır (bkz. [PROBLEM1_WEBHOOK_RELIABILITY_ACIKLAMA.md](./PROBLEM1_WEBHOOK_RELIABILITY_ACIKLAMA.md))

---

## 2. Alert Tipi ve Seviye Sistemi

### 2.1 Alert Tipi (Type)

Alert'ler **kaynağa** göre sınıflandırılır:

| Tip | Kod | Açıklama |
|-----|-----|----------|
| **Operasyonel** | `operational` | Webhook, backfill, DB, worker sağlığı |
| **Event – Finansal** | `event_financial` | Withdraw, Deposit, ProceedsPaid vb. |
| **Event – Satış** | `event_sales` | Purchased, Minted, Refunded, BoughtRefunded |
| **Event – Admin** | `event_admin` | SaleEnabledUpdated, DueDateUpdated vb. |

### 2.2 Severity (Önem Seviyesi)

| Seviye | Kod | Renk (UI) | Bildirim | Açıklama |
|--------|-----|-----------|----------|----------|
| **Kritik** | `critical` | Kırmızı | Slack + Email | Acil müdahale gerektiren durum |
| **Yüksek** | `high` | Turuncu | Slack + Email | Kısa sürede ele alınmalı |
| **Orta** | `medium` | Sarı | Slack | Dikkat edilmesi gereken durum |
| **Düşük** | `low` | Mavi | Yalnızca Dashboard | Bilgi amaçlı |

### 2.3 Örnek Eşleştirme (İlk Uygulama)

| Alert Senaryosu | Tip | Severity |
|-----------------|-----|----------|
| Webhook tüm retry'lardan sonra başarısız (Gap Backfill tetiklendi) | operational | high |
| Gap Backfill hatası | operational | medium |
| Withdraw (her tetiklenme) | event_financial | high |
| Deposit (her tetiklenme) | event_financial | high |
| Refund spike (1 dakikada > 5) | event_sales | high |
| ProceedsPaid spike (1 dakikada > 10) | event_financial | high |
| Purchased (amount > 5) | event_sales | high |
| PaymentTokenUpdated | event_admin | high |
| DueDateUpdated | event_admin | medium |
| SaleEnabledUpdated (açık/kapalı) | event_admin | low |

---

## 3. Operasyonel Alert'ler

### 3.1 Webhook ile İlgili (Problem 1 Akışına Uyumlu)

Problem 1 çözümünde Retry Queue ve DLQ **yok**; in-memory retry (1–2 kez) ve Gap Backfill kullanılıyor. Alert tetikleme noktaları buna göre:

| Senaryo | Tetikleme Koşulu | Severity | Açıklama |
|---------|------------------|----------|----------|
| Webhook tüm retry'lardan sonra başarısız | `processWebhook` 3 denemede (ilk + 2 retry) hep hata verdi; `setWebhookError` çağrıldı | high | Gap Backfill tetiklenir; event'ler zincirden alınacak |
| Webhook iyileşme | `clearWebhookError` çağrıldı (sonraki webhook başarılı oldu) | low | Bilgilendirme |

**Akış:**  
Worker webhook route'unda retry (1–2 kez, in-memory) yapılır. Tüm denemeler başarısız olursa:
1. `setWebhookError(errorMessage)` çağrılır (SystemStatus güncellenir)
2. Gap Backfill tetiklenir (zincirden eksik event'ler çekilir)
3. **Alert tetiklenir** (createAlert – high severity)

### 3.2 Gap Backfill ile İlgili

| Senaryo | Tetikleme Koşulu | Severity |
|---------|------------------|----------|
| Gap Backfill hatası | `setBackfillError` çağrıldı (Gap backfill zincirden veri çekerken hata) | medium |
| Gap Backfill iyileşme | Backfill başarılı, `clearBackfillError` çağrıldı | low |

**Not:** Historical backfill (manuel "Tüm geçmişi yükle") ayrı bir endpoint; günlük gap backfill cron'u veya webhook fail sonrası tetiklenen gap backfill bu alert'leri etkiler.

### 3.3 Veritabanı ve Genel Sağlık

| Senaryo | Tetikleme Koşulu | Severity |
|---------|------------------|----------|
| DB bağlantı hatası | Prisma/DB connection fail | critical |
| Event işleme süresi | Tek batch işleme süresi > X saniye | medium |
| Worker yanıt vermiyor | Health endpoint timeout (dış heartbeat ile) | critical |

**Not:** DB hatası ve worker timeout, worker içinden değil; harici bir health checker (cron, basit script) veya dashboard'dan periyodik health check ile tespit edilebilir. İlk fazda sadece worker içinden tetiklenenler uygulanabilir.

---

## 4. Event Tabanlı Alert'ler

### 4.1 Kontrat Event Listesi (ArtSenseV2Optimized)

Aşağıdaki event'ler kontrat ABI'sında tanımlıdır ve Alchemy webhook ile gelir:

| Event | Args | Alert Potansiyeli |
|-------|------|-------------------|
| **OwnerMinted** | to, quantity | Orta: Rezerv mint; quantity büyükse dikkat |
| **Purchased** | buyer, amount, totalPaid, isOnchainPayment | Düşük: Büyük alım (amount > X) |
| **BoughtRefunded** | buyer, amount, pricePerToken | Orta: Envanter satışı |
| **Minted** | buyer, quantity, totalPaid | Düşük: Yeni mint |
| **Refunded** | owner, tokenId, paidAmount, isOnchainPayment | Yüksek: Refund spike |
| **ProceedsPaid** | user, tokenId, amount, isOnchainPayment | Orta: Proceeds ödemesi |
| **Withdraw** | to, amount | Yüksek: Büyük çekim |
| **Deposit** | from, amount | Orta: Büyük yatırım |
| **SaleEnabledUpdated** | isEnabled | Düşük: Satış açık/kapalı |
| **MaxPerWalletUpdated** | newLimit | Düşük: Admin değişikliği |
| **WalletLimitExclusionUpdated** | wallet, isExcluded | Düşük |
| **PaymentTokenUpdated** | previousToken, newToken | Yüksek: Ödeme token değişti |
| **SaleQuantitiesUpdated** | q1, q2 | Düşük |
| **SalePricesUpdated** | p1, p2 | Düşük |
| **RefundParamsUpdated** | refundFeeBps | Orta |
| **DueDateUpdated** | previousDueDate, newDueDate | Orta |
| **AuctionProceedsPerTokenUpdated** | previousAmount, newAmount | Orta |
| **ContractURIUpdated** | newURI | Düşük |

### 4.2 Event Tabanlı Alert Senaryoları – İlk Uygulama

Aşağıdaki senaryolar ilk implementasyonda uygulanacaktır. Diğer event'ler (OwnerMinted, BoughtRefunded, RefundParamsUpdated vb.) sonradan peyderpey eklenebilir.

#### İlk Uygulama Kapsamı

| Senaryo | Event | Koşul | Severity |
|---------|-------|-------|----------|
| Withdraw | Withdraw | Her tetiklenme (eşik yok) | high |
| Deposit | Deposit | Her tetiklenme (eşik yok) | high |
| Refund spike | Refunded | Son 1 dakikada Refunded sayısı > 5 | high |
| ProceedsPaid spike | ProceedsPaid | Son 1 dakikada ProceedsPaid sayısı > 10 | high |
| Büyük Purchased | Purchased | amount (quantity) > 5 | high |
| Payment token değişimi | PaymentTokenUpdated | Her tetiklenme | high |
| Due date değişimi | DueDateUpdated | Her tetiklenme | medium |
| Satış açık/kapalı | SaleEnabledUpdated | Her tetiklenme (isEnabled true veya false) | low |

#### Sonradan Eklenecek (Şimdilik Hariç)

| Senaryo | Event | Not |
|---------|-------|-----|
| Büyük OwnerMint | OwnerMinted | quantity > X |
| BoughtRefunded | BoughtRefunded | İlgili spike veya eşik |
| RefundParamsUpdated | RefundParamsUpdated | refundFeeBps değişimi |
| MaxPerWalletUpdated, SaleQuantitiesUpdated vb. | Admin event'ler | Opsiyonel |

### 4.3 Eşik Değerleri (İlk Uygulama)

| Parametre | Değer | Açıklama |
|-----------|-------|----------|
| Refund spike eşiği | 5 | Son 1 dakikada Refunded count > 5 |
| ProceedsPaid spike eşiği | 10 | Son 1 dakikada ProceedsPaid count > 10 |
| Spike pencere süresi | 1 dakika | Refund ve ProceedsPaid için |
| Purchased quantity eşiği | 5 | amount (satın alınan adet) > 5 |

Bu değerler config (env veya DB) üzerinden ayarlanabilir olmalıdır.

### 4.4 Spike ve Threshold Implementasyon Notu

**Refund spike & ProceedsPaid spike:** Son 1 dakikadaki event sayısı hesaplanmalı. In-memory yapı:

- `{ eventType: 'Refunded' | 'ProceedsPaid', timestamps: number[] }` — Her event geldiğinde timestamp eklenir, 1 dakikadan eski olanlar temizlenir; count > eşik ise alert.

**Purchased:** `args.amount` (veya quantity) doğrudan kontrattan gelen değerdir; > 5 ise alert.

---

## 5. Akış Diyagramları

### 5.1 Operasyonel Alert Akışı (Webhook Başarısızlık – Problem 1 Akışı)

Problem 1 çözümü: In-memory retry (1–2 kez), DLQ yok.

```
[Alchemy] ---POST /api/webhook---> [Worker]
                                        |
                                        v
                          [processWebhook - 1. deneme]
                                        |
                          +-------------+-------------+
                          |                           |
                     [Başarılı]                  [Hata]
                          |                           |
                          v                           v
                  [clearWebhookError]         [Retry 1] --Hata--> [Retry 2] --Hata-->
                  [200 OK]                          |                    |
                                                   v (Başarılı)         v (Başarısız)
                                            [clearWebhookError]  [setWebhookError]
                                            [200 OK]                    |
                                                                       v
                                                            [Gap Backfill tetikle]
                                                                       |
                                                                       v
                                                            [createAlert(high)]
                                                                       |
                                                                       v
                                                            [DB'ye kaydet, Slack/Email]
```

### 5.2 Event Tabanlı Alert Akışı (Örnek: Withdraw)

```
[Alchemy] ---webhook---> [Worker]
                            |
                            v
                     [parse event]
                            |
                     [event.type === "Withdraw"?]
                            |
                       [Evet]
                            |
                     [createAlert(high, "Withdraw", metadata)]
                            |
                            v
              +-------------+-------------+
              |                           |
        [DB'ye kaydet]            [Slack/Email gönder]
              |                           |
              v                           v
        [SSE ile dashboard'a         [Bildirim gider]
         push - opsiyonel]
```

### 5.3 Alert Oluşturma Genel Akışı

```
[Koşul sağlandı]
       |
       v
[createAlert({ type, severity, message, metadata })]
       |
       v
[DB: alerts tablosuna insert]
       |
       v
[Bildirim dispatcher]
       |
       +---> [Slack webhook] (severity critical, high, medium)
       |
       +---> [Email] (severity critical, high)
       |
       +---> [Dashboard] (tümü – API üzerinden listelenir)
```

---

## 6. UI Görüntüleme Tasarımı

### 6.1 Navigation ve Sayfa

- **Yeni menü öğesi:** "Alerts" veya "Uyarılar"
- **URL:** `/alerts` veya `/dashboard/alerts`
- **Yetki:** Admin/owner; veya tüm giriş yapmış kullanıcılar (iş kuralına göre)

### 6.2 Alert Listesi Görünümü

**Tablo sütunları:**

| Sütun | Açıklama |
|-------|----------|
| Tarih/Saat | Alert oluşturulma zamanı |
| Seviye | Badge (critical=Kırmızı, high=Turuncu, medium=Sarı, low=Mavi) |
| Tip | operational / event_financial / event_sales / event_admin |
| Mesaj | Kısa özet (örn. "Büyük Withdraw: 15.000 USDC") |
| Detay | Metadata (tx hash, amount, contract adresi vb.) – genişletilebilir satır veya modal |
| Okundu | İsteğe bağlı: Kullanıcı "okundu" işaretleyebilir |

**Filtreler:**

- Seviye: critical, high, medium, low, tümü
- Tip: operational, event_financial, event_sales, event_admin
- Tarih aralığı: Son 24 saat, 7 gün, 30 gün
- Okundu/Okunmadı (eğer bu alan varsa)

### 6.3 Dashboard Ana Sayfa Widget'ı

Dashboard ana sayfasında (`/dashboard`) küçük bir "Son Alert'ler" widget'ı:

- Son 5 alert
- Sadece critical ve high
- "Tümünü gör" linki → `/alerts`

### 6.4 Severity Badge Örnekleri

```
critical  → 🔴 Kritik
high      → 🟠 Yüksek
medium    → 🟡 Orta
low       → 🔵 Bilgi
```

### 6.5 Detay Görünümü (Modal veya Ayrı Sayfa)

Tek bir alert tıklandığında:

- Tam mesaj
- Metadata (JSON veya formatlanmış: tx hash, amount, addresses)
- Etherscan linki (tx hash varsa)
- Oluşturulma zamanı
- Bildirim gönderildi mi (Slack/Email) – opsiyonel

### 6.6 Gerçek Zamanlı Güncelleme (Opsiyonel)

- SSE üzerinden yeni alert geldiğinde liste güncellenebilir
- Veya sayfa periyodik (30 sn) refresh ile güncellenir

---

## 7. Veri Modeli Önerisi

### 7.1 Alert Tablosu

```prisma
model Alert {
  id          String   @id @default(uuid())
  type        String   // operational | event_financial | event_sales | event_admin
  severity    String   // critical | high | medium | low
  code        String   // webhook_fail | large_withdraw | refund_spike | ...
  message     String   @db.Text
  metadata    Json?    // txHash, amount, contractAddress, vb.
  readAt      DateTime?  // Kullanıcı okundu işaretlerse
  createdAt   DateTime @default(now())

  @@index([createdAt(sort: Desc)])
  @@index([severity])
  @@index([type])
  @@map("alerts")
}
```

### 7.2 Metadata Örnekleri

**Withdraw / Deposit:**
```json
{
  "eventType": "Withdraw",
  "txHash": "0x...",
  "to": "0x...",
  "amount": "15000000000",
  "amountFormatted": "15000 USDC"
}
```

**Purchased (amount > 5):**
```json
{
  "eventType": "Purchased",
  "txHash": "0x...",
  "buyer": "0x...",
  "amount": 6,
  "totalPaid": "600000000"
}
```

**Refund spike:**
```json
{
  "eventType": "Refunded",
  "count": 6,
  "windowMinutes": 1,
  "lastTxHash": "0x..."
}
```

**ProceedsPaid spike:**
```json
{
  "eventType": "ProceedsPaid",
  "count": 11,
  "windowMinutes": 1
}
```

**Webhook başarısız (tüm retry'lar tükendi):**
```json
{
  "source": "webhook",
  "attempts": 3,
  "lastError": "Database connection timeout"
}
```

**Gap Backfill hatası:**
```json
{
  "source": "gap_backfill",
  "error": "RPC rate limit exceeded"
}
```

---

## 8. Bildirim Kanalları

### 8.1 Slack

- **Incoming Webhook** kullanılır
- Env: `SLACK_ALERT_WEBHOOK_URL`
- Gönderim koşulu: severity critical, high, medium (low opsiyonel)
- Mesaj formatı: Mesaj + metadata kısa özeti + timestamp

### 8.2 Email

- **Resend**, **SendGrid** veya **Nodemailer (SMTP)** ile
- Env: API key veya SMTP ayarları
- Gönderim koşulu: severity critical, high
- Alıcı: Env'de tanımlı `ALERT_EMAIL_RECIPIENTS` (virgülle ayrılmış)

### 8.3 Dashboard

- Tüm alert'ler DB'de; `/api/alerts` endpoint'i ile listelenir
- Filtreleme, sayfalama desteklenir

### 8.4 Bildirim Önleme (Throttling)

- Aynı alert tipi + aynı koşul kısa sürede tekrarlanıyorsa (örn. 5 dk içinde 2. kez "Refund spike") Slack/Email tekrar gönderilmeyebilir
- Veya: "X adet benzer alert oluştu" şeklinde tek mesajda özetlenebilir

---

## 9. Kontrat Event Referansı

ArtSenseV2Optimized.sol event tanımları (args ile):

| Event | Signature | Args |
|-------|-----------|------|
| OwnerMinted | `OwnerMinted(address,uint256)` | to, quantity |
| Purchased | `Purchased(address,uint256,uint256,bool)` | buyer, amount, totalPaid, isOnchainPayment |
| BoughtRefunded | `BoughtRefunded(address,uint256,uint256)` | buyer, amount, pricePerToken |
| Minted | `Minted(address,uint256,uint256)` | buyer, quantity, totalPaid |
| Refunded | `Refunded(address,uint256,uint256,bool)` | owner, tokenId, paidAmount, isOnchainPayment |
| ProceedsPaid | `ProceedsPaid(address,uint256,uint256,bool)` | user, tokenId, amount, isOnchainPayment |
| Withdraw | `Withdraw(address,uint256)` | to, amount |
| Deposit | `Deposit(address,uint256)` | from, amount |
| SaleEnabledUpdated | `SaleEnabledUpdated(bool)` | isEnabled |
| MaxPerWalletUpdated | `MaxPerWalletUpdated(uint256)` | newLimit |
| WalletLimitExclusionUpdated | `WalletLimitExclusionUpdated(address,bool)` | wallet, isExcluded |
| PaymentTokenUpdated | `PaymentTokenUpdated(address,address)` | previousToken, newToken |
| SaleQuantitiesUpdated | `SaleQuantitiesUpdated(uint256,uint256)` | q1, q2 |
| SalePricesUpdated | `SalePricesUpdated(uint256,uint256)` | p1, p2 |
| RefundParamsUpdated | `RefundParamsUpdated(uint96)` | refundFeeBps |
| DueDateUpdated | `DueDateUpdated(uint256,uint256)` | previousDueDate, newDueDate |
| AuctionProceedsPerTokenUpdated | `AuctionProceedsPerTokenUpdated(uint256,uint256)` | previousAmount, newAmount |
| ContractURIUpdated | `ContractURIUpdated(string)` | newURI |

**USDC decimals:** 6. `amount` değerleri 10^6 ile çarpılmış haldedir (örn. 100 USDC = 100_000_000).

---

## 10. Uygulama Adımları

Aşağıdaki adımlar, bu dokümanda tanımlanan alert sisteminin uygulanması için önerilen sıralamadır. Her adım bir sonrakine bağımlıdır.

### 10.1 Veri Modeli ve Migration

1. **Alert tablosu:** `packages/db/prisma/schema.prisma` dosyasına `Alert` modelini ekle (Bölüm 7.1)
2. **Migration:** `npx prisma migrate dev` ile migration oluştur ve uygula
3. **DB client:** `packages/db` içinde `createAlert`, `getAlerts` (filtreli listeleme) fonksiyonlarını ekle

### 10.2 Worker – Alert Servisi

4. **Alert helper:** Worker içinde `lib/alert.ts` (veya benzeri) — `createAlert({ type, severity, code, message, metadata })` fonksiyonu; DB'ye yazar, Slack/Email dispatcher'ı çağırır
5. **Bildirim dispatcher:** Slack webhook ve Email gönderim mantığı (Bölüm 8); env'den `SLACK_ALERT_WEBHOOK_URL`, `ALERT_EMAIL_RECIPIENTS` okunur
6. **Throttling (opsiyonel):** Aynı code + kısa süre tekrarı için bildirim gönderimini sınırla

### 10.3 Operasyonel Alert'ler

7. **Webhook fail alert:** Webhook route'unda `setWebhookError` çağrıldığında `createAlert` tetikle (severity: high, code: `webhook_fail`)
8. **Webhook iyileşme alert:** `clearWebhookError` çağrıldığında `createAlert` tetikle (severity: low, code: `webhook_recovered`)
9. **Gap Backfill alert'leri:** `setBackfillError` → createAlert (medium), `clearBackfillError` → createAlert (low)

### 10.4 Event Tabanlı Alert'ler – İlk Uygulama

10. **Spike cache:** Worker'da in-memory yapı — `Refunded` ve `ProceedsPaid` için son 1 dakikadaki timestamp'leri tut; her event geldiğinde güncelle, 1 dakikadan eski olanları temizle
11. **Event işleme hook'u:** Webhook'tan event parse edildikten sonra, her event tipi için koşul kontrolü:
    - **Withdraw:** Her tetiklenme → createAlert (high)
    - **Deposit:** Her tetiklenme → createAlert (high)
    - **Refunded:** Spike cache'e ekle; count > 5 ise createAlert (high)
    - **ProceedsPaid:** Spike cache'e ekle; count > 10 ise createAlert (high)
    - **Purchased:** `args.amount` (veya quantity) > 5 ise createAlert (high)
    - **PaymentTokenUpdated:** Her tetiklenme → createAlert (high)
    - **DueDateUpdated:** Her tetiklenme → createAlert (medium)
    - **SaleEnabledUpdated:** Her tetiklenme → createAlert (low)

### 10.5 Worker API – Alerts Endpoint

12. **GET /api/alerts:** Query params: `severity`, `type`, `from`, `to`, `limit`, `offset`; DB'den listele, JSON dön

### 10.6 Dashboard – Alerts Sayfası

13. **Alerts sayfası:** `apps/dashboard/app/alerts/page.tsx` (veya `/dashboard/alerts`); tablo: Tarih, Seviye, Tip, Mesaj, Detay (Bölüm 6.2)
14. **Navigation:** Menüye "Alerts" veya "Uyarılar" ekle
15. **Filtreler:** Severity, type, tarih aralığı
16. **Dashboard widget:** Ana sayfada "Son Alert'ler" (son 5, sadece critical/high); "Tümünü gör" linki

### 10.7 Test ve Doğrulama

17. **Operasyonel test:** Webhook'u kasıtlı fail ettir (örn. DB kes) → alert oluştuğunu doğrula
18. **Event test:** Test ağında veya mock ile Withdraw, Deposit, Refunded spike vb. tetikle → alert'lerin doğru oluştuğunu doğrula
19. **Bildirim test:** Slack ve Email'in gerçekten gittiğini doğrula

---

**Son Güncelleme:** 4 Şubat 2026
