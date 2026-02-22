# Problem 1: Webhook Reliability – Kavramlar, Akışlar ve Çözümler

**Konu:** FAZ2 İyileştirme Planı – Problem 1 Detaylı Açıklama Dokümanı  
**Tarih:** 4 Şubat 2026  
**Son Güncelleme:** 5 Şubat 2026  
**Amaç:** Webhook güvenilirliğiyle ilgili kavramları, sorunları, çözümleri ve akışları net biçimde tanımlamak

---

## İçindekiler

1. [Temel Kavramlar](#1-temel-kavramlar)
2. [Mevcut Sistem Nasıl Çalışıyor?](#2-mevcut-sistem-nasıl-çalışıyor)
3. [Problem Tanımı (Detaylı)](#3-problem-tanımı-detaylı)
4. [Seçilen Çözüm: Retry + Gap Backfill + Historical Backfill](#4-seçilen-çözüm-retry--gap-backfill--historical-backfill)
5. [Hata Görünürlüğü (Error Visibility)](#5-hata-görünürlüğü-error-visibility)
6. [Özel Senaryolar ve Edge Case'ler](#6-özel-senaryolar-ve-edge-caseler)
7. [Bütünleşik Akış Özeti](#7-bütünleşik-akış-özeti)
8. [Sözlük (Hızlı Referans)](#8-sözlük-hızlı-referans)

---

## 1. Temel Kavramlar

### 1.1 Webhook Nedir?

**Webhook**, bir sistemin başka bir sisteme **otomatik bildirim göndermesi** için kullandığı HTTP çağrısıdır. Klasik "sen sürekli sor" (polling) yerine "ben olunca haber veririm" mantığıyla çalışır.

**Basit Benzetme:**
- **Polling:** Her 5 dakikada bir postacıya "Bana mektup var mı?" diye sormak
- **Webhook:** Postacının mektup geldiğinde kapına gelip "Mektubun var" demesi

**Bu Projede:**
- **Alchemy:** Blokzincirde ArtSense kontratında bir event (satış, iade vb.) olduğunda
- **Bizim Worker:** Alchemy, HTTP POST isteğiyle bu bilgiyi bizim sunucumuza gönderir

### 1.2 Event Nedir?

**Event (olay):** Blokzincirde gerçekleşen bir işlemdir. Örnekler:

- `Purchased` – Biri NFT satın aldı
- `Refunded` – Biri NFT iade etti
- `Withdraw` – Owner parayı çekti

Bu event'ler kontrat tarafından log'lanır; Alchemy bu log'ları yakalayıp webhook ile bize iletir.

### 1.3 Historical Backfill Nedir?

**Historical backfill**, blokzincirde geçmişte oluşmuş event'leri webhook yerine **doğrudan RPC (`eth_getLogs`)** üzerinden çekip veritabanına kaydetmektir. "Geçmişi doldurma" anlamına gelir.

**Ne zaman kullanılır?**
- **Yeni kurulum:** Sistem ilk deploy edildiğinde DB boştur; blokzincirde kontrat deploy'undan beri event'ler vardır. Bunları tek seferde çekip DB'ye yazarız.
- **Yeni kontrat ekleme:** Yeni bir kontrat izlemeye başladığımızda, o kontratın geçmiş event'leri de DB'de yoktur. Backfill ile doldururuz.
- **Veri kaybı sonrası:** Büyük kesinti veya veri kaybı varsa, eksik aralığı zincirden tekrar çekip tamamlarız.

**Nasıl çalışır?** `eth_getLogs` ile belirli blok aralığındaki log'ları alırız, parse ederiz, mevcut `Event` formatında DB'ye yazarız. Webhook ile gelen event'lerle aynı formatta kayıt oluşur; frontend aynı tablodan okumaya devam eder.

### 1.4 Mevcut Pipeline (Veri Akışı) – Kısa Özet

```
Blokzincir (ArtSense kontratı)
    → Event oluşur (örn. Purchased)
    → Alchemy event'i tespit eder
    → Alchemy, bizim /api/webhook adresimize HTTP POST gönderir
    → Worker: imza doğrula, parse et, veritabanına kaydet
    → Başarılıysa 200 OK, hata varsa 4xx/5xx döner
```

### 1.5 Reliability (Güvenilirlik) Ne Demek?

**Reliability:** Sistemin, hata durumlarında bile veriyi **kaybetmemesi** ve işlemi **başarıyla tamamlaması**dır.

- **Yüksek güvenilirlik:** Hata olsa bile event'ler kaybolmaz, sonunda işlenir
- **Düşük güvenilirlik:** Bir hata olunca event bir daha işlenemez, kalıcı olarak kaybolur

---

## 2. Mevcut Sistem Nasıl Çalışıyor?

### 2.1 Webhook Endpoint Akışı

```
[Alchemy]                    [Bizim Worker]
    |                              |
    |  POST /api/webhook           |
    |  Body: { block: { logs: [...] } }
    |  Header: x-alchemy-signature |
    | ---------------------------> |
    |                              |
    |                   1. İmza kontrolü
    |                   2. JSON parse
    |                   3. Event'leri çıkar
    |                   4. Her event için addEvent() → DB'ye yaz
    |                              |
    |  <--------------------------- |
    |  200 OK { eventsProcessed: 5 }
    |  veya
    |  400/500 { error: "..." }
```

### 2.2 İşlem Adımları (Sıra ile)

1. **İmza doğrulama:** Alchemy'nin gönderdiği imza, bizim anahtarımızla eşleşiyor mu?
2. **JSON parse:** Gövde JSON'a çevrilebiliyor mu?
3. **Event çıkarma:** Payload'dan Purchased, Refunded vb. event'ler parse ediliyor
4. **Veritabanına yazma:** Her event için `addEvent()` çağrılıyor

### 2.3 Hata Durumunda Ne Oluyor?

Şu anda hata olduğunda:

- **Route (webhook.ts):** `catch` bloğunda 500 döner
- **Alchemy:** Başarısız response görür
- **Event:** Tekrar deneme veya saklama yok → **Kayıp riski**

Alchemy'nin kendi retry'ları var; ancak:
- Retry sayısı ve stratejisi sınırlı
- Bizim sunucu uzun süre down ise veya hep hata dönerse event sonunda kaybolabilir

---

## 3. Problem Tanımı (Detaylı)

### 3.1 Ana Sorun

**Webhook işleme başarısız olduğunda event'lerin kalıcı olarak kaybolma riski var.**

Sebep: Hata durumunda veriyi **saklamayan**, **retry (yeniden deneme) yapmayan** ve eksikleri **alternatif kaynaktan (zincir) tamamlamayan** bir mekanizma yok.

### 3.2 Olası Hata Senaryoları

| Senaryo | Açıklama | Etki |
|---------|----------|------|
| **Database connection pool exhaustion** | Çok fazla bağlantı açık, yeni bağlantı alınamıyor | `addEvent()` hata verir, webhook 500 döner |
| **Network timeout** | İşlem çok uzun sürüyor, Alchemy veya proxy timeout'a düşüyor | Request yarıda kesilir, event işlenemez |
| **Parsing error** | Yeni event tipi veya format değişikliği; mevcut parser hata verir | JSON parse veya event çıkarma başarısız |
| **Rate limiting** | Çok fazla event gelince rate limit'e takılma | İstek reddedilir |
| **Worker crash/restart** | İşlem sırasında process çökerse | O sırada işlenen webhook kaybolur |

### 3.3 Risk Seviyeleri

- **Yüksek:** DB hatası, parsing hatası, network timeout → Event kaybı
- **Orta:** Geçici hatalar (DB restart, kısa kesinti) → Retry olmadığı için kayıp
- **Düşük:** Alchemy'nin kendi retry'ları var, ancak sınırlı

### 3.4 Neden Bu Kadar Kritik?

- Event'ler **satış, iade, withdraw** gibi finansal işlemleri temsil ediyor
- Kayıp = Muhasebe ve raporlama tutarsızlığı
- Özellikle dashboard ve analytics bu event'lere dayanıyor

---

## 4. Seçilen Çözüm: Retry + Gap Backfill + Historical Backfill

Retry Queue + DLQ gibi ek DB tabloları ve karmaşık queue sistemleri yerine, **blockchain'i nihai kaynak** kabul eden daha sade bir yaklaşım seçilmiştir.

### 4.1 Retry (1–2 Kez, In-Memory)

**Amaç:** Geçici hataları (DB restart, kısa network kesintisi) hızlıca atlatmak.

**Nasıl çalışır:**
- Webhook hata verdiğinde `processWebhook` 1–2 kez daha denersin (aynı request içinde, kısa aralıklarla)
- **Yeni DB tablosu yok** – sadece kod içinde döngü
- Başarılı olursa normal akış devam eder
- Başarısız olursa → Gap Backfill tetiklenir

**Avantaj:** Basit, ek karmaşıklık yok, geçici hatalar için etkili.

### 4.2 Gap Backfill

**Amaç:** Webhook başarısız olduğunda veya periyodik kontrol sırasında eksik event'leri **blokzincirden** çekip tamamlamak.

**Mantık:**
- DB'deki son event'in block numarası = N
- RPC'den güncel block = M
- N+1 ile M arası event'leri `eth_getLogs` ile çek
- Parse et, mevcut `addEvent` mantığıyla DB'ye yaz (aynı format)
- Frontend zaten DB'den okuyor; ek işlem gerekmez

**Tetikleme:**
1. **Webhook hata verdiğinde:** Retry da başarısız olduysa hemen gap backfill tetiklenir
2. **Periyodik (günlük):** Cron job günde 1 kez çalışır; DB'deki son block ile güncel block karşılaştırılır, gap varsa backfill yapılır

**Çoklu kontrat desteği (ileride):** Her kontrat için ayrı "son block" takibi yapılır; gap backfill kontrat bazlı çalışır.

**Avantajlar:**
- Blockchain = tek gerçek kaynak; veri kaybı yok
- Retry Queue, DLQ, payload saklama gerekmez
- Mevcut historical backfill altyapısıyla uyumlu

### 4.3 Historical Backfill (Mevcut / Genişletilmiş)

**Kullanım senaryoları:**
- **Yeni kurulum:** İlk deploy'da DB boş; kontrat deploy block'undan güncel block'a kadar event'ler çekilir
- **Yeni kontrat ekleme:** Yeni kontrat izlenmeye başlandığında, o kontratın geçmiş event'leri backfill ile doldurulur
- **Veri kaybı sonrası:** Büyük kesinti/veri kaybı olursa, eksik aralık zincirden tekrar çekilir

Backfill ile gelen event'ler webhook ile gelenlerle **aynı formatta** DB'ye yazılır; frontend fark görmez.

### 4.4 Akış Özeti

```
[Webhook POST geldi]
    |
    v
[processWebhook] -- Başarısız --> [Retry 1] -- Başarısız --> [Retry 2]
    |                                   |                        |
    v (Başarılı)                        v (Başarılı)              v (Başarısız)
[200 OK]                           [200 OK]              [Gap Backfill tetikle]
                                                                  |
                                                                  v
                                                    [Zincirden N+1..M arası event'leri çek]
                                                                  |
                                                                  v
                                                    [Parse + addEvent → DB]
```

```
[Günlük Cron]
    |
    v
[DB'deki son block vs güncel block]
    |
    v (Gap var)
[Gap Backfill çalıştır]
```

---

## 5. Hata Görünürlüğü (Error Visibility)

Webhook veya backfill hata verdiğinde hem loglarda hem arayüzde fark edebilmemiz gerekir. Amaç: **"Bir problem var"** sinyalini vermek; detay için geliştirici loglara bakar.

### 5.1 Worker Logları

- Her webhook hatasında `console.error` ile detaylı log (hata mesajı, stack)
- Her backfill hatasında aynı şekilde log
- Tekil event parse hatasında (event bazlı try-catch kullanılıyorsa) o event için log

Geliştirici Docker/PM2/CloudWatch vb. loglardan hatayı bulur.

### 5.2 SystemStatus (DB) – Minimal Tasarım

**Amaç:** Arayüzde "bir sorun var" uyarısı göstermek; detay için loglara bakılacağından **sadece timestamp** tutulur, mesaj tutulmaz.

**Veritabanı (örnek):**

```prisma
model SystemStatus {
  id                   String    @id @default("default")   // Tek satır
  webhookLastErrorAt   DateTime?                          // null = sorun yok
  backfillLastErrorAt  DateTime?                          // null = sorun yok
  updatedAt            DateTime  @updatedAt
}
```

**Mantık:**

| Olay | İşlem |
|------|-------|
| Webhook hata | `webhookLastErrorAt = now` |
| Webhook başarılı | `webhookLastErrorAt = null` |
| Backfill hata | `backfillLastErrorAt = now` |
| Backfill başarılı | `backfillLastErrorAt = null` |

Başarılı işlemde ilgili alan null yapılır; böylece sorun çözüldüğünde arayüz uyarısı da kalkar.

### 5.3 Health Endpoint

```
GET /api/health  (veya /api/system-status)
```

**Örnek response:**
```json
{
  "status": "ok",
  "webhook": { "lastErrorAt": null },
  "backfill": { "lastErrorAt": null }
}
```

Hata varsa:
```json
{
  "status": "degraded",
  "webhook": { "lastErrorAt": "2026-02-05T12:34:56Z" },
  "backfill": { "lastErrorAt": null }
}
```

- `status`: Her iki alan da null ise `"ok"`, en az biri dolu ise `"degraded"`
- Hata mesajı DB'de tutulmaz; detay için loglara bakılır

### 5.4 Arayüz Davranışı

- Dashboard, bu endpoint'i periyodik (örn. 30 sn) çağırır
- `status === "degraded"` veya ilgili `lastErrorAt` doluysa header/sidebar'da uyarı banner'ı gösterilir
- Örnek metin: "Webhook/Backfill'de sorun tespit edildi. Logları inceleyin."

**Kalıcılık:** DB'de tutulduğu için worker restart sonrası da hata bilgisi korunur; kullanıcı siteyi kapattıktan sonra açsa bile uyarıyı görebilir.

### 5.5 Veri Şişmesi Önlemi

- Tek satır, 2 timestamp kolonu
- Yeni satır eklenmez, geçmiş tutulmaz
- Yazma sadece hata/başarı anında yapılır; günlük birkaç–onlarca write seviyesinde kalır

---

## 6. Özel Senaryolar ve Edge Case'ler

### 6.1 Kronik Webhook Hatası

**Senaryo:** Webhook sürekli başarısız (parser hatası, DB sorunu vb.)

**Ne olur:** Gap backfill zincirden veriyi alır. Event'ler kaybolmaz; sadece gerçek zamanlı değil, günlük backfill ile gelir. Veri bütünlüğü korunur.

### 6.2 Belirli Event Sürekli Hata Üretiyor

**Senaryo:** Yeni event tipi veya edge case parser'da hata veriyor.

**Ne yapılır:** Her event ayrı try-catch ile işlenir; biri patlarsa diğerleri devam eder, hata veren event loglanır. Tek bozuk event tüm batch'i düşürmez. Geliştirici loglardan inceleyip parser/ABI günceller.

### 6.3 Backfill Sürekli Başarısız

**Senaryo:** RPC limiti, uzun süreli DB outage vb. nedeniyle backfill de başarısız.

**Ne yapılır:** Hata loglanır; günlük cron bir sonraki gün tekrar dener. İstersen ardışık başarısızlık sayacı tutup belirli eşiği aşınca alert tetiklenebilir.

### 6.4 Webhook Hiç Gelmiyorsa

**Senaryo:** Ağ kesintisi vb. nedeniyle Alchemy webhook'u hiç ulaştıramıyorsa, "hata" bilgisi de gelmez.

**Ne yapılır:** Günlük gap check bu durumu yakalar. DB'deki son block ile güncel block karşılaştırılır; gap varsa backfill çalışır.

---

## 7. Bütünleşik Akış Özeti

```
                    ┌─────────────────┐
                    │     Alchemy     │
                    └────────┬────────┘
                             │ POST
                             v
                    ┌─────────────────┐
                    │  Webhook Route  │
                    └────────┬────────┘
                             │
                    [Retry 1-2x (in-memory)]
                             │
                    Başarısız?
                             │
              ┌──────────────┴──────────────┐
              v                             v
     [Gap Backfill tetikle]          [200 OK]
              │                    [SystemStatus: webhook OK]
              v
     [eth_getLogs: son block → güncel block]
              │
              v
     [Parse + addEvent → DB]
              │
     Başarılı? ─── Evet ──> [SystemStatus: backfill OK]
              │
              Hayır ──> [SystemStatus: backfillLastErrorAt = now]
                       [console.error]
```

```
[Günlük Cron]
     |
     v
[Gap var mı?] ─── Hayır ──> [Bitir]
     |
     Evet
     v
[Gap Backfill] ─── Başarılı ──> [SystemStatus: backfill OK]
     |
     Başarısız ──> [SystemStatus: backfillLastErrorAt = now]
```

---

## 8. Sözlük (Hızlı Referans)

| Terim | Açıklama |
|-------|----------|
| **Webhook** | Bir sistemin başka bir sisteme HTTP ile otomatik bildirim göndermesi |
| **Event** | Blokzincirde gerçekleşen işlem (satış, iade vb.) |
| **Historical backfill** | Geçmiş event'leri webhook yerine RPC ile zincirden çekip DB'ye yazma |
| **Gap backfill** | Eksik kalan blok aralığını (DB'deki son block → güncel block) zincirden doldurma |
| **Retry** | Başarısız işlemi tekrar deneme (bu çözümde 1–2 kez, in-memory) |
| **Payload** | Webhook isteğinin gövdesi (örn. JSON) |
| **Signature** | Webhook'un Alchemy'den geldiğini kanıtlayan imza |
| **SystemStatus** | Webhook/backfill hata durumunu arayüz için DB'de tutan tek satırlık tablo |

---

**Son Güncelleme:** 5 Şubat 2026
