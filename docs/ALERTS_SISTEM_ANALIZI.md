# Alerts Sistemi — Uçtan Uca Analiz, Problemler ve Çözüm Önerileri

> **Tarih:** 11 Mart 2026  
> **Kapsam:** `/alerts` sekmesi dahil tüm alert akışları — Frontend · API · Worker · DB · Slack/Email  
> **Not:** Bu doküman yalnızca analiz ve öneri içerir; herhangi bir kod değişikliği yapılmamıştır.

---

## 1. Sistem Haritası — İlgili Dosyalar

| Katman | Dosya | Görev |
|--------|-------|-------|
| **Frontend** | `apps/dashboard/app/alerts/page.tsx` | `/alerts` ana sayfası — filtreli tablo, SSE flash |
| **Frontend** | `apps/dashboard/components/AlertsSidebar.tsx` | Sabit sağ sidebar — son 10 alert, flash efekti |
| **Frontend** | `apps/dashboard/app/LayoutContent.tsx` | Sidebar'ı layout'a monte eder |
| **Frontend** | `apps/dashboard/components/Navigation.tsx` | Üst nav — "Alerts" linki |
| **Frontend** | `apps/dashboard/lib/api.ts` | `AlertItem`, `AlertsResponse` tipleri; `fetchAlerts()` |
| **Frontend** | `apps/dashboard/lib/hooks/useAlertStream.ts` | SSE bağlantısı + ilk veri çekimi |
| **Frontend** | `apps/dashboard/lib/hooks/useAlerts.ts` | React Query polling hook (yedek) |
| **API** | `apps/worker/src/routes/alerts.ts` | `GET /api/alerts` ve `GET /api/alerts/stream` |
| **API** | `apps/worker/src/server.ts` | Router mount: `/api/alerts` |
| **Worker** | `apps/worker/src/lib/alert.ts` | Merkezi orkestratör: DB + SSE + Slack/Email |
| **Worker** | `apps/worker/src/lib/event-alerts.ts` | Event bazlı alert mantığı (13 event tipi) |
| **Worker** | `apps/worker/src/lib/sse-emitter.ts` | `alertEmitter` EventEmitter + `emitNewAlert()` |
| **Worker** | `apps/worker/src/lib/webhook.ts` | Alchemy webhook handler → `checkEventAlert()` |
| **Worker** | `apps/worker/src/lib/factory-webhook-handler.ts` | Factory webhook → `artsense_created` / `webhook_variable_update_failed` |
| **Worker** | `apps/worker/src/lib/backfill.ts` | Backfill → `backfill_error` / `backfill_recovered` / `backfill_summary` |
| **DB** | `packages/db/src/alerts.ts` | `createAlert()`, `getAlerts()`, tipler |
| **DB** | `packages/db/prisma/schema.prisma` | `Alert` modeli (uuid, type, severity, code, message, metadata JSONB, readAt, createdAt) |
| **DB** | `packages/db/prisma/migrations/20260205120000_add_alerts/` | Tablo + 3 index migration |

---

## 2. Uçtan Uca Akış Açıklaması

### 2.1 Alert Oluşum Tetikleyicileri

Sistemde üç farklı kaynak alert üretir:

```
┌─────────────────────────────────────────────────────────────────┐
│  KAYNAK 1: Alchemy Webhook (POST /api/webhook/artsense)         │
│  webhook.ts → processArtsenseWebhook()                          │
│    → parseAlchemyWebhook() → addBatchEvents()                   │
│    → onInserted callback → checkEventAlert(event)  ──────────┐  │
│                                                               │  │
│  KAYNAK 2: Factory Webhook (POST /api/webhook/factory)        │  │
│  factory-webhook-handler.ts → processFactoryWebhook()         │  │
│    → createAlert() [artsense_created / variable_update_fail]  │  │
│                                                               │  │
│  KAYNAK 3: Backfill Job (CRON / manual trigger)               │  │
│  backfill.ts → runBackfill()                                  │  │
│    → onInserted callback → checkEventAlert(event, {fromBackfill}) │
│    → chunk fail → createAlert(backfill_error)                 │  │
│    → recovered  → createAlert(backfill_recovered)             │  │
│    → tamamlandı → createAlert(backfill_summary)               │  │
└──────────────────────────────────────────────────────┼──────────┘
                                                        │
                                              alert.ts::createAlert()
                                                        │
                          ┌─────────────────────────────┤
                          │                             │
                    DB insert                  SSE broadcast
               packages/db/src/alerts.ts     emitNewAlert()
               (her zaman yazılır)          → alertEmitter.emit()
                                                        │
                                            5 dk throttle kontrolü
                                            (kod:severity bazında)
                                                        │
                                       ┌────────────────┴────────────┐
                                       │                             │
                              Slack webhook                    Email (Resend)
                        (critical + high + medium)         (critical + high)
```

### 2.2 SSE → Frontend Akışı

