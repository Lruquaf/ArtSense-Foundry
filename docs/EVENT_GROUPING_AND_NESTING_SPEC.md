# Event Gruplama ve Nested Yapı Spesifikasyonu (V3)

Bu doküman, **Minted** ve **BoughtRefunded** eventlerinin artık sistemde bulunmadığı, geriye dönük migration yapılmayacağı **V3** durumuna göre,
event gruplama ve nested gösterim kurallarını tanımlar.

Odak noktamız:

- Sadece **mevcut V3 event tipleri** (özellikle `Purchased`, `OwnerMinted`, `Refunded`, `Transfer`, `RoleGranted`, `RoleRevoked`).
- Eski eventler için DB migration yapılmaması; yeni mantığın **ileri dönük** uygulanması.

---

## 1. Kavramlar

### 1.1 Group

- Bir **group**, tek bir transaction içindeki **bir primary event** ve ona bağlı **related eventler**den oluşur.
- Aynı tx içinde birden fazla primary olabilir → `1 tx → N group`.
- UI'de her group bir kart olarak gösterilir.

### 1.2 Primary Eventler

Primary olabilen event tipleri:

- `ArtSenseCreated`
- `Purchased`
- `Refunded`
- `ProceedsPaid`
- `OwnerMinted`
- `Withdraw`
- `Deposit`
- `ContractURIUpdated`
- `TokenURIsUpdated`
- `SaleEnabledUpdated`
- `MaxPerWalletUpdated`
- `PaymentTokenUpdated`
- `SaleQuantitiesUpdated`
- `SalePricesUpdated`
- `RefundParamsUpdated`
- `DueDateUpdated`
- `AuctionProceedsPerTokenUpdated`
- `OwnershipTransferred`
- `WalletLimitExclusionUpdated`
- `RoleGranted`
- `RoleRevoked`
- `RoleAdminChanged`

### 1.3 Internal Eventler

- `Transfer`

`Transfer` hiçbir zaman primary olmaz; uygun primary'nin altına **child** olarak eklenir.

---

## 2. Hiyerarşi Kuralları (V3)

### 2.1 Purchased → Transfer

Artık satın alma akışında sadece `Purchased` + ERC721 `Transfer` eventleri bulunur.

```text
Group - Purchased
└── Purchased
    ├── Transfer
    ├── Transfer
    └── Transfer
```

**Eşleştirme kuralları:**

- `Transfer.logIndex < Purchased.logIndex`
- `Transfer.args.to == Purchased.args.buyer`
- `Transfer.args.from == 0x0000...0000` ise yeni mint teslimidir
- `Transfer.args.from == contractAddress` ise sözleşme envanterinden teslimdir
- Mümkünse `Purchased.args.quantity` kadar **en yakın** transfer seçilir

> Not: Kontratın emit sırasına göre önce `Transfer` sonra `Purchased` olması beklenir; bu yüzden `logIndex < Purchased.logIndex` varsayımı kullanılır.

### 2.2 OwnerMinted → Transfer

`OwnerMinted` akışı iki aşamalıdır: sadece `OwnerMinted` + `Transfer`.

```text
Group - OwnerMinted
└── OwnerMinted
    ├── Transfer
    └── Transfer
```

**Eşleştirme kuralları:**

- `Transfer.logIndex < OwnerMinted.logIndex`
- `Transfer.args.from == 0x0000...0000`
- `Transfer.args.to == OwnerMinted.args.to`
- Mümkünse `OwnerMinted.args.quantity` kadar transfer seçilir

### 2.3 Refunded → Transfer

`Refunded` akışı da iki aşamalıdır: `Refunded` + `Transfer`.

```text
Group - Refunded
└── Refunded
    ├── Transfer
    └── Transfer
```

**Eşleştirme kuralları:**

