# Event Gruplama ve Nested Yapı Spesifikasyonu

Bu doküman, event verilerinin gruplanması, nested (parent-child) ilişkilerinin kurulması ve bu bilginin veritabanında metadata olarak saklanması için uçtan uca tasarımı tanımlar.

---

## 1. Mevcut Durum ve Sorunlar

### 1.1 Mevcut Algoritma (EventGroups.tsx)

- **Group:** Transaction hash'e göre gruplama. Her tx için **tek bir primary event** seçilir.
- **Primary seçimi:** En son emit edilen (logIndex en yüksek) primary event.
- **Nested:** Transfer eventleri, kendinden **sonraki** en yakın Minted/BoughtRefunded'e bağlanır.

### 1.2 Tespit Edilen Sorunlar

#### A) Batch transaction – birden fazla primary

Bir tx içinde birden fazla **Purchased**, **Refunded** veya **ProceedsPaid** olabilir. Örnek:

```
logIndex 24-28: Transfer (5 adet, buyer A'ya mint)
logIndex 29:    Minted (buyer A, quantity 5)
logIndex 30:    Purchased (buyer A, quantity 5)
logIndex 31-33: Transfer (3 adet, buyer B'ye mint)
logIndex 34:    Minted (buyer B, quantity 3)
logIndex 35:    Purchased (buyer B, quantity 3)
```

Mevcut algoritma sadece **logIndex 35 (Purchased B)** primary seçer. Purchased A ve ilişkili Minted/Transfer'ler "related" içinde düz ve karmaşık görünür.

**Beklenen:** Her Purchased kendi grubunda; ilişkili Minted ve Transfer'ler o Purchased altında nested.

#### B) RoleGranted – iki senaryo

**Constructor tx (ArtSense deploy):** Aynı tx'te DEFAULT_ADMIN_ROLE (0x00) + birden fazla OPERATOR ataması; hepsi aynı kontrattan. Bu durumda **tek primary** (DEFAULT_ADMIN ataması), diğerleri o grubun related'ı.

**Multi-contract emergency:** grantRole birden fazla kontrata aynı tx'te çağrıldığında her kontratın RoleGranted'ı **ayrı primary** olur.

#### C) Internal event eşlemesi

- **Minted:** İlgili Purchased'a bağlanmalı (buyer/to eşleşmesi, logIndex yakınlığı). OwnerMinted akışında Minted yok.
- **BoughtRefunded:** Refunded ile doğal ilişkisi yok. Purchased akışlarında ortaya çıkar; **Minted ile aynı seviyede** (Purchased'ın child'ı). Transfer child'ı olabilir.
- **Refunded:** Transfer eventleriyle ilişkilidir (token geri alımı).
- **ProceedsPaid:** İlişkilenecek child event yok; tek başına primary.

Mevcut mantık "Transfer → sonraki Minted" şeklinde; batch senaryoda yanlış eşleşmelere yol açıyor.

---

## 2. Yeni Model: Çoklu Primary ve Hiyerarşi

### 2.1 Temel Kavramlar

| Kavram | Açıklama |
|--------|----------|
| **Group** | Tek bir "kart" olarak gösterilecek birim. Bir primary event + onun altındaki tüm related/nested eventler. |
| **Primary event** | Grubun ana olayı (Purchased, Refunded, RoleGranted, Withdraw, vb.). |
| **Related event** | Aynı grupta ama primary olmayan event. |
| **Nested (parent-child)** | Purchased→Minted→Transfer, Purchased→BoughtRefunded→Transfer; OwnerMinted/Refunded→Transfer (2 aşama). |

### 2.2 Bir tx'te birden fazla group – temel ilke

**Genel kural:** Aynı tx içinde olsa bile her primary event, child'larıyla birlikte **ayrı değerlendirilir** ve kendi group'unu oluşturur.

- Bir transaction'da **birden fazla primary** olabilir (batch Purchased, batch Refunded, multi-contract RoleGranted/RoleRevoked, vb.).
- Her primary kendi **group**'unu oluşturur; child'ları (Minted, Transfer vb.) o primary'ye bağlanır.
- Sonuç: 1 tx → N group (N ≥ 1).