```
alertEmitter.emit("newAlert", alert)
         │
         ▼
GET /api/alerts/stream  [SSE long-poll, 30s ping]
         │
         ▼ text/event-stream
Browser EventSource
         │
useAlertStream hook
         │ onmessage: type === "newAlert"
         ├──────────────────────────────────────┐
         │                                      │
 AlertsPage                             AlertsSidebar
 • tabloya prepend                      • son 10 alert listesi
 • yeni alert ise 8s pulse animasyon    • 8s glow/pulse efekti
 • kırmızı/turuncu/sarı/mavi sol kenarlık
```

### 2.3 İlk Yükleme + SSE Beraber Çalışma

`useAlertStream` hook'u hem SSE bağlantısı açar, hem de `eventSource.onopen` tetiklendiğinde `fetchAlerts()` çağırarak mevcut geçmiş alertleri çeker. Bu sayede sayfa açıldığında geçmişi de görür, ardından yeni alertleri SSE ile anlık alır.

---

## 3. Mevcut Alert Tipleri ve Severity Haritası

| Type | Code | Severity | Kaynak | Slack | Email |
|------|------|----------|--------|-------|-------|
| `operational` | `webhook_fail` | `high` | webhook.ts | ✅ | ✅ |
| `operational` | `webhook_recovered` | `low` | webhook.ts | ❌ | ❌ |
| `operational` | `webhook_variable_update_failed` | `high` | factory-webhook-handler.ts | ✅ | ✅ |
| `operational` | `backfill_error` | `medium` | backfill.ts | ✅ | ❌ |
| `operational` | `backfill_recovered` | `low` | backfill.ts | ❌ | ❌ |
| `operational` | `backfill_summary` | `low` | backfill.ts | ❌ | ❌ |
| `event_admin` | `artsense_created` | `critical` | factory-webhook-handler.ts | ✅ | ✅ |
| `event_admin` | `ownership_transferred` | `critical` | event-alerts.ts | ✅ | ✅ |
| `event_admin` | `role_granted` | `critical` | event-alerts.ts | ✅ | ✅ |
| `event_admin` | `role_revoked` | `critical` | event-alerts.ts | ✅ | ✅ |
| `event_admin` | `role_admin_changed` | `critical` | event-alerts.ts | ✅ | ✅ |
| `event_admin` | `payment_token_updated` | `high` | event-alerts.ts | ✅ | ✅ |
| `event_admin` | `wallet_limit_exclusion_updated` | `medium` | event-alerts.ts | ✅ | ❌ |
| `event_admin` | `due_date_updated` | `medium` | event-alerts.ts | ✅ | ❌ |
| `event_admin` | `sale_enabled_updated` | `low` | event-alerts.ts | ❌ | ❌ |
| `event_financial` | `withdraw` | `high` | event-alerts.ts | ✅ | ✅ |
| `event_financial` | `deposit` | `high` | event-alerts.ts | ✅ | ✅ |
| `event_financial` | `proceeds_paid_spike` | `high` | event-alerts.ts | ✅ | ✅ |
| `event_sales` | `purchased_large` | `high` | event-alerts.ts | ✅ | ✅ |
| `event_sales` | `refund_spike` | `high` | event-alerts.ts | ✅ | ✅ |

**Toplam:** 20 alert kodu — 14'ü Slack alıyor, 8'i email alıyor, 6'sı hiçbir dış bildirim almıyor.

---

## 4. Tespit Edilen Problemler

---

### PROBLEM 1 — Slack/Email Throttle: Aynı Kod 5 Dakika İçinde Sessiz Kalıyor ⚠️ KRİTİK

**Dosya:** `apps/worker/src/lib/alert.ts`, satır 10–31, 179–185

**Mevcut davranış:**

```typescript
const THROTTLE_MS = 5 * 60 * 1000; // 5 dakika
const notificationThrottle = new Map<string, number>();

const throttleKey = `${code}:${severity}`;
if (isThrottled(throttleKey)) {
    return id; // DB'ye yazıldı ama Slack/Email gönderilmedi
}
```

**Problem:** Throttle anahtarı sadece `code:severity` ikilisidir. Yani:
- `ContractA`'dan `withdraw` event gelir → Slack gönderilir, throttle başlar
- 3 dakika sonra `ContractB`'den farklı bir `withdraw` event gelir → **Slack sessiz kalır**
- Worker yeniden başlayana kadar geçen 5 dakika boyunca her tipteki alert için sadece ilk bildirim Slack'e düşer

**Kullanıcının isteği:** "Herhangi bir alert oluşumu da çok kısa süre önce aynı alertten mevcut olmasından bağımsız olarak yine de oluşmalı" — yani her alert için Slack bildirimi gönderilmeli.

**Etki:** Kritik finansal ve güvenlik alertleri sessiz kalabilir. Örneğin birden fazla kontrat aynı anda saldırıya uğrasa, yalnızca ilk kontrat için Slack bildirimi gider.