- `Transfer.logIndex < Refunded.logIndex`
- `Transfer.args.to == contractAddress`
- `Transfer.args.from` ilgili kullanıcının adresi (`user`/`owner`/`buyer` arg'larından türetilir)
- `tokenId` bilgisi varsa birebir eşleşmeye öncelik verilir

### 2.4 ProceedsPaid ve Diğer Tekil Eventler

- `ProceedsPaid` → child üretmez, tek başına primary.
- Admin/konfigürasyon eventleri (`SaleEnabledUpdated`, `PaymentTokenUpdated`, `RoleAdminChanged` vb.) genellikle tek başına group oluşturur.

---

## 3. Çoklu Primary Kuralları

### 3.1 Batch Eventler

Aynı tx içinde birden fazla kez geçip **her biri ayrı group** oluşturan tipler:

- `Purchased`
- `Refunded`
- `ProceedsPaid`
- `RoleGranted` (istisna hariç)
- `RoleRevoked`

Her bir primary, kendi tx'inde sahip olduğu `Transfer` child'larıyla birlikte ayrı bir group olur.

### 3.2 RoleGranted İstisnası (DEFAULT_ADMIN_ROLE)

`RoleGranted` için tek özel durum:

- Tx içinde **`role = 0x00...00` (DEFAULT_ADMIN_ROLE)** varsa:
  - Bu event **primary** olur.
  - Aynı tx + **aynı kontrat** için emit edilen diğer `RoleGranted` eventleri (örn. OPERATOR atamaları) bu grubun **related**'ı olur.
- Farklı kontratlardan gelen `RoleGranted` eventleri yine kendi group'larını oluşturur (multi-contract emergency kullanımı).

`RoleRevoked` için özel istisna yoktur; her çağrı ayrı primary kabul edilir (özellikle multi-contract revoke senaryolarında).

---

## 4. Sıralama Kuralları

### 4.1 Okuma Sırası

- Tx içindeki eventler her zaman önce `logIndex ASC` ile okunur.
- Group oluştururken bu sıralama baz alınır.

### 4.2 UI'da Gösterim Sırası

- Aynı parent altındaki child eventler UI'da **`logIndex DESC`** ile gösterilir:
  - En güncel (`logIndex` en büyük) event **üstte**.
- Primary'ler arası `groupOrder`:
  - Aynı tx içindeki primary'ler için `groupOrder = primary.logIndex`'in sıralı index'idir (0, 1, 2...).

---

## 5. Örnekler

### 5.1 Tek Purchased

```text
logIndex 40: Transfer(from=0x0, to=Alice, tokenId=10)
logIndex 41: Transfer(from=0x0, to=Alice, tokenId=11)
logIndex 42: Purchased(buyer=Alice, quantity=2)
```

Beklenen group:

```text
Purchased(42)
├── Transfer(41)
└── Transfer(40)
```

Child'lar UI'da `logIndex DESC` ile gösterildiği için 41 üstte, 40 altta.

### 5.2 Inventory + Mint Karışık Satış

```text
logIndex 50: Transfer(from=contract, to=Bob, tokenId=3)
logIndex 51: Transfer(from=0x0, to=Bob, tokenId=12)
logIndex 52: Purchased(buyer=Bob, quantity=2)
```

Beklenen group:

```text
Purchased(52)
├── Transfer(51)  // yeni mint
└── Transfer(50)  // inventory
```

Her iki transfer de `to=Bob` ve `logIndex < 52` olduğu için bu Purchased grubuna bağlanır.

### 5.3 Aynı Tx İçinde İki Purchased

```text
logIndex 24: Transfer(to=A, tokenId=1)
logIndex 25: Transfer(to=A, tokenId=2)
logIndex 30: Purchased(buyer=A, quantity=2)
logIndex 31: Transfer(to=B, tokenId=3)
logIndex 35: Purchased(buyer=B, quantity=1)
```

Beklenen:

- `Purchased(buyer=A)` için:

```text
Purchased(A, 30)
├── Transfer(25)
└── Transfer(24)
```

- `Purchased(buyer=B)` için:

```text
Purchased(B, 35)
└── Transfer(31)
```

Her Purchased, child'larıyla birlikte ayrı group oluşturur (1 tx → 2 group).

### 5.4 OwnerMinted

```text
logIndex 10: Transfer(from=0x0, to=Artist, tokenId=5)
logIndex 11: Transfer(from=0x0, to=Artist, tokenId=6)
logIndex 12: OwnerMinted(to=Artist, quantity=2)
```

Beklenen:

```text
OwnerMinted(12)
├── Transfer(11)
└── Transfer(10)
```

---

## 6. Metadata Alanları

DB veya ingest katmanında tutulacak metadata:

| Alan | Açıklama |
|------|----------|
| `groupPrimaryId` | Event'in bağlı olduğu primary event id'si (primary için kendi id'si) |
| `parentEventId` | Doğrudan parent event id'si; primary için `null` |
| `groupOrder` | Aynı tx içindeki group sırası (0,1,2...) |

Örnek:

| id | type | groupPrimaryId | parentEventId | groupOrder |
|----|------|----------------|---------------|------------|
| p1 | Purchased | p1 | null | 0 |
| t1 | Transfer | p1 | p1 | 0 |
| t2 | Transfer | p1 | p1 | 0 |

---

## 7. Davranış ve Geriye Dönük Uyum

### 7.1 İleriye Dönük (Forward-Only) Uygulama

- **Geriye dönük migration yoktur.** Mevcut V2/V3 öncesi eventler için `groupPrimaryId` / `parentEventId` doldurulmayacaktır.
- Yeni ingest/backfill akışında, sadece **yeni gelen eventler** için metadata hesaplanır ve yazılır.

### 7.2 Eski Eventler için Fallback

- Eski eventler görüntüleneceği zaman:
  - Eğer metadata **yoksa**, API katmanı aynı algoritmayı **runtime'da** çalıştırıp geçici grouping yapabilir.
  - Bu geçici grouping DB'ye yazılmak **zorunda değildir**, sadece response seviyesinde kullanılabilir.
- Böylece UI tutarlı görünür, fakat eski data için ekstra migration yapma zorunluluğu olmaz.

---

## 8. Özet

Güncel V3 grouping modeli şu akışlar etrafında tanımlanır:

- `Purchased → Transfer`
- `OwnerMinted → Transfer`
- `Refunded → Transfer`
- `RoleGranted/RoleRevoked` ve diğer admin/konfigürasyon eventleri → tekil primary gruplar

`Minted` ve `BoughtRefunded` eventleri artık sistemde bulunmadığı için, bu dokümanda **hiçbir grouping kuralı bu tiplere dayanmaz**. Eski dokümanlar ve kodlar sadece tarihsel referans olarak kalmalıdır. V3 için tüm kurallar, burada tanımlanan primary + `Transfer` ilişkisi üzerinden düşünülmelidir.