**Tek istisna:** `role = 0x00` (DEFAULT_ADMIN_ROLE) içeren RoleGranted ve aynı tx + aynı kontrattaki diğer RoleGranted eventleri. Bu durumda yalnızca DEFAULT_ADMIN_ROLE ataması primary; diğerleri (örn. OPERATOR atamaları) o grubun related'ı olur.

### 2.3 Hiyerarşi Kuralları

```
Group (kart) – Purchased akışı (3 aşama)
└── Primary (Purchased)
    ├── Minted (child, Minted ile BoughtRefunded aynı seviyede)
    │   └── Transfer (child of Minted) × N
    └── BoughtRefunded (child, Minted ile sibling)
        └── Transfer (child of BoughtRefunded) × N   // mümkün

Group (kart) – OwnerMinted / Refunded akışı (2 aşama)
└── Primary (OwnerMinted veya Refunded)
    └── Transfer (child of primary) × N

Group (kart) – ProceedsPaid
└── Primary (ProceedsPaid)   // child yok
```

- **Purchased** (3 aşama) → Minted (buyer eşleşmesi) → Transfer. BoughtRefunded da Purchased'ın child'ı; Minted ile **aynı seviyede** (sibling). BoughtRefunded'ın da Transfer child'ı olabilir.
- **OwnerMinted** (2 aşama) → Transfer. Minted yok; Refunded gibi sadece Transfer child.
- **Refunded** (2 aşama) → Transfer (token geri alımı). BoughtRefunded ile doğal ilişki yok.
- **ProceedsPaid** → İlişkilenecek event yok; tek başına primary.

### 2.4 Sibling Sıralama (Aynı Seviyedeki Eventler)

Grup içinde veya nested yapıda **aynı seviyede** (aynı parent'ın child'ları) bulunan eventler **en güncelden en eskiye** (yukarıdan aşağı) sıralanır:

- **Sıralama kuralı:** `logIndex DESC` (en yüksek logIndex = en güncel = en üstte)

---

## 3. Event Tipi Sınıflandırması

### 3.1 Primary eventler (grup başlatabilir)