**Çözüm Önerisi:**
```
SEÇENEK A (Tam Kaldırma): Throttle mekanizmasını tamamen kaldır.
  + Her alert her zaman Slack/Email alır
  - Spike senaryolarında Slack kanalı dolabilir (ama spike'lar zaten
    tek bir "spike alert" olarak gruplandırılıyor)

SEÇENEK B (Kontrat bazlı throttle): Throttle anahtarını
  `${code}:${severity}:${contractAddress}` yap.
  + Aynı kontrattan 5 dk içinde tekrar aynı tipteki alert sessiz kalır
  - Farklı kontratlar etkilenmez
  + Mevcut davranışa en yakın iyileştirme

SEÇENEK C (Throttle'ı tamamen kaldır, sadece spike'larda korunsun):
  event-alerts.ts'deki spike kontrolü (lastRefundSpikeAlertAt) zaten
  spike flood'unu önlüyor. alert.ts'deki genel throttle gereksiz.
```

**Tavsiye:** SEÇENEK A — Throttle tamamen kaldırılsın. Spike alertleri zaten `event-alerts.ts`'de kontrol ediliyor, genel throttle sistemi sadece gürültü yaratıyor ve kritik bildirimleri kaçırıyor.

---

### PROBLEM 2 — `low` Severity Alertler Hiç Slack Almıyor ⚠️ ORTA

**Dosya:** `apps/worker/src/lib/alert.ts`, satır 8

```typescript
const SLACK_SEVERITIES = ["critical", "high", "medium"] as const;
```

**Problem:** `low` severity alertler (`webhook_recovered`, `backfill_recovered`, `backfill_summary`, `sale_enabled_updated`) Slack'e düşmüyor.

**Etki:**
- Satış kapatıldığında/açıldığında (`sale_enabled_updated`) Slack bildirimi yok
- Backfill tamamlandığında (`backfill_summary`) Slack bildirimi yok
- Webhook toparlandığında (`webhook_recovered`) operatörler bilgilendirilemiyor

**Çözüm Önerisi:**
```typescript
// Tüm seviyeleri Slack'e gönder
const SLACK_SEVERITIES = ["critical", "high", "medium", "low"] as const;
```

Ya da en azından `sale_enabled_updated` gibi önemli operasyonel bilgileri içeren `low` alertler için severity'yi `medium`'a çıkar.

---

### PROBLEM 3 — Spike Tespiti Per-Process In-Memory; Worker Restart'ta Sıfırlanır ⚠️ ORTA

**Dosya:** `apps/worker/src/lib/event-alerts.ts`, satır 16–21

```typescript
const refundTimestamps: number[] = [];
const proceedsPaidTimestamps: number[] = [];
let lastRefundSpikeAlertAt = 0;
let lastProceedsPaidSpikeAlertAt = 0;
```

**Problem:** Bu değerler modül-level in-memory değişkenler. Worker process yeniden başladığında sıfırlanır. Ayrıca sadece tek bir kontrat için spike sayılıyor — tüm kontratların `Refunded` eventleri aynı sayacı kullanıyor, kontrat bazlı ayrım yok.

**Etki:**
- Spike tespit penceresi restart'ta sıfırlanır → deployment veya crash sonrasında spike atlanabilir
- Birden fazla kontrat varsa, kontrat A'dan 3 + kontrat B'den 3 = toplam 6 refund → spike alarmı tetiklenir, oysa hiçbir kontratta gerçek spike yok
- Notification throttle Map'i de aynı in-memory sorunu taşır: 4 dakika 59 saniye sonra process restart → throttle reset → anlık tekrar Slack

**Çözüm Önerisi:**
- Spike sayaçlarını ve `lastSpikeAlertAt` değerlerini Redis'e veya DB'ye taşı (kısa TTL ile)
- Ya da her kontrat adresi için ayrı sayaç tut: `Map<contractAddress, number[]>`

---

### PROBLEM 4 — `Refunded` ve `ProceedsPaid` Bireysel Eventler Alert Üretmiyor ⚠️ ORTA

**Dosya:** `apps/worker/src/lib/event-alerts.ts`, satır 110–143

```typescript
case "Refunded": {
    // Sadece spike durumunda alert üretiliyor (>5 event/1dk)
    // Tek bir Refunded event'i için hiç alert yok
    break;
}
```

**Problem:** Sisteme gelen her `Refunded` veya `ProceedsPaid` event'i, eşiğin altında kaldığı sürece hiç alert üretmiyor. Tek bir refund işlemi de önemli olabilir.

**Etki:** Operatörler bireysel refund'lardan haberdar olmuyor. Finansal takip eksik.

**Çözüm Önerisi:**
```
Seçenek A: Her Refunded için "event_financial/medium" severity alert
  code: "refund"
  message: "İade işlemi: ${buyer} → ${amount}"

Seçenek B: Threshold'u aş → high alert, bireysel → low alert
  Bireysel: event_financial/low/refund
  Spike:    event_sales/high/refund_spike (mevcut)
```

---

### PROBLEM 5 — Webhook İmza Hatası Alert Üretmiyor ⚠️ ORTA

