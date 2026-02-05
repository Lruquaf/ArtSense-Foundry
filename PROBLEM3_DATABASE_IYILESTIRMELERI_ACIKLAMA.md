# Problem 3: Database İyileştirmeleri – Kavramlar, Akışlar ve Çözümler

**Konu:** FAZ2 İyileştirme Planı – Problem 3 Detaylı Açıklama Dokümanı  
**Tarih:** 5 Şubat 2026  
**Amaç:** Veritabanı iyileştirmeleriyle ilgili kavramları, sorunları, çözümleri ve akışları net biçimde tanımlamak

---

## İçindekiler

1. [Temel Kavramlar](#1-temel-kavramlar)
2. [Mevcut Durum](#2-mevcut-durum)
3. [Problem Tanımı (Detaylı)](#3-problem-tanımı-detaylı)
4. [Çözüm 3.1: Event Aggregation ve Analytics](#4-çözüm-31-event-aggregation-ve-analytics)
5. [Çözüm 3.2: Archive Strategy](#5-çözüm-32-archive-strategy)
6. [Çözüm 3.3: Database Migration Strategy](#6-çözüm-33-database-migration-strategy)
7. [Karşılaştırma ve Önceliklendirme](#7-karşılaştırma-ve-önceliklendirme)
8. [Sözlük (Hızlı Referans)](#8-sözlük-hızlı-referans)

---

## 1. Temel Kavramlar

### 1.1 Event Tablosu Nedir?

**Event tablosu**, blokzincirden gelen event'lerin (Purchased, Refunded, Withdraw vb.) satır satır saklandığı veritabanı tablosudur. Her satır = tek bir event.

**Mevcut yapı (özet):**
- `id`: Benzersiz kimlik (txHash-logIndex)
- `type`: Event tipi (Purchased, Refunded, vb.)
- `contractAddress`, `transactionHash`, `blockNumber`, `blockTimestamp`, `logIndex`, `args`

### 1.2 Full Table Scan Nedir?

**Full table scan**, bir sorgunun **tüm satırları** tarayarak sonuç bulmasıdır. Tablo büyüdükçe bu işlem yavaşlar.

**Örnek:** "Bugün kaç Purchased event'i geldi?" sorusu için:
- İndeks yoksa veya uygun indeks yoksa: Veritabanı tablodaki **her satırı** okur
- 100.000 satır varsa → 100.000 satır taranır
- 1.000.000 satır varsa → çok daha yavaş

### 1.3 Aggregation (Toplulaştırma) Nedir?

**Aggregation**, ham veriyi **özet bilgiye** dönüştürmektir. Örnek:
- Ham veri: 1000 adet Purchased event satırı
- Aggregation: "Bugün 100 Purchased, 20 Refunded" gibi özet sayılar

Bu özet bilgiyi ya **sorgu anında** hesaplarsın (yavaş, her seferinde tekrar hesaplama) ya da **önceden hesaplayıp saklarsın** (hızlı, tek seferlik hesaplama).

### 1.4 Materialized View Nedir?

**Materialized view**, bir sorgunun sonucunun **fiziksel olarak saklandığı** bir yapıdır. Normal (virtual) view her çağrıda sorguyu yeniden çalıştırır; materialized view sonucu **tablo gibi** saklar.

**Benzetme:**
- **View (sanal):** Her "raporu göster" dediğinde veriyi yeniden hesaplar
- **Materialized view:** Raporu önceden hesaplayıp saklar; "raporu göster" dediğinde direkt okur

**Refresh:** Materialized view'da veri eskir. Periyodik olarak (örn. günlük) `REFRESH MATERIALIZED VIEW` çalıştırarak güncellenir.

### 1.5 Table Partitioning Nedir?

**Table partitioning**, tek bir mantıksal tabloyu **fiziksel olarak parçalara** bölmektir. Örneğin Event tablosunu aylara göre bölmek:
- `Event_2026_01` partition'ı: Ocak event'leri
- `Event_2026_02` partition'ı: Şubat event'leri

**Fayda:** "Ocak event'lerini getir" dediğinde veritabanı sadece ilgili partition'ı tarar; diğer aylara bakmaz. Tablo büyüdükçe performans korunur.

### 1.6 Archive (Arşiv) Nedir?

**Archive**, **eski veriyi** ana tablodan alıp ayrı bir yerde saklamaktır. Ana tablo küçülür, sorgular hızlanır. Eski veri kaybolmaz; gerekirse archive tablosundan okunur.

**Ne zaman kullanılır?** Genelde "son 6 ay" veya "son 1 yıl" gibi son veriler ana tabloda kalır; daha eski veriler archive'a taşınır.

### 1.7 Migration (Veritabanı Göçü) Nedir?

**Migration**, veritabanı **şemasını (schema)** değiştiren adımlardır. Örnek: Yeni sütun ekleme, yeni tablo oluşturma, indeks ekleme.

**Risk:** Yanlış veya eksik migration veri kaybına yol açabilir. Bu yüzden migration stratejisi ve rollback planı önemlidir.

---

## 2. Mevcut Durum

### 2.1 Event Tablosu

- Event'ler satır satır `Event` tablosuna yazılıyor
- İndeksler: `blockNumber`, `type`, `contractAddress`, `createdAt`
- Aggregation veya özet tablo **yok**

### 2.2 Analytics Sorguları

"Kaç Purchased event'i bugün geldi?" gibi sorular için:
- `SELECT COUNT(*) FROM Event WHERE type = 'Purchased' AND ...` gibi sorgular
- Tarih/tip filtreleri için uygun indeks varsa kısmen hızlanır; yoksa full table scan gerekebilir

### 2.3 Eksiklikler

- **Aggregation yok:** Her analitik sorgu ham veri üzerinden hesaplama yapıyor
- **Archive yok:** Eski event'ler ana tabloda kalıyor; tablo sürekli büyüyor
- **Migration prosedürü net değil:** Schema değişiklikleri için standart süreç tanımlı değil

---

## 3. Problem Tanımı (Detaylı)

### 3.1 Analytics Eksikliği

**Sorun:** "Bugün kaç satış oldu?", "Hangi event tipleri daha sık?" gibi soruları cevaplamak için her seferinde Event tablosu üzerinde `COUNT`, `GROUP BY` vb. çalıştırılıyor.

**Etki:**
- Tablo büyüdükçe bu sorgular yavaşlar
- Dashboard veya raporlama sayfaları uzun süre yüklenebilir
- Aynı hesaplama defalarca yapılır (gereksiz CPU/IO)

### 3.2 Büyüyen Tablo

**Sorun:** Event sayısı arttıkça (10K, 100K, 1M+ satır) normal sorgular bile yavaşlayabilir.

**Neden?**
- Daha fazla satır = daha fazla disk okuma
- İndeksler büyür, indeks taraması yavaşlar
- Backup/restore süreleri artar

### 3.3 Migration Riski

**Sorun:** Schema değişikliği (yeni tablo, yeni sütun) yaparken hata olursa veri kaybı veya tutarsızlık riski var.

**Örnek riskler:**
- Migration sırasında sunucu çökerse
- Yanlış `DROP COLUMN` veya `DELETE` çalışırsa
- Rollback planı yoksa geri dönüş zor olur

---

## 4. Çözüm 3.1: Event Aggregation ve Analytics

### 4.1 Amaç

Ham event verisini **özetleyerek** saklamak; "kaç Purchased bugün?" gibi soruları **önceden hesaplanmış** sayılarla hızlıca cevaplamak.

### 4.2 Seçenek 1: PostgreSQL Materialized View

**Ne yapar?** Bir `SELECT ... GROUP BY` sorgusunun sonucunu **tablo gibi** saklar.

**Örnek mantık:**
```
CREATE MATERIALIZED VIEW daily_event_summary AS
SELECT 
  DATE(blockTimestamp) as date,
  type,
  COUNT(*) as count,
  ...
FROM Event
GROUP BY date, type;
```

**Kullanım:** `SELECT * FROM daily_event_summary WHERE date = '2026-02-05'` — çok hızlı, önceden hesaplanmış.

**Güncelleme:** Materialized view kendi kendine güncellenmez. Periyodik olarak:
```sql
REFRESH MATERIALIZED VIEW CONCURRENTLY daily_event_summary;
```
çalıştırılmalıdır (günlük cron vb.).

**Akış:**
```
[Event tablosuna yeni satır eklenir]
        |
        v
[Günlük cron: REFRESH MATERIALIZED VIEW]
        |
        v
[daily_event_summary güncellenir]
        |
        v
[Dashboard / API: SELECT FROM daily_event_summary]
        |
        v
[Hızlı yanıt – ham Event tablosunu taramıyor]
```

**Avantajlar:**
- Ham Event tablosuna dokunulmaz
- PostgreSQL native özellik
- Karmaşık GROUP BY sonuçları saklanabilir

**Dezavantajlar:**
- Refresh manuel/periyodik; anlık güncel değil
- `REFRESH` sırasında kısa süre kilitleme (CONCURRENTLY ile azaltılır)
- Ek depolama alanı

### 4.3 Seçenek 2: Aggregation Table (EventStats)

**Ne yapar?** Ayrı bir tablo (`EventStats`) oluşturulur; her gün/tip için bir satır, `count` sütunu ile.

**Örnek yapı:**
| date       | type      | count |
|------------|-----------|-------|
| 2026-02-04 | Purchased | 100   |
| 2026-02-04 | Refunded  | 20    |
| 2026-02-05 | Purchased | 50    |

**Güncelleme stratejileri:**

**A) Her event insert sonrası increment:**
```
Yeni Purchased event eklendi (bugün)
  → EventStats tablosunda (bugün, Purchased) satırı varsa count++
  → Yoksa yeni satır ekle count=1
```

**B) Background job ile periyodik aggregation:**
```
Günlük cron:
  → Event tablosundan son 24 saatte gelen event'leri say
  → EventStats'a yaz veya güncelle
```

**Akış (Strateji B):**
```
[Event tablosu – ham veri]
        |
        v (Günlük cron)
[Aggregation job: Event'lardan sayıları hesapla]
        |
        v
[EventStats tablosuna yaz: date, type, count]
        |
        v
[API: SELECT FROM EventStats WHERE date BETWEEN ...]
        |
        v
[Hızlı yanıt]
```

**Avantajlar:**
- Esnek; ek sütunlar (unique_contracts vb.) kolayca eklenebilir
- Prisma ile yönetilebilir
- İnkremental güncelleme (her insert'te +1) ile neredeyse anlık güncellik mümkün

**Dezavantajlar:**
- Ek tablo ve güncelleme mantığı
- İnkremental yapılırsa her insert'te ek yazma; batch yapılırsa gecikmeli veri

### 4.4 API Endpoint Örneği

```
GET /api/events/stats
  ?fromDate=2026-02-01
  &toDate=2026-02-05
  &type=Purchased       (opsiyonel)
  &groupBy=day          (day | hour | type)
```

**Örnek response:**
```json
{
  "total": 1234,
  "byType": { "Purchased": 100, "Refunded": 20, "Withdraw": 2 },
  "byDay": [
    { "date": "2026-02-04", "Purchased": 50, "Refunded": 10 },
    { "date": "2026-02-05", "Purchased": 50, "Refunded": 10 }
  ]
}
```

---

## 5. Çözüm 3.2: Archive Strategy

### 5.1 Amaç

Ana Event tablosunu **küçük tutmak**; eski veriyi archive tablosuna taşıyarak sorgu performansını korumak.

### 5.2 Seçenek 1: Table Partitioning

**Ne yapar?** Event tablosunu fiziksel olarak parçalara böler; her parça belirli bir tarih aralığına ait event'leri tutar.

**Örnek:**
- Partition `Event_2026_01`: Ocak 2026 event'leri
- Partition `Event_2026_02`: Şubat 2026 event'leri

**Sorgu:** "Ocak event'lerini getir" → Sadece `Event_2026_01` taranır; diğer aylar okunmaz.

**Akış:**
```
[Event tablosu – mantıksal tek tablo]
        |
        v (PostgreSQL partition yönetimi)
[Event_2026_01] [Event_2026_02] [Event_2026_03] ...
   Ocak            Şubat           Mart
```

**Avantajlar:**
- Sorgu planlayıcı uygun partition'ı seçer (partition pruning)
- Eski partition'lar ayrı disk/tablespace'e taşınabilir
- Backup/restore partition bazlı yapılabilir

**Dezavantajlar:**
- Kurulum ve migration daha karmaşık
- Yeni ay için yeni partition oluşturma (manuel veya otomasyon)
- Prisma ile tam destek sınırlı; raw SQL gerekebilir

**Ne zaman mantıklı?** Event sayısı 1M+ gibi çok yüksek seviyelere geldiğinde.

### 5.3 Seçenek 2: Archive Table

**Ne yapar?** Eski event'leri (örn. 6 aydan eski) ana Event tablosundan silip `EventArchive` tablosuna taşır.

**Akış:**
```
[Event tablosu – son 6 ay]
        |
        v (Aylık veya haftalık archive job)
[6 aydan eski event'leri bul]
        |
        v
[EventArchive tablosuna INSERT]
        |
        v
[Event tablosundan DELETE]
        |
        v
[Event tablosu küçülür]
```

**Avantajlar:**
- Basit mantık
- Ana tablo hızla küçülür
- Eski veri kaybolmaz; gerekirse archive'dan okunur

**Dezavantajlar:**
- Archive sorguları ayrı endpoint/query gerektirir
- Taşıma sırasında geçici olarak yük artabilir
- "Tüm event'ler" için iki tablo birleştirilerek sorgulanmalı

### 5.4 Ne Zaman Archive Yapılmalı?

- **Kısa vadede:** Gerek yok; event sayısı on binler seviyesindeyse
- **Orta vadede:** 100K+ satırda archive değerlendirilebilir
- **Uzun vadede:** 1M+ için partitioning de düşünülebilir

---

## 6. Çözüm 3.3: Database Migration Strategy

### 6.1 Amaç

Schema değişikliklerini **güvenli** ve **tekrarlanabilir** şekilde yapmak; veri kaybı ve tutarsızlığı önlemek.

### 6.2 Best Practices

| Adım | Açıklama |
|------|----------|
| **1. Migration dosyası** | Her değişiklik için ayrı migration dosyası |
| **2. Backup** | Migration öncesi veritabanı yedeği |
| **3. Rollback planı** | Geri alma için SQL script hazır |
| **4. Staging test** | Önce staging ortamında dene |
| **5. Production** | Onaylanan migration'ı production'da uygula |

### 6.3 Prisma Migration Akışı

```
[Schema değişikliği: schema.prisma]
        |
        v
[npx prisma migrate dev --name add_event_stats]
        |
        v
[Prisma migration SQL dosyası oluşturulur]
        |
        v
[Staging'de test: npx prisma migrate deploy]
        |
        v
[Production'da: npx prisma migrate deploy]
```

**Önemli komutlar:**
- `prisma migrate dev`: Geliştirme ortamında migration oluşturur ve uygular
- `prisma migrate deploy`: Mevcut migration'ları uygular (CI/CD veya production)
- Migration dosyaları `prisma/migrations/` altında saklanır

### 6.4 Rollback

Prisma'da otomatik rollback yok. Manuel yapılır:
- Geri alma için karşı migration SQL yazılır
- Veya backup'tan restore edilir

---

## 7. Karşılaştırma ve Önceliklendirme

### 7.1 Çözümler Özeti

| Çözüm | Ne yapar? | Ne zaman? | Karmaşıklık |
|-------|-----------|-----------|-------------|
| **EventStats (Aggregation)** | Günlük/tip bazlı sayıları saklar | Kısa vade | Orta |
| **Materialized View** | GROUP BY sonucunu saklar | Alternatif | Orta |
| **Archive Table** | Eski event'leri taşır | Orta vade (100K+ satır) | Orta |
| **Table Partitioning** | Tabloyu parçalara böler | Uzun vade (1M+ satır) | Yüksek |
| **Migration Strategy** | Schema değişikliklerini güvenli yapar | Her zaman | Düşük |

### 7.2 Önerilen Sıra

**Kısa vadede:**
1. EventStats aggregation table + Stats API
2. Günlük aggregation job
3. Migration best practices uygulaması

**Orta vadede:**
4. Archive table + migration script (event sayısı arttıkça)

**Uzun vadede:**
5. Table partitioning (1M+ event'te)

### 7.3 Materialized View vs Aggregation Table

| Kriter | Materialized View | Aggregation Table |
|--------|-------------------|-------------------|
| **Güncelleme** | REFRESH komutu | Insert/update ile |
| **Esneklik** | Sorgu sabit | Yeni sütun kolay eklenir |
| **Prisma** | Raw SQL gerekir | Prisma model ile |
| **Anlık güncellik** | Hayır | İnkremental ile mümkün |
| **Öneri** | Karmaşık raporlar için | Dashboard/API için |

---

## 8. Sözlük (Hızlı Referans)

| Terim | Açıklama |
|-------|----------|
| **Full table scan** | Tüm satırların taranması; tablo büyüdükçe yavaşlar |
| **Aggregation** | Ham veriyi özet bilgiye (sayı, toplam vb.) dönüştürme |
| **Materialized view** | Sorgu sonucunun fiziksel olarak saklandığı yapı |
| **Refresh** | Materialized view'ı güncel veriyle yeniden hesaplama |
| **Table partitioning** | Tabloyu fiziksel parçalara (örn. aylara) bölme |
| **Partition pruning** | Sorguda sadece ilgili partition'ın taranması |
| **Archive** | Eski veriyi ana tablodan ayırıp ayrı tabloda saklama |
| **Migration** | Veritabanı şemasını değiştiren adım/dosya |
| **Rollback** | Migration'ı geri alma |
| **Staging** | Production öncesi test ortamı |

---

**Son Güncelleme:** 5 Şubat 2026
