# Backfill Mimarisi – Analiz ve Öneri Dokümanı

**Tarih:** 4 Mart 2026  
**Amaç:** Ana akıştan bağımsız, kullanıcıya görünmez bir recovery mekanizması olarak backfill mimarisini yeniden tasarlamak; karmaşıklığı azaltmak ve endüstri standartlarına uygun çözüm önermek.

---

## 1. Vizyon Özeti

| Konsept | Açıklama |
|---------|----------|
| **Ana akış** | Webhook → DB → SSE → Frontend. Gerçek zamanlı, kullanıcı odaklı. |
| **Backfill** | Ana akıştan **bağımsız** bir **recovery mekanizması**. Geçici down durumlarında veri bütünlüğünü korur. |
| **Kullanıcı deneyimi** | Normal işleyişte kullanıcı backfill ile **muhatap olmaz**. Manuel tetikleme veya bekleme **istenmez**. |
| **Kapsam** | Kayıtlı/bilinen **tüm kontratlar** için zamana yayılmış, parametrik backfill. |

---

## 2. Mevcut Durum Analizi

### 2.1 Backfill Türleri ve Tetikleyiciler

| Tür | Tetikleyici | Kapsam | Kullanıcı Etkileşimi |
|-----|-------------|--------|----------------------|
| **Gap backfill** | Cron (1 dk sonra + 24 saatte bir), manuel POST | DB son block → güncel block | Manuel buton (Events sayfası) |
| **Incremental backfill** | Sadece manuel POST | DB min block → deployment block (geriye) | Manuel buton + localStorage state |
| **Stats backfill** | Sadece manuel POST | EventStats tablosunu events'ten yeniden hesapla | Manuel buton |
| **Factory backfill** | Manuel POST (Factory sekmesi) | ArtSenseCreated zincirden | Manuel buton |
| **New contract backfill** | Factory webhook, sync-known-contracts, gap (recovered) | Yeni kontrat: creation → current | Otomatik (arka planda) |

### 2.2 Mevcut Akış Diyagramı

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ ANA AKIŞ (Real-time)                                                        │
├─────────────────────────────────────────────────────────────────────────────┤
│ Alchemy Webhook → Worker → addEvent/addBatch → DB → SSE → Dashboard          │
│ Factory Webhook → addKnownContract → performBackfillForNewContract (async)   │
└─────────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────┐
│ RECOVERY (Backfill) – Şu anki dağınık yapı                                  │
├─────────────────────────────────────────────────────────────────────────────┤
│ • Gap:     setInterval (24h) + setTimeout (1dk) → performGapBackfill        │
│ • Gap:     POST /gap-backfill (manuel)                                       │
│ • Incremental: POST /backfill-incremental (manuel, chunk loop frontend'de)   │
│ • Stats:   POST /stats/backfill (manuel)                                     │
│ • Factory: POST /backfill-factory (manuel, Factory sekmesi)                  │
│ • New contract: Factory webhook / sync-known-contracts / gap recovery        │
└─────────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────┐
│ FRONTEND (Events sayfası) – Kullanıcı etkileşimi                            │
├─────────────────────────────────────────────────────────────────────────────┤
│ • "Tüm geçmişi yükle" (incremental) – localStorage state, chunk loop        │
│ • "Gap Backfill" – tek POST                                                  │
│ • "Stats Backfill" – tek POST                                                │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 2.3 Tespit Edilen Sorunlar

1. **Kullanıcı backfill ile muhatap:** Normal senaryoda kullanıcının manuel tetiklemesi ve beklemesi gerekiyor.
2. **Dağınık tetikleyiciler:** Gap cron + manuel API'ler; incremental sadece manuel; stats sadece manuel.
3. **Frontend karmaşıklığı:** Incremental backfill için chunk loop, localStorage, progress banner, retry mantığı Events sayfasında.
4. **İki farklı "tarihsel" backfill:** Incremental (geriye) vs. New contract (creation→current) – kavramsal olarak benzer ama farklı entry point'ler.
5. **Stats backfill ayrı:** Event insert sırasında `incrementEventStats` zaten çağrılıyor; stats backfill sadece migration/repair için. Yine de manuel.
6. **Lock mekanizması:** `acquireBackfillLock` ile cron ve API çakışması engelleniyor; ancak incremental chunk loop sırasında her chunk'ta lock alınıp bırakılıyor (route finally'de release) – bu da cron'un araya girmesine izin veriyor, bu iyi. Ama incremental uzun sürdüğünde kullanıcı sayfada bekliyor.