**Dosya:** `apps/worker/src/lib/webhook.ts`, `processArtsenseWebhook()` satır 706–717

```typescript
if (!isValid) {
    console.error("[webhook] Signature verification failed");
    return { success: false, eventsProcessed: 0, error: "Invalid signature" };
}
```

**Problem:** Webhook imza doğrulama başarısız olduğunda bir alert üretilmiyor. Bu, birinin sahte webhook göndererek sistemi test ettiğini veya Alchemy key'inin değiştiğini gösterebilir.

**Etki:** Güvenlik olayları sessiz kalıyor.

**Çözüm Önerisi:**
```typescript
// İmza hatası tespitinde alert oluştur
await createAlert({
    type: "operational",
    severity: "high",
    code: "webhook_signature_invalid",
    message: "Webhook imza doğrulama başarısız: sahte istek şüphesi",
    metadata: { source: "artsense_webhook" }
});
```

---

### PROBLEM 6 — `Purchased` Alımlarında Eşik Altı Satışlar Takipsiz ⚠️ ORTA

**Dosya:** `apps/worker/src/lib/event-alerts.ts`, satır 145–161

```typescript
case "Purchased": {
    const amount = parseAmount(args.amount);
    if (amount > PURCHASED_AMOUNT_THRESHOLD) { // sadece 5'ten fazla adet
        await createAlert({ ... });
    }
    // 1-5 adet satış: hiç alert yok
    break;
}
```

**Problem:** Satış gerçekleşiyor ama sadece 5'ten fazla adet olduğunda alert üretiliyor. Normal satışlar tamamen sessiz.

**Çözüm Önerisi:**
- Her `Purchased` event'i için `event_sales/low` severity alert üret (code: `purchased`)
- Büyük alım (>5 adet) için `event_sales/high` severity (mevcut `purchased_large`) ekstra olarak üret

---

### PROBLEM 7 — `useAlertStream` Otomatik Yeniden Bağlanma Yok ⚠️ ORTA

**Dosya:** `apps/dashboard/lib/hooks/useAlertStream.ts`, satır 91–95

```typescript
eventSource.onerror = () => {
    setConnected(false);
    eventSource.close();
    sseRef.current = null;
    // Yeniden bağlanma denemesi YOK
};
```

**Problem:** SSE bağlantısı koptuğunda (`onerror`) bağlantı kapatılıyor ve tekrar açılmıyor. Bağlantı koptuğu an ile kullanıcının sayfayı yenileyeceği ana kadar tüm yeni alertler sessizce geçiyor.

**Etki:** Uzun süreli oturumlarda (monitoring dashboard sürekli açık), ağ dalgalanması sonrası alertler görünmez hale gelir.

**Çözüm Önerisi:**
```typescript
eventSource.onerror = () => {
    setConnected(false);
    eventSource.close();
    sseRef.current = null;
    // Exponential backoff ile yeniden bağlan
    const retryMs = Math.min(reconnectAttempt.current * 2000, 30000);
    reconnectTimeout.current = setTimeout(() => {
        reconnectAttempt.current++;
        // useEffect dependency'yi tetikle veya manuel reconnect
    }, retryMs);
};
```

---

### PROBLEM 8 — Kontrat Filtresi Client-Side: Sayfalama ile Çakışıyor ⚠️ DÜŞÜK

**Dosya:** `apps/dashboard/app/alerts/page.tsx`, satır 188–195

```typescript
// Opsiyonel kontrat filtresi (client-side)
const filteredItems = filterContractAddress
    ? items.filter((a) => {
            const meta = a.metadata as Record<string, unknown> | null;
            const addr = meta?.contractAddress as string | undefined;
            return addr?.toLowerCase() === filterContractAddress;
        })
    : items;
```

**Problem:** Kontrat filtresi client-side uygulanıyor. API `limit: 100` döndürüyor, bu 100 kayıt içinde eşleşen kontrat alertleri aranıyor. Veritabanında o kontrattan 100'den fazla alert varsa, filtre sonuçları eksik gösteriyor.

**Not:** API'de `contractAddress` query param zaten destekleniyor (`GET /api/alerts?contractAddress=0x...`). Hook da parametre alıyor. Ancak `useAlertStream` bu parametreyi API'ye iletmiyor.

**Etki:** Çok aktif bir kontratta eski alertler kayıp görünüyor.

**Çözüm Önerisi:** `filterContractAddress`'i state'ten `useAlertStream` parametrelerine ekle, client-side filtreleme kaldır.

---

### PROBLEM 9 — `total` Değeri Gerçek DB Toplamını Yansıtmıyor ⚠️ DÜŞÜK

**Dosya:** `apps/dashboard/lib/hooks/useAlertStream.ts`, satır 104

```typescript
return {
    items,
    total: items.length, // ← Gerçek toplam değil, yüklü öğe sayısı
    ...
};
```