| Tip | Batch? | Primary seçim notu |
|-----|--------|---------------------|
| ArtSenseCreated | Hayır | Tek |
| Purchased | Evet | Her biri ayrı group (child'larıyla birlikte) |
| Refunded | Evet | Her biri ayrı group (child'larıyla birlikte) |
| ProceedsPaid | Evet | Her biri ayrı group (child'larıyla birlikte) |
| OwnerMinted | Hayır | Tek (batch yok) |
| Withdraw | Nadir | Genelde tek |
| Deposit | Nadir | Genelde tek |
| ContractURIUpdated | Hayır | Tek |
| SaleEnabledUpdated | Hayır | Tek |
| MaxPerWalletUpdated | Hayır | Tek |
| PaymentTokenUpdated | Hayır | Tek |
| SaleQuantitiesUpdated | Hayır | Tek |
| SalePricesUpdated | Hayır | Tek |
| RefundParamsUpdated | Hayır | Tek |
| DueDateUpdated | Hayır | Tek |
| AuctionProceedsPerTokenUpdated | Hayır | Tek |
| OwnershipTransferred | Hayır | Tek |
| WalletLimitExclusionUpdated | Hayır | Tek |
| RoleGranted | Evet | **İstisna:** role=0x00 (DEFAULT_ADMIN_ROLE) varsa o primary, aynı kontrattaki diğerleri related. **Diğer:** Her biri ayrı group (multi-contract emergency dahil). |
| RoleRevoked | Evet | Her biri ayrı group (multi-contract emergency dahil) |
| RoleAdminChanged | Hayır | Tek |

### 3.2 Internal eventler (asla primary değil, parent'a bağlanır)

| Tip | Parent tip(ler) | Eşleşme ipucu |
|-----|-----------------|----------------|
| Minted | Purchased | buyer, quantity, logIndex |
| BoughtRefunded | Purchased | Purchased akışında Minted ile aynı seviyede; Transfer child'ı olabilir; Refunded ile ilişkisi yok |
| Transfer | Minted, BoughtRefunded, Refunded, OwnerMinted | Mint/BoughtRefunded: from=0x0, to, tokenId. Refunded/OwnerMinted: doğrudan primary'nin child'ı |

---

## 4. Primary Seçim Kuralları (Tx İçinde)

Bir tx'teki eventler logIndex'e göre sıralanır. **Genel ilke:** Aynı tx içinde olsa bile her primary, child'larıyla birlikte ayrı değerlendirilir. **Tek istisna:** DEFAULT_ADMIN_ROLE (role=0x00) içeren RoleGranted ve ilgili eventler.

### 4.1 Genel kural

- PRIMARY_EVENTS set'indeki her event → potansiyel primary.
- Batch tiplerde (Purchased, Refunded, ProceedsPaid, RoleGranted, RoleRevoked): her biri kendi group'unu oluşturur; child'ları o primary'ye bağlanır.
- OwnerMinted batch değildir; her zaman tek primary.

### 4.2 RoleGranted özel kuralı (tek istisna)

- **Tx'te `role = 0x00` (DEFAULT_ADMIN_ROLE) içeren RoleGranted varsa:**
  - Bu event **primary**.
  - Aynı tx + **aynı kontrat**tan gelen diğer RoleGranted'lar (örn. OPERATOR atamaları) bu primary'nin **related**'ı (sibling).
  - Farklı kontratlardan gelen RoleGranted'lar (multi-contract emergency) kendi primary'leri olmaya devam eder.
- **Tx'te role=0x00 yoksa:**
  - Her RoleGranted kendi primary'si (multi-contract veya normal tek atama).

### 4.3 Tek primary olan tipler

- ArtSenseCreated, OwnerMinted, Withdraw, Deposit, DueDateUpdated, SaleEnabledUpdated, vb.: tx'te bir tane varsa o primary.
- Aynı tx'te aynı tipten birden fazla varsa (nadir): her biri ayrı group.

---

## 5. Parent-Child Eşleştirme Kuralları

### 5.1 Purchased → Minted, BoughtRefunded → Transfer (3 aşama)

1. **Purchased** (primary) için:
   - `args.buyer` ile eşleşen **Minted** bul (aynı tx, logIndex yakınlığı).
   - **BoughtRefunded** da Purchased akışında ortaya çıkar; Minted ile **aynı seviyede** (sibling). buyer/refund eşleşmesi ile Purchased'a bağlanır.

2. **Minted** (Purchased'ın child'ı) için:
   - `from: 0x0`, `to: Minted.buyer` olan **Transfer** eventlerini bul.
   - logIndex aralığı: Minted'a yakın Transfer'ler (emit sırası kontrata bağlı).
   - TokenId'ler tutarlı olmalı (ardışık veya quantity kadar).

3. **BoughtRefunded** (Purchased'ın child'ı) için:
   - İlişkili **Transfer** eventleri olabilir (from=0x0, to, tokenId, logIndex aralığı).
   - Refunded ile doğal ilişkisi yok.

### 5.2 OwnerMinted / Refunded → Transfer (2 aşama)

- **OwnerMinted** (primary): İlişkili **Transfer** eventleri (to, tokenId, logIndex aralığı). Minted yok; doğrudan Transfer child.
- **Refunded** (primary): İlişkili **Transfer** eventleri (token geri alımı).
- BoughtRefunded Refunded'a bağlanmaz.

### 5.3 ProceedsPaid

- İlişkilenecek child event yok; tek başına primary.

### 5.4 Eşleşemeyen eventler

- Parent bulunamayan Minted/BoughtRefunded/Transfer → kendi primary'si olan gruba "orphan related" olarak eklenir veya tx'in "diğer" grubuna konur.
- Hiç primary yoksa: tüm eventler tek bir "fallback" grupta, en son emit edilen primary gibi gösterilir (mevcut davranışa benzer).

---

## 6. Veritabanı Şeması (Metadata)

### 6.1 Yeni Kolonlar (Event tablosu)

| Kolon | Tip | Açıklama |
|-------|-----|----------|
| `groupPrimaryId` | String? | Bu event'in ait olduğu grubun primary event'inin id'si. Primary event için kendi id'si. |
| `parentEventId` | String? | Doğrudan parent event'in id'si. Primary ve root related'lar için null. |
| `groupOrder` | Int? | Aynı tx içinde group'ların sıralaması (0, 1, 2...). Sıralama için. |

### 6.2 Örnek

Tx'te: Purchased A (id=p1), Minted (id=m1), Transfer×5 (id=t1..t5), Purchased B (id=p2), Minted (id=m2), Transfer×3 (id=t6..t8).

| id | type | groupPrimaryId | parentEventId | groupOrder |
|----|------|----------------|---------------|------------|
| p1 | Purchased | p1 | null | 0 |
| m1 | Minted | p1 | p1 | 0 |
| t1 | Transfer | p1 | m1 | 0 |
| ... | ... | ... | ... | ... |
| p2 | Purchased | p2 | null | 1 |
| m2 | Minted | p2 | p2 | 1 |
| t6 | Transfer | p2 | m2 | 1 |
| ... | ... | ... | ... | ... |

---

## 7. Uygulama Sırası (Önemli)

Migration backfill çalıştırılmadan **önce** algoritmanın doğru ve kapsayıcı olduğundan emin olunmalıdır:

1. **Algoritma implementasyonu** – Gruplama ve nested mantığı DB'den bağımsız yazılır (packages veya worker).
2. **Unit testler** – Bilinen tx'ler (batch Purchased, RoleGranted constructor tx, RoleGranted multi-contract, Refunded vb.) için beklenen group/nested çıktısı doğrulanır.
3. **Karşılaştırma** – Mevcut EventGroups.tsx ile aynı tx'ler için çıktı karşılaştırılır (beklenen farklar not edilir).
4. **Migration backfill** – Algoritma doğrulandıktan sonra script çalıştırılır.

---

## 8. Migration Backfill Stratejisi

### 8.1 Adımlar

1. **Migration:** Event tablosuna `groupPrimaryId`, `parentEventId`, `groupOrder` kolonları ekle (nullable).
2. **Backfill script:** Tüm mevcut eventleri tx hash + logIndex'e göre çek; **doğrulanmış** algoritmayı uygula; metadata hesapla ve güncelle.
3. **Ingest güncellemesi:** Yeni gelen eventler için metadata'yı insert sırasında hesapla ve yaz.
4. **API güncellemesi:** Metadata varsa buna göre grupla; yoksa (eski veri) fallback: runtime hesaplama veya migration sonrası kaldır.
5. **Frontend sadeleştirme:** Gelen gruplanmış JSON'u doğrudan render et; gruplama mantığını kaldır.

### 8.2 Backfill script pseudocode

```
FOR each distinct transactionHash IN events:
  eventsInTx = SELECT * FROM events WHERE transactionHash = ? ORDER BY logIndex
  groups = computeGroups(eventsInTx)  // Yeni algoritma
  FOR each group IN groups:
    primary = group.primary
    UPDATE events SET groupPrimaryId = primary.id, parentEventId = null, groupOrder = ? WHERE id = primary.id
    FOR each related IN group.related (depth-first):
      UPDATE events SET groupPrimaryId = primary.id, parentEventId = related.parent.id, groupOrder = ? WHERE id = related.id
```

### 8.3 computeGroups – yeni algoritma özeti

1. `sortedEvents = eventsInTx` (logIndex ASC).
2. **Primary'leri tespit et:**
   - PRIMARY_EVENTS'taki tüm eventleri listele.
   - **RoleGranted özel kuralı:** Tx'te role=0x00 (DEFAULT_ADMIN_ROLE) varsa → o event primary; aynı kontrattaki diğer RoleGranted'lar related (primary değil).
   - **Batch tipler** (Purchased, Refunded, ProceedsPaid, RoleRevoked): hepsi primary. RoleGranted (role≠0x00 veya farklı kontrat): hepsi primary.
   - **OwnerMinted:** Batch değil; tek primary.
   - Diğer tiplerde her biri ayrı primary.
3. **Her primary için group oluştur:**
   - Primary'yi group'a ekle.
   - Purchased: Minted, BoughtRefunded, Transfer (Minted veya BoughtRefunded'ın child'ı).
   - OwnerMinted, Refunded: sadece Transfer (2 aşama).
4. **Sibling sıralama:** Aynı seviyedeki eventler logIndex DESC (en güncel üstte).
5. **Eşleşmeyen eventler:** En yakın primary'nin grubuna "orphan" ekle veya ayrı fallback group.
6. `groupOrder`: primary'lerin logIndex sırasına göre 0, 1, 2...

---

## 9. Ingest Akışı (Yeni Eventler)

Webhook veya backfill ile gelen her event batch'i için:

1. Decode + `addBatchFromBackfill` (veya mevcut insert).
2. **Insert öncesi/sonrası:** Aynı tx'teki eventleri topla (yeni eklenenler + DB'deki mevcutlar).
3. Yeni algoritma ile `groupPrimaryId`, `parentEventId`, `groupOrder` hesapla.
4. Insert sırasında bu alanları da yaz (veya insert sonrası batch update).

**Not:** Yeni event tek başına gelirse, tx'teki diğer eventler zaten DB'de olabilir. O yüzden "aynı tx'teki tüm eventler" sorgusu gerekir.

---

## 10. API Response Formatı

### 10.1 Gruplanmış endpoint (örn. GET /api/events/grouped)

```json
{
  "groups": [
    {
      "primary": { "id": "...", "type": "Purchased", "blockNumber": 10367625, ... },
      "related": [
        {
          "event": { "id": "...", "type": "Minted", ... },
          "children": [
            { "event": { "id": "...", "type": "Transfer", ... }, "children": [] },
            ...
          ]
        }
      ]
    },
    {
      "primary": { "id": "...", "type": "Purchased", ... },
      "related": [ ... ]
    }
  ],
  "total": 2
}
```

### 10.2 Sorgu

- `?type=Purchased` → Sadece Purchased primary'li gruplar.
- `?address=0x...` → Sadece bu kontrata ait gruplar.
- `?limit=50&page=1` → Sayfalama.

API, `groupPrimaryId` ve `parentEventId` kullanarak bu ağacı DB'den okuyup inşa eder. Aynı seviyedeki eventler **logIndex DESC** ile sıralanır (en güncel üstte). Frontend sadece render eder.

---

## 11. Frontend Değişiklikleri

1. **EventGroups.tsx:** `groupEventsByTxHash`, `buildNestedStructure` kaldırılır.
2. **API'den gelen `groups`** doğrudan `EventGroup` bileşenine verilir.
3. `EventGroup` ve `NestedEventCard` aynı kalır; sadece veri kaynağı API olur.
4. **Display mapping:** `role = 0x00` (veya `DEFAULT_ADMIN_ROLE` bytes32) → arayüzde **"DEFAULT_ADMIN_ROLE"** olarak gösterilir. Ham değer backend'de saklanır; frontend sadece gösterimde bu eşleştirmeyi yapar.

---

## 12. Özet Checklist

- [ ] Yeni gruplama + nested algoritması implemente edilir (packages veya worker).
- [ ] Unit testler yazılır; bilinen tx'lerle doğrulanır.
- [ ] Mevcut EventGroups ile karşılaştırma yapılır.
- [ ] Event tablosuna `groupPrimaryId`, `parentEventId`, `groupOrder` kolonları eklenir.
- [ ] Migration backfill script yazılır ve çalıştırılır.
- [ ] Ingest (webhook + backfill) metadata hesaplaması eklenir.
- [ ] API'de `/events/grouped` veya mevcut endpoint gruplanmış format döner.
- [ ] Frontend gruplama mantığı kaldırılır, API response kullanılır.
- [ ] Frontend: `role = 0x00` → "DEFAULT_ADMIN_ROLE" display mapping eklenir.

---

## 13. Açık Noktalar (İmplementasyon Sırasında Netleştirilecek)

1. **Minted emit sırası:** Transfer'ler Minted'dan önce mi sonra mı? (Kontrat ABI ve test ile doğrulanacak.)
2. **BoughtRefunded / OwnerMinted / Refunded → Transfer eşleşmesi:** Hangi argümanlarla (tokenId, from/to, logIndex) ilişkilendirilecek?
3. **Orphan eventler:** Hangi primary grubuna konacak (en yakın logIndex, ilk primary, vb.)?
4. **role=0x00 tespiti:** bytes32 `DEFAULT_ADMIN_ROLE` tam değeri (0x00...00) ile karşılaştırma yöntemi.

---

## 14. Adım Adım İmplementasyon Planı

### Faz 1: Algoritma (DB'den bağımsız)

| Adım | Açıklama | Çıktı |
|------|----------|-------|
| 1.1 | `packages/events` veya `apps/worker/src/lib/event-grouping.ts` oluştur | Gruplama modülü |
| 1.2 | `PRIMARY_EVENTS`, `INTERNAL_EVENTS` sabitleri; `ParsedEvent` tipi | Tip sınıflandırması |
| 1.3 | `computeGroups(events: ParsedEvent[]): GroupedEvent[]` implementasyonu | Ana algoritma |
| 1.4 | Primary seçim: batch tipler, RoleGranted özel kuralı (role=0x00) | Primary tespiti |
| 1.5 | Parent-child: Purchased→Minted→Transfer, Purchased→BoughtRefunded→Transfer, OwnerMinted/Refunded→Transfer (2 aşama) | Nested yapı |
| 1.6 | Sibling sıralama: logIndex DESC | Sıralama |
| 1.7 | Unit testler: batch Purchased, BoughtRefunded→Transfer, OwnerMinted→Transfer (2 aşama), RoleGranted constructor, RoleGranted multi-contract, Refunded | Doğrulama |
| 1.8 | Mevcut EventGroups.tsx ile karşılaştırma (beklenen farklar not edilir) | Onay |

### Faz 2: Veritabanı ve Migration

| Adım | Açıklama | Çıktı |
|------|----------|-------|
| 2.1 | Prisma schema: Event tablosuna `groupPrimaryId`, `parentEventId`, `groupOrder` (nullable) | Migration dosyası |
| 2.2 | `prisma migrate dev` veya `prisma db push` | DB güncellemesi |
| 2.3 | Backfill script: tüm eventleri tx hash'e göre çek, `computeGroups` uygula, metadata güncelle | Script |
| 2.4 | Script'i çalıştır; sonuçları doğrula | Dolu metadata |

### Faz 3: Ingest Entegrasyonu

| Adım | Açıklama | Çıktı |
|------|----------|-------|
| 3.1 | Webhook handler: yeni event insert öncesi/sonrası aynı tx'teki eventleri topla | Tx bazlı batch |
| 3.2 | `computeGroups` çağır; `groupPrimaryId`, `parentEventId`, `groupOrder` hesapla | Metadata |
| 3.3 | `addBatchFromBackfill` veya insert'e metadata alanlarını ekle | Ingest güncellemesi |
| 3.4 | Backfill pipeline: aynı mantık (tx'teki tüm eventler için metadata) | Backfill uyumu |

### Faz 4: API

| Adım | Açıklama | Çıktı |
|------|----------|-------|
| 4.1 | `GET /api/events/grouped` veya mevcut endpoint'e `?grouped=true` | Gruplanmış endpoint |
| 4.2 | Metadata'dan ağaç inşa et: `groupPrimaryId`, `parentEventId` ile | Response formatı |
| 4.3 | Sibling sıralama (logIndex DESC) uygula | Sıralı response |
| 4.4 | Filtreler: type, address, limit, page | Query desteği |

### Faz 5: Frontend

| Adım | Açıklama | Çıktı |
|------|----------|-------|
| 5.1 | API'den `groups` çek; `groupEventsByTxHash`, `buildNestedStructure` kaldır | Sadeleştirme |
| 5.2 | `EventGroup`, `NestedEventCard` API response ile çalışacak şekilde güncelle | Render |
| 5.3 | `role = 0x00` → "DEFAULT_ADMIN_ROLE" display mapping | Gösterim |
| 5.4 | Eski gruplama kodu silinir; test | Tamamlanma |