---

## 3. Seçeneklerin Analizi

### 3.1 Tek Parametrik Akışta Toplama

**Fikir:** Tüm backfill türlerini tek bir `runBackfill(params)` fonksiyonu altında toplamak.

| Parametre | Açıklama | Örnek |
|-----------|----------|-------|
| `mode` | `gap` \| `historical` \| `stats` \| `full` | `full` = gap + historical + stats |
| `contracts` | Adres listesi veya `"all"` | `getKnownContracts()` |
| `fromBlock` | Başlangıç (opsiyonel) | |
| `toBlock` | Bitiş (opsiyonel) | |
| `chunkSize` | Blok/chunk boyutu | 1000 |
| `maxDurationMs` | Maksimum süre (rate limit için) | 60_000 |

**Artıları:**
- Tek giriş noktası, bakım kolaylığı
- Parametrik kontrol (cron, ayrı servis, manuel hepsi aynı API'yi kullanabilir)

**Eksileri:**
- `historical` uzun sürebilir; tek HTTP isteğinde timeout riski
- Mevcut incremental chunk mantığı zaten "uzun süren iş" için tasarlanmış; tek çağrıda bitirmek zor

**Sonuç:** Parametrik API **mantıklı**, ancak **uzun süren işler** için **fire-and-forget** veya **background job** pattern gerekir. Yani tek parametrik akış + arka planda çalışma.

---

### 3.2 Cron Job Biçiminde Çalıştırma

**Fikir:** Tüm backfill operasyonlarını zamanlanmış görevlerle otomatik çalıştırmak.

**Mevcut:** Gap backfill zaten cron benzeri (`setInterval` 24 saat).

**Genişletilmiş cron stratejisi:**

| Zamanlama | Görev | Açıklama |
|-----------|-------|----------|
| Her 1 dk (ilk) + 24 saatte bir | Gap backfill | DB son block → güncel block |
| Her 6 saatte bir | Historical checkpoint | Eğer DB min block > deployment block ise, bir miktar geriye chunk işle |
| Günlük 03:00 | Stats backfill | EventStats tablosunu events'ten yeniden hesapla (opsiyonel, çoğu zaman gerekmez) |
| Startup | sync-known-contracts | Zaten var |

**Artıları:**
- Kullanıcı etkileşimi yok
- Öngörülebilir, operasyonel

**Eksileri:**
- Historical backfill çok uzun sürebilir (binlerce blok); 6 saatte bir küçük chunk yeterli mi?
- Cron, worker process içinde `setInterval` ile yapılıyor; worker restart'ta schedule kaybolur (ama zaten öyle)

**Sonuç:** Cron **mantıklı** ve **mevcut gap backfill ile uyumlu**. Historical için **incremental cron** (her çalışmada sınırlı blok işle, sonraki cron'da devam et) gerekir.

---

### 3.3 Ayrı Backfill Servisi

**Fikir:** Backfill mantığını worker'dan ayırıp ayrı bir process/servis olarak çalıştırmak.

**Mimari:**
```
┌─────────────────┐     ┌─────────────────┐     ┌─────────────────┐
│   Worker        │     │   Backfill       │     │   DB            │
│   (Webhook,     │     │   Service        │     │   (shared)      │
│   SSE, API)     │     │   (Cron + Job)   │     │                 │
└────────┬────────┘     └────────┬────────┘     └────────┬────────┘
         │                       │                       │
         └───────────────────────┴───────────────────────┘
```

**Artıları:**
- Worker'ın ana görevi (webhook, SSE) backfill yükünden etkilenmez
- Ölçeklenebilirlik: backfill servisi ayrı scale edilebilir
- Hata izolasyonu: backfill crash olsa worker ayakta kalır

**Eksileri:**
- İnfra karmaşıklığı (ek container, orchestration)
- Lock mekanizması cross-process olmalı (DB tabanlı lock veya Redis)
- Proje ölçeği için **overkill** olabilir

**Sonuç:** **İleride** kontrat sayısı ve event hacmi çok artarsa değerlendirilebilir. **Şu an** tek worker içinde cron + background job yeterli.

---

## 4. Önerilen Mimari

### 4.1 Genel Prensipler

1. **Ana akış dokunulmaz:** Webhook → DB → SSE → Frontend aynen kalır.
2. **Backfill = arka planda, otomatik:** Kullanıcı tetiklemez, beklemez.
3. **Tek parametrik motor:** Tüm backfill türleri aynı mantık katmanını kullanır.
4. **Cron tabanlı zamanlama:** Gap + historical (incremental) + stats, hepsi worker içi cron/interval ile.
5. **Frontend sadeleştirme:** Events sayfasından backfill butonları kaldırılır; sadece opsiyonel "Admin" panelinde acil manuel tetikleme kalabilir.

### 4.2 Birleşik Backfill Motoru (Parametrik)

```
runBackfill(options: {
  mode: 'gap' | 'historical' | 'stats' | 'gap_and_historical';
  fromBlock?: number;
  toBlock?: number;
  maxBlocksPerRun?: number;   // Her çalışmada max kaç blok (rate limit)
  maxDurationMs?: number;     // Timeout
  contracts?: string[];       // Boş = getKnownContracts()
})
```

**Davranış:**
- `gap`: DB son block → güncel block (mevcut `performGapBackfill` mantığı)
- `historical`: DB min block'tan geriye, `maxBlocksPerRun` kadar chunk (mevcut incremental mantığı)
- `stats`: `backfillEventStats()` (mevcut)
- `gap_and_historical`: Önce gap, sonra historical chunk (tek çalışmada sınırlı)

### 4.3 Zamanlama Stratejisi (Cron)

| Görev | Sıklık | Açıklama |
|-------|--------|----------|
| **Gap backfill** | 1 dk (ilk) + 24 saatte bir | Mevcut gibi. DB son → current. |
| **Historical backfill** | 6 saatte bir (veya 12 saatte bir) | Her seferinde `maxBlocksPerRun` (örn. 2000–5000) blok işle. Tamamlanana kadar her cron'da devam. |
| **Stats backfill** | Günlük 03:00 (opsiyonel) | Sadece `incrementEventStats` atlanan edge case'ler için. Çoğu zaman boş geçer. |
| **sync-known-contracts** | Startup | Mevcut gibi. |

**Historical için state:**  
DB'de veya hafif bir `backfill_state` tablosunda "son işlenen block" tutulur. Her cron çalışmasında bu block'tan geriye `maxBlocksPerRun` kadar işlenir, state güncellenir.

### 4.4 Frontend Sadeleştirme

| Önceki | Sonraki |
|--------|---------|
| Events sayfasında "Tüm geçmişi yükle" | Kaldırılır. Historical cron otomatik yapar. |
| Events sayfasında "Gap Backfill" | Kaldırılır. Gap cron otomatik yapar. |
| Events sayfasında "Stats Backfill" | Kaldırılır. Stats cron (veya event insert) yeterli. |
| Incremental progress banner, localStorage | Kaldırılır. |
| Opsiyonel: Admin/Settings'te "Acil backfill tetikle" | Sadece operasyonel acil durumlar için; normal kullanıcı görmez. |

**Sonuç:** Events sayfası sadece event listesi, filtreler, stats paneli; backfill ile ilgili hiçbir UI kalmaz.

### 4.5 Lock ve Çakışma Önleme

- `acquireBackfillLock` / `releaseBackfillLock` aynen kalır.
- Cron görevleri sırayla çalışır: önce gap, bitince historical. Veya tek `runBackfill({ mode: 'gap_and_historical' })` ile sıralı çalıştırılır.
- Aynı anda yalnızca bir backfill; lock ile garanti edilir.

---

## 5. Kökten Değişimler – Mantıklı mı?

### 5.1 Tek Akışta Parametrik Toplama

**Mantıklı.** Mevcut `performGapBackfill`, `fetchHistoricalEventsIncremental`, `backfillEventStats` ayrı ayrı duruyor. Bunları `runBackfill(mode, ...)` altında toplamak:
- Kod tekrarını azaltır
- Test edilebilirliği artırır
- Cron ve olası ayrı servis aynı API'yi kullanır

### 5.2 Cron Job Biçiminde Çalıştırma

**Mantıklı ve önerilen.** Zaten gap backfill cron ile çalışıyor. Historical ve stats'ı da cron'a eklemek:
- Kullanıcıyı devre dışı bırakır
- Operasyonel öngörülebilirlik sağlar
- Mevcut `setInterval`/`setTimeout` yapısına uyumludur

### 5.3 Ayrı Backfill Servisi

**Şu an için gerekli değil.** Proje ölçeği ve kontrat sayısı artarsa ileride değerlendirilebilir. Şimdilik tek worker içinde cron yeterli.

---

## 6. Karmaşıklık Azaltma Özeti

| Alan | Önceki | Sonraki |
|------|--------|---------|
| **Frontend (Events)** | 3 backfill butonu, incremental state, localStorage, progress banner, retry | Backfill UI yok (veya sadece admin'de acil tetikleme) |
| **Worker routes** | 4 ayrı POST (gap, incremental, stats, factory) | 1 birleşik `POST /api/backfill` (opsiyonel) + mevcut route'lar internal kullanım için kalabilir |
| **Backfill mantığı** | `gap-backfill.ts`, `events.ts` (incremental), `event-stats` (stats) | `runBackfill(mode)` ile tek orchestration katmanı |
| **Tetikleyici** | Cron (gap) + manuel (diğerleri) | Cron (gap + historical + stats) |
| **State** | Frontend localStorage (incremental) | Backend `backfill_state` veya DB min block (historical) |

---

## 7. Uygulama Planı (Öncelik Sırasıyla)

### Faz 1: Backend – Birleşik Motor ve Cron
1. `runBackfill(options)` fonksiyonunu oluştur; `gap`, `historical`, `stats` modlarını desteklesin.
2. Historical için "son işlenen block" state'ini DB veya basit bir tabloda tut.
3. Cron'a historical backfill ekle (6 veya 12 saatte bir, `maxBlocksPerRun` ile sınırlı).
4. Stats backfill'i cron'a ekle (günlük, düşük öncelik).
5. Mevcut `performGapBackfill`'i `runBackfill({ mode: 'gap' })` içine taşı veya ona delegate et.

### Faz 2: Frontend – Backfill UI Kaldırma
1. Events sayfasından "Tüm geçmişi yükle", "Gap Backfill", "Stats Backfill" butonlarını kaldır.
2. Incremental backfill state (localStorage, progress banner, retry) kodunu kaldır.
3. `lib/api.ts`'den `triggerGapBackfill`, `triggerIncrementalBackfill`, `triggerStatsBackfill` export'larını kaldır veya sadece admin paneli için bırak.

### Faz 3: Opsiyonel – Admin Paneli
1. Sadece yetkili kullanıcıların eriştiği bir Admin/Settings sayfası.
2. "Acil gap backfill", "Acil historical chunk" gibi manuel tetikleme butonları.
3. Backfill durumu (son çalışma, hata varsa mesaj) gösterimi.

---

## 8. Alternatif: Minimal Değişiklik

Eğer kökten değişim yerine **minimal** bir adım atılmak istenirse:

1. **Sadece frontend:** Events sayfasındaki backfill butonlarını gizle veya kaldır. Cron zaten gap'ı yapıyor.
2. **Historical:** Incremental'ı da cron'a taşı; her 6 saatte bir sınırlı chunk çalıştır. Frontend'deki incremental UI'ı kaldır.
3. **Stats:** Event insert sırasında `incrementEventStats` zaten var; stats backfill sadece migration için. Cron'a eklenebilir veya migration script'inde bir kez çalıştırılabilir.

Bu durumda "tek parametrik motor" ertelenir; sadece tetikleyiciler (cron) ve frontend sadeleştirmesi yapılır.

---

## 9. Sonuç ve Öneri

| Soru | Cevap |
|------|-------|
| **Tek parametrik akışta toplamak mantıklı mı?** | Evet. `runBackfill(mode, ...)` ile tüm backfill türleri tek orchestration altında toplanmalı. |
| **Cron job biçiminde çalıştırmak mantıklı mı?** | Evet. Gap zaten cron'da; historical ve stats da cron'a eklenmeli. Kullanıcı etkileşimi kalkar. |
| **Ayrı servis mantıklı mı?** | Şu an hayır. İleride ölçek gerekirse değerlendirilebilir. |
| **Kullanıcı backfill ile muhatap olmalı mı?** | Hayır. Normal senaryoda backfill tamamen arka planda, otomatik çalışmalı. |
| **Frontend karmaşıklığı nasıl azalır?** | Events sayfasından backfill butonları ve incremental state kaldırılır. |

**Nihai öneri:**  
Backfill'i **tek parametrik motor** + **cron tabanlı zamanlama** ile toplayın; frontend'i backfill'den **tamamen ayırın**. Bu, vizyonunuzla uyumlu, karmaşıklığı azaltan ve endüstri standartlarına uygun bir mimaridir.