**Problem:** Hook'un döndürdüğü `total`, API'den gelen gerçek `total` (DB sayısı) değil, sadece yüklenen items dizisinin uzunluğu. `/alerts` sayfası "Toplam X alert" bilgisini yanlış gösteriyor: filtrelenmiş veritabanı kaydı sayısı değil, frontend'de tutulan dizi uzunluğu.

---

### PROBLEM 10 — SSE `req.on("close")` İki Kez Kayıtlı ⚠️ DÜŞÜK

**Dosya:** `apps/worker/src/routes/alerts.ts`, satır 24–35

```typescript
req.on("close", () => {
    alertEmitter.removeListener("newAlert", onNewAlert);
    res.end();
});

const keepAlive = setInterval(() => { ... });

req.on("close", () => {   // ← İkinci kez kayıt
    clearInterval(keepAlive);
});
```

**Problem:** `req.on("close")` iki ayrı callback ile iki kez kayıt edilmiş. Birleştirilmesi gerekiyor, aksi halde EventEmitter listener sayısı artar ve `MaxListenersExceededWarning` çıkabilir.

---

### PROBLEM 11 — `readAt` Alanı Kullanılmıyor ⚠️ DÜŞÜK

**DB:** `packages/db/prisma/schema.prisma`, satır 70

```prisma
readAt DateTime?
```

**Problem:** `Alert` modelinde `readAt` alanı tanımlanmış ama hiç kullanılmıyor: ne set ediliyor, ne okunuyor, ne de frontend'de gösteriliyor. "Okundu işaretleme" (mark as read) özelliği DB tasarımında yer almış ama implement edilmemiş.

**Etki:** Alertlerin okundu/okunmadı durumu takip edilemiyor. Kullanıcı hangi alertleri zaten incelediğini bilemez.

**Çözüm Önerisi:**
- `PATCH /api/alerts/:id/read` endpoint'i ekle
- Frontend'de her satıra "okundu işaretle" buton/tıklama ekle
- Sidebar'da okunmamış alert sayısını göster (badge)

---

### PROBLEM 12 — Backfill `sale_enabled_updated` / `due_date_updated` Alertleri Sürekli Tetiklenir ⚠️ ORTA

**Dosya:** `apps/worker/src/lib/event-alerts.ts` + `backfill.ts`

**Problem:** Backfill çalıştığında geçmişten `SaleEnabledUpdated` ve `DueDateUpdated` eventleri yeniden işleniyor. `staleThresholdHours` (24 saat) filtresi var ama bu sadece yaşlı eventleri atlıyor. Son 24 saat içindeki geçmiş eventler için alertler DB'ye yazılıyor. Backfill her çalıştığında aynı geçmiş event tekrar işlenirse (duplicate insert koruması sayesinde DB'ye ikinci kez yazılmıyor ama `onInserted` callback sayesinde `checkEventAlert` tekrar çağrılıyor olabilir mi?):

DB'deki `addBatchEvents`'in `onInserted` callback'i sadece gerçekten yeni eklenen eventler için tetikleniyor (duplicate'ler skip ediliyor). Bu nedenle aynı event için iki kez alert üretilmiyor. Bu kısım doğru çalışıyor ✅.

**Ancak risk:** Eğer ileride `onInserted` mantığı değişirse veya event ID çakışması dışında bir duplicate senaryosu oluşursa, alertler çoğalabilir.

---

### PROBLEM 13 — Slack Payload'unda `dashboard_url` ve `etherscan_url` Slack Tarafından Tanınmıyor ⚠️ DÜŞÜK

**Dosya:** `apps/worker/src/lib/alert.ts`, satır 102–108

```typescript
const payload: Record<string, unknown> = {
    text,
    username: "ArtSense Alerts",
    icon_emoji: ":warning:",
    dashboard_url: `${dashboardUrl}/alerts`,  // ← Slack bu alanı bilmiyor
    etherscan_url: etherscanUrl,               // ← Slack bu alanı bilmiyor
};
```

**Problem:** `dashboard_url` ve `etherscan_url` Slack Incoming Webhook API'sinde tanımlı alanlar değil. Slack bu alanları mesajda göstermiyor. Kullanıcı mesajda link göremez.

**Etki:** Tx linkini ve dashboard linkini kopyalamak zorunda kalınıyor; hızlı navigasyon yok.

**Çözüm Önerisi:** Slack Block Kit kullanarak buton ekle:
```json
{
  "blocks": [
    { "type": "section", "text": { "type": "mrkdwn", "text": "..." } },
    {
      "type": "actions",
      "elements": [
        { "type": "button", "text": { "type": "plain_text", "text": "Dashboard'a Git" }, "url": "..." },
        { "type": "button", "text": { "type": "plain_text", "text": "Etherscan'da Gör" }, "url": "..." }
      ]
    }
  ]
}
```
Not: Incoming Webhook'lar Block Kit destekliyor. `attachments` ile de yapılabilir.

---

### PROBLEM 14 — `buildSlackText` Metadata'yı 5 Alanla Kesiyor ⚠️ DÜŞÜK

**Dosya:** `apps/worker/src/lib/alert.ts`, satır 33–43

```typescript
return Object.entries(metadata)
    .slice(0, 5)   // ← Sadece ilk 5 alan
    .map(...)
```

**Etki:** `role_granted`, `role_revoked`, `ownership_transferred` gibi alertlerde `role` bilgisi çok önemli ama metadata'daki sıralamaya göre 5. alandan sonra olursa görünmez. Slack mesajında eksik bilgi olabilir.

**Çözüm Önerisi:** `buildSlackText`'te belirlenen önemli alanlar önce render edilsin (`txHash`, `contractAddress`, `role`, `account`, vb. öncelik sırasıyla). `slice(0, 5)` yerine tüm alanları ya da en az 8-10 alanı göster.

---

### PROBLEM 15 — Worker Başlangıç/Yeniden Başlama Alertı Yok ⚠️ DÜŞÜK

**Etki:** Worker crash edip yeniden başladığında operatörler bunun farkında olamaz. `worker_started` / `worker_restarted` şeklinde bir `operational/low` alert faydalı olur.

---

### PROBLEM 16 — DB Composite Index Eksikliği ⚠️ DÜŞÜK

**Dosya:** `packages/db/prisma/schema.prisma`

```prisma
@@index([createdAt(sort: Desc)])
@@index([severity])
@@index([type])
```

**Problem:** `getAlerts` fonksiyonu sıklıkla `WHERE severity = ? AND createdAt > ? ORDER BY createdAt DESC` sorgusu çalıştırıyor. Bu sorgu için tek başına `severity` indeksi yeterli değil; `createdAt` ile birleşik indeks gerekiyor.

**Çözüm Önerisi:**
```prisma
@@index([severity, createdAt(sort: Desc)])
@@index([type, createdAt(sort: Desc)])
```

---

### PROBLEM 17 — `useAlertStream` Yeni Alert SSE'den Gelince Filtreleme Eksik (from/to) ⚠️ DÜŞÜK

**Dosya:** `apps/dashboard/lib/hooks/useAlertStream.ts`, satır 52–59

```typescript
const matchesFilter = useCallback(
    (alert: AlertItem) => {
        if (severity && severity !== "all" && alert.severity !== severity) return false;
        if (type && type !== "all" && alert.type !== type) return false;
        return true;  // ← from/to tarih filtresi eksik
    },
    [severity, type],
);
```

**Problem:** SSE üzerinden gelen anlık alertler `severity` ve `type` filtresinden geçiyor ama `from`/`to` tarih filtresi uygulanmıyor. "Son 24 saat" filtresi seçiliyken SSE'den gelen yeni alert her zaman listeye ekleniyor — bu aslında doğru bir davranış (yeni gelen alert zaten şimdiki zamanda). Ancak `from` filtresi gelecekte saat bazlı bir range ise yanlış davranır. Düşük öncelik.

---

### PROBLEM 18 — Pagination Frontend'de Yok ⚠️ DÜŞÜK

**Dosya:** `apps/dashboard/app/alerts/page.tsx`

Sayfa `limit: 100` ile ilk 100 alert'i yükliyor. Altında "Toplam X alert" gösteriliyor ama "Daha Fazla Yükle" veya sayfalama butonu yok. 100'den fazla alert varsa eski alertler görülemez.

---

## 5. Slack Kapsam Eksiklikleri — Önerilen Yeni Alert Kodları

Kullanıcının "tüm alert olasılıklarına göre optimize edilmesi ve genişletilmesi" isteği doğrultusunda:

### 5.1 Mevcut Event'ler için Eksik Alertler

| Event | Mevcut | Eksik | Öneri |
|-------|--------|-------|-------|
| `Refunded` | Sadece spike (>5/dk) | Bireysel refund | `event_financial/medium/refund` |
| `ProceedsPaid` | Sadece spike (>10/dk) | Bireysel ödeme | `event_financial/low/proceeds_paid` |
| `Purchased` | Sadece büyük alım (>5 adet) | Normal satış | `event_sales/low/purchased` |
| `Transfer` | Hiç yok | Token transferi | `event_financial/low/transfer` |
| `SaleEnabledUpdated` | DB'ye yazılıyor | Slack bildirimi yok | Severity → medium VEYA low Slack'e ekle |

### 5.2 Eksik Operasyonel Alert Türleri

| Durum | Öneri | Severity | Kod |
|-------|-------|----------|-----|
| Worker başladı/yeniden başladı | Yeni | `low` | `worker_started` |
| Webhook imzası geçersiz | Yeni (Prob.5) | `high` | `webhook_signature_invalid` |
| DB bağlantı hatası | Yeni | `critical` | `db_connection_error` |
| RPC/Alchemy erişim hatası | Yeni | `high` | `rpc_connection_error` |
| Backfill başladı | Yeni | `low` | `backfill_started` |

### 5.3 Alert Severity Revizyonu

Bazı mevcut severity'ler gerçek ağırlıklarını yansıtmıyor:

| Kod | Mevcut | Önerilen | Gerekçe |
|-----|--------|----------|---------|
| `sale_enabled_updated` | `low` | `medium` | Satışın kapanması kritik bir operasyonel karardır |
| `due_date_updated` | `medium` | `high` | Son ödeme tarihinin değişimi finansal etki yaratır |
| `backfill_summary` | `low` | `low` ✅ (+ Slack ekle) | Bilgi değeri var ama acil değil |
| `backfill_recovered` | `low` | `low` ✅ (+ Slack ekle) | Toparlanma bilgisi operatör için önemli |

---

## 6. Özet Problem Tablosu

| # | Problem | Etki | Öncelik |
|---|---------|------|---------|
| 1 | Throttle: Her alertte Slack gönderilmiyor | Kritik bildirimleri kaçırma | 🔴 KRİTİK |
| 2 | `low` severity hiç Slack almıyor | 4 alert tipi sessiz | 🟠 YÜKSEK |
| 3 | Spike sayaçları in-memory, restart'ta sıfırlanıyor | Yanlış spike tespiti | 🟠 YÜKSEK |
| 4 | Bireysel `Refunded`/`ProceedsPaid` alert yok | Finansal takip eksik | 🟠 YÜKSEK |
| 5 | Webhook imza hatası alert üretmiyor | Güvenlik açığı sessiz | 🟠 YÜKSEK |
| 6 | `Purchased` eşik altı sessiz | Satış takibi eksik | 🟡 ORTA |
| 7 | SSE otomatik yeniden bağlanma yok | Monitoring kopabilir | 🟡 ORTA |
| 8 | Kontrat filtresi client-side | Eksik sayfalama | 🟡 ORTA |
| 9 | `total` gerçek DB toplamını yansıtmıyor | Yanlış UI bilgisi | 🟡 ORTA |
| 10 | `req.on("close")` çift kayıt | Memory leak riski | 🔵 DÜŞÜK |
| 11 | `readAt` kullanılmıyor | UX eksikliği | 🔵 DÜŞÜK |
| 12 | Slack'te link/buton yok | Hızlı navigasyon eksik | 🔵 DÜŞÜK |
| 13 | `buildSlackText` 5 alanla kesiyor | Eksik Slack bilgisi | 🔵 DÜŞÜK |
| 14 | Worker restart alertı yok | Operasyonel görünürlük eksik | 🔵 DÜŞÜK |
| 15 | DB composite index eksik | Yavaş sorgular (ölçekte) | 🔵 DÜŞÜK |
| 16 | `from/to` SSE filtresi eksik | Küçük tutarsızlık | 🔵 DÜŞÜK |
| 17 | Pagination yok | 100+ alert görülemiyor | 🔵 DÜŞÜK |
| 18 | Backfill spike sayacı kontrat ayrımı yok | Yanlış pozitif spike alarmı | 🟡 ORTA |

---

## 7. Kullanıcının Özellikle İstediği İyileştirme: Her Alertte Slack Bildirimi

**Kullanıcı isteği:** "Aynı zamanda Slack'e de bildirim olarak düşmesini istiyorum. Herhangi bir alert oluşumu da çok kısa süre önce aynı alertten mevcut olmasından bağımsız olarak yine de oluşmalı."

### 7.1 Mevcut Davranış

`alert.ts` içindeki `createAlert` fonksiyonu:

1. DB'ye her zaman yazar ✅
2. SSE broadcast her zaman yapar ✅
3. `throttleKey = ${code}:${severity}` kontrol eder
4. Aynı key 5 dakika içinde geldiyse → **Slack sessiz, Email sessiz** ❌
5. İlk geldiyse → Slack gönderir, throttle başlatır

### 7.2 Düzeltilmiş Davranış İçin Ne Yapılmalı

`alert.ts`'de şu değişiklik yeterli:

```typescript
// KALDIRILACAK BLOK:
const throttleKey = `${code}:${severity}`;
if (isThrottled(throttleKey)) {
    return id;
}
markNotified(throttleKey);

// Yerine doğrudan:
// Slack/Email anlık gönderim (her alert, her zaman)
if (shouldNotifySlack(severity)) {
    sendSlack(message, severity, metadata).catch(() => {});
}
if (shouldNotifyEmail(severity)) {
    sendEmail(message, severity, metadata).catch(() => {});
}
```

Ayrıca `SLACK_SEVERITIES`'e `"low"` eklenerek tüm seviyelerde Slack bildirimi sağlanır.

### 7.3 Spike Flood Koruması

Throttle kaldırıldığında spike senaryosu için `event-alerts.ts`'deki mevcut koruma yeterli:
- `refund_spike`: Her 1 dakikada en fazla 1 spike alert (`lastRefundSpikeAlertAt`)
- `proceeds_paid_spike`: Her 1 dakikada en fazla 1 spike alert (`lastProceedsPaidSpikeAlertAt`)
- Normal per-event alertler (önerilen yeni `refund`, `proceeds_paid` kodları) da bireysel gelir — zaten öyle isteniyor

---

## 8. Kapsamlı Çözüm Planı (Öncelik Sırasıyla)

### Aşama 1 — Kritik (Hemen Yapılmalı)

1. **`alert.ts`**: Throttle mekanizmasını kaldır. Her `createAlert` çağrısı her zaman Slack/Email göndersin.
2. **`alert.ts`**: `SLACK_SEVERITIES`'e `"low"` ekle → tüm alert seviyeleri Slack'e düşsün.

### Aşama 2 — Yüksek Öncelik

3. **`event-alerts.ts`**: `Refunded` her event için `event_financial/medium/refund` alert ekle (spike alert'e ek olarak).
4. **`event-alerts.ts`**: `ProceedsPaid` her event için `event_financial/low/proceeds_paid` alert ekle.
5. **`event-alerts.ts`**: `Purchased` her satış için `event_sales/low/purchased` alert ekle (büyük alım alert'ine ek olarak).
6. **`webhook.ts`**: İmza doğrulama hatası için `operational/high/webhook_signature_invalid` alert ekle.

### Aşama 3 — Orta Öncelik

7. **`alert.ts`**: Slack payload'unu Block Kit'e geçir; dashboard ve etherscan butonları ekle.
8. **`routes/alerts.ts`**: `req.on("close")` listener'larını birleştir.
9. **`useAlertStream.ts`**: SSE `onerror`'da otomatik reconnect (exponential backoff) ekle.
10. **`useAlertStream.ts`**: `total`'i API response'dan al, `items.length`'den değil.
11. **`alerts/page.tsx`**: `filterContractAddress`'i hook'a geçir, client-side filtreyi kaldır.

### Aşama 4 — Düşük Öncelik

12. **`event-alerts.ts`**: Spike sayaçlarını kontrat bazlı `Map<contractAddress, number[]>` yap.
13. **`alerts.ts`**: `readAt` alanını aktive et — `PATCH /api/alerts/:id/read` endpoint'i + frontend butonu.
14. **`schema.prisma`**: Composite index ekle: `[severity, createdAt]` ve `[type, createdAt]`.
15. **`alerts/page.tsx`**: "Daha Fazla Yükle" veya pagination ekle.
16. **`alert.ts`**: `buildSlackText`'te daha fazla metadata alanı göster, kritik alanları önceliklendir.
17. **`worker/src/index.ts`**: Worker başlangıcında `operational/low/worker_started` alert üret.

---

## 9. Slack Mesaj Formatı İyileştirme Önerisi

### Mevcut Format

```
🟠 HIGH · Withdraw: 500.0 USDC

Withdraw: 500.0 USDC

Tx: 0xabc123...
Contract: 0xdef456... (ArtSense NFT)
From: 0x789...
Amount: 500000000
```

### Önerilen Format (Block Kit)

```json
{
  "blocks": [
    {
      "type": "header",
      "text": { "type": "plain_text", "text": "🟠 HIGH · Withdraw: 500.0 USDC" }
    },
    {
      "type": "section",
      "fields": [
        { "type": "mrkdwn", "text": "*Kontrat:*\nArtSense NFT\n`0xdef456...`" },
        { "type": "mrkdwn", "text": "*Miktar:*\n500.0 USDC" },
        { "type": "mrkdwn", "text": "*Alıcı:*\n`0x789...`" },
        { "type": "mrkdwn", "text": "*Zaman:*\n2026-03-11 14:32:00" }
      ]
    },
    {
      "type": "actions",
      "elements": [
        {
          "type": "button",
          "text": { "type": "plain_text", "text": "Dashboard'da Gör" },
          "url": "https://dashboard.artsense.io/alerts"
        },
        {
          "type": "button",
          "text": { "type": "plain_text", "text": "Etherscan" },
          "url": "https://sepolia.etherscan.io/tx/0xabc123..."
        }
      ]
    }
  ]
}
```

---

## 10. Sonuç

Alerts sistemi mimarisi sağlam bir temel üzerinde kurulu: DB-SSE-Slack/Email üçgeni doğru tasarlanmış, event tipleri kapsamlı. Ancak aşağıdaki kritik eksiklikler operasyonel güvenilirliği düşürüyor:

1. **En kritik sorun:** 5 dakika throttle'ı Slack bildirimlerini bloke ediyor. Her alert her zaman Slack'e düşmeli.
2. **İkinci önemli sorun:** `low` severity alertler Slack'e gitmiyor. Satış kapanması, backfill tamamlanması gibi önemli bilgiler sessiz kalıyor.
3. **Kapsam eksiklikleri:** Bireysel `Refunded`, `ProceedsPaid`, normal `Purchased` eventleri ve webhook güvenlik hataları alert üretmiyor.
4. **Frontend:** SSE yeniden bağlanmıyor, `total` değeri yanlış, kontrat filtresi eksik sayfalama sorunu yaratıyor.

Bu sorunların Aşama 1 ve 2 adımları gerçekleştirildiğinde, sistemin bildirim güvenilirliği ve kapsam genişliği önemli ölçüde artacaktır.
