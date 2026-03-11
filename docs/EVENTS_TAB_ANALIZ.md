# /events Sekmesi — Uçtan Uca Analiz Raporu

**Tarih:** 11 Mart 2026  
**Kapsam:** Frontend → API → DB tam akış; iyileştirme önerileri, eksikler, fazlalıklar

---

## 1. Mimari Özet

```
Blockchain (Sepolia)
       │  on-chain events
       ▼
Alchemy Webhook
       │  POST /api/webhook/artsense
       ▼
Worker: parseAlchemyWebhook()
       │  ParsedEvent[]
       ├──► computeGroups()              → metadataByEventId (groupPrimaryId, parentEventId, groupOrder)
       ▼
DB: addBatchEvents()                     → events tablosu (PostgreSQL)
       │                                 → event_stats tablosu (upsert)
       └──► emitNewEvents()              → EventEmitter (in-process SSE bus)
                   │
                   ▼
       GET /api/events/stream (SSE)
                   │
                   ▼
       Dashboard: useEventStream hook
                   │
                   ├─ SSE aktif   → matchesFilter() ile client-side filtre → setEvents
                   └─ SSE kapandı → GET /api/events polling (5s)
                                        │
                                        ▼
                             EventGroups bileşeni
                             ├─ hasGroupingMetadata? → buildGroupsFromMetadata()   (verimli)
                             └─ metadata yoksa       → groupEventsByTxHash()       (algoritmik)
```

---

## 2. Her Katmanın Ne Yaptığı

### 2.1 Frontend — `apps/dashboard/app/events/page.tsx`

Tüm filtre state'ini tutar: tip, kontrat adresi, blok aralığı, tarih aralığı, tx hash, token ID, kullanıcı adresi, gelişmiş filtreler toggle.

- `useSelectedContract()` context'inden seçili kontratı alır; "Tüm kontratlar" toggle'ı `filterAddress=""` yaparak API'ye tüm kontratlar için istek gönderir.
- `useEventStats()` → stats bar'ı doldurur (toplam, tip bazında sayılar).
- `useEventStream()` → event listesini SSE veya polling ile alır.
- **`ArtSenseCreated` eventlerini client-side filtreleyerek gizler** (Factory sekmesine aittir).
- `EventGroups` bileşenine filtrelenmiş listeyi iletir.

### 2.2 Frontend — `apps/dashboard/app/events/EventGroups.tsx`

İki gruplandırma stratejisi:
1. **DB metadata yolu** (`buildGroupsFromMetadata`): Tüm eventlerde `groupPrimaryId` ve `groupOrder` varsa sıfır hesaplama, sadece Map kullanarak grupları reconstruct eder.
2. **Fallback yolu** (`groupEventsByTxHash`): Metadata eksikse `computeGroupsForTx()` algoritmini çalıştırır.

Her grup bir `EventGroup` kartı olarak render edilir; primary event her zaman görünür, related eventler collapsible'dır.

### 2.3 Hook — `useEventStream.ts`

- `EventSource` ile SSE bağlantısı açar; `onopen` tetiklenince ilk `fetchEvents()` çağrısını yapar.
- SSE mesajlarında `newEvent` gelince `matchesFilter()` ile client-side kontrol edip state'e ekler.
- `onerror` → SSE kalıcı olarak kapatılır, polling moduna geçilir (5s interval).
- `matchesFilter` → type, address, block range, date range, txHash, tokenId, user (5 arg alanı) kontrol eder.

### 2.4 Hook — `useEventStats.ts`

React Query ile `GET /api/events/stats` sorgular. `staleTime: 30s`, `refetchInterval: 60s`. `onNewEvent` callback'i tetiklenince manuel `refetch()` çağrılır.

### 2.5 API — `GET /api/events` (Worker route)

Filtreler: `type`, `address`, `fromBlock`, `toBlock`, `fromDate`, `toDate`, `txHash`, `tokenId`, `user`, `limit` (max 1000), `page`.

`includeSiblings=true` (varsayılan) ise: type filtresi aktifken aynı tx'teki TÜM eventleri de getirir (ikinci DB sorgusu: `getEventsByTxHashes`). Bu, Events sekmesinde gruplanmış görünümü mümkün kılar.

Yanıt: `{ events, total, returned, page, totalPages, hasMore, timestamp }`.

### 2.6 API — `GET /api/events/stream` (SSE endpoint)

`eventEmitter.on("newEvent")` ile worker'ın emit ettiği her yeni event'i SSE olarak iletir. 30 saniyede bir `: ping` keepalive gönderir. Bağlantı kapanınca listener temizlenir.

### 2.7 API — `GET /api/events/stats`

`EventStats` tablosundan aggregate; filtreler: `fromDate`, `toDate`, `type`, `address`. Yanıt: `{ total, byType, byDay }`.

### 2.8 DB — `packages/db/src/events.ts`

| Fonksiyon | Ne Yapar |
|---|---|
| `addBatchEvents` | `createManyAndReturn` + `skipDuplicates`; metadata map'ten grouping alanlarını yazar; `incrementEventStats` çağırır; `onInserted` callback'leri tetikler |
| `addEvent` | Tekil insert; `findUnique` → `create` → `incrementEventStats` |
| `addBatchFromBackfill` | `addBatchEvents`'in ince sarmalayıcısı (alias) |
| `getEvents` | Prisma ORM ile sayfalama; user filtresi varsa `getEventsWithUserFilter`'a devreder |
| `getEventsWithUserFilter` | Raw SQL; JSONB içinde case-insensitive adres araması |
| `getEventsByTxHashes` | Tx hash listesiyle toplu event çekme (siblings için) |
| `getMinBlockNumber` / `getMaxBlockNumber` | Backfill için yardımcı aggregate |

### 2.9 DB — `packages/db/src/event-stats.ts`

| Fonksiyon | Ne Yapar |
|---|---|
| `incrementEventStats` | Her yeni event için `(date, type, contractAddress)` bazında sayacı artırır |
| `getEventStats` | `EventStats` tablosundan aggregate okuma |
| `backfillEventStats` | Mevcut event tablosundan istatistikleri sıfırdan hesaplar (migration sonrası) |

### 2.10 Event Grouping — `packages/event-grouping/src/index.ts`

**`computeGroupsForTx(eventsInTx)`**: Tek bir transaction içindeki eventleri hiyerarşik gruba çevirir.
1. `identifyPrimaries`: PRIMARY_EVENTS üyelerini primary olarak seçer. Özel durum: `RoleGranted` + `DEFAULT_ADMIN_ROLE` varsa yalnızca o primary; diğer RoleGranted'lar child olur.
2. Her primary için Transfer child'larını eşleştirir (`findPurchasedTransfers`, `findOwnerMintTransfers`, `findRefundTransfers`).
3. Atanmamış eventleri en yakın primary'ye (`logIndex` mesafesi) bağlar.
4. Primary yoksa son event primary yapılır (fallback).

**`computeGroups(events)`**: Birden fazla tx'teki eventleri işler → `{ groups, metadataByEventId }`. Metadata map worker tarafından DB'ye yazılır.

**`groupEventsByTxHash(events)`**: UI fallback'i; `computeGroupsForTx`'i her tx için çalıştırır, ardından `blockTimestamp DESC` sıralar.

---

## 3. Sorunlar, Eksikler ve İyileştirme Önerileri

### 3.1 KRİTİK — SSE Event Gelince Tüm Liste Algoritmayla Yeniden Gruplandırılıyor

**Dosya:** `EventGroups.tsx` + `useEventStream.ts`

**Sorun:** SSE üzerinden gelen yeni bir event, `groupPrimaryId` / `groupOrder` alanları olmadan gelir (sadece raw `ParsedEvent`). `setEvents` ile events dizisinin başına eklenir. `hasGroupingMetadata` tüm eventleri kontrol ettiği için, tek bir metadata-sız event varlığı yeterlidir ve TÜM listeyi `groupEventsByTxHash` fallback'ine düşürür. 100+ eventin tamamı `computeGroupsForTx` algoritmasından geçirilir — bu her SSE mesajında olur.

**Etki:** Gereksiz CPU harcaması; DB'den gelen sıralı, gruplu görünüm bozulabilir; mevcut grupların layout'u değişebilir.

**Öneri:**
- SSE handler'da `fetchEvents()` tetikle (tam DB refetch) veya
- SSE olayını state'e eklerken `groupPrimaryId` alanını boş string yerine geçici bir değerle işaretle, ya da
- SSE gelince sadece ilgili tx'in tüm eventlerini DB'den çekip grouping metadata'sıyla değiştir (hedefli refetch).

---

### 3.2 KRİTİK — `transactionHash` Kolonu İndekslenmiyor

**Dosya:** `packages/db/prisma/schema.prisma`

**Sorun:** `getEventsByTxHashes` fonksiyonu `WHERE "transactionHash" IN (...)` sorgusu çalıştırır, ancak `transactionHash` kolonu üzerinde hiçbir index yok.

```prisma
// Mevcut index yok:
// @@index([transactionHash])
```

`includeSiblings=true` (varsayılan) olan her Events sekmesi isteğinde bu sorgu sequential scan yapar. Event sayısı arttıkça doğrudan performans düşüşüne yol açar.

**Öneri:** `@@index([transactionHash])` ekle.

---

### 3.3 YÜKSEK — Stats Toplamı ArtSenseCreated İçeriyor, Sayı Yanıltıcı

**Dosya:** `apps/dashboard/app/events/page.tsx`

**Sorun:** Sayfa, `stats.total` değerini direkt gösteriyor (satır 130). Ancak `byType` gösteriminde `ArtSenseCreated` filtreleniyor (satır 133). Bu çelişki, toplam sayıda ArtSenseCreated'ı içerirken detayda göstermiyor.

```tsx
// Toplam: ArtSenseCreated dahil
<span>Toplam: <b>{stats.total}</b></span>

// Ama tip listesinde ArtSenseCreated yok
.filter(([type]) => type !== "ArtSenseCreated")
```

**Öneri:** `stats.total` yerine `byType` üzerindeki filtrelenmiş değerleri topla ve göster; ya da API'ye `excludeType=ArtSenseCreated` parametresi ekle.

---

### 3.4 YÜKSEK — `ArtSenseCreated` Eventleri Gereksiz Yere API'den Çekiliyor

**Dosya:** `apps/dashboard/app/events/page.tsx` + `useEventStream.ts`

**Sorun:** `useEventStream` hook'u API'ye `type` filtresi olmadan istek yapar (varsayılan "all"). Sunucu `ArtSenseCreated` eventlerini de döner. Bunlar client'ta filtrelenir:

```tsx
const filteredEvents = useMemo(
  () => events.filter((e) => e.type !== "ArtSenseCreated"),
  [events],
);
```

Bu, network bandwidth ve limit kota'sından israf yapar. `limit: 100` ile gelen listede `ArtSenseCreated` varsa gerçekte 100'den az event görüntülenir.

**Öneri:** API çağrısında `excludeType=ArtSenseCreated` query parametresi desteği ekle veya server-side olarak Events endpoint'inde ArtSenseCreated'ı çıkar.

---

### 3.5 YÜKSEK — Pagination Verisi Kullanılmıyor

**Dosya:** `useEventStream.ts`

**Sorun:** API yanıtı `total`, `totalPages`, `hasMore`, `page` döndürür ancak hook bunları tamamen yok sayar:

```ts
setEvents(data.events || []);
// total, hasMore, page → hiç kullanılmıyor
```

Sayfa sadece son 100 eventi gösteriyor. Kullanıcı toplamda kaç event olduğunu bilmiyor; daha eskilerini görecek yol yok.

**Öneri:** Hook'tan `{ events, total, hasMore, currentPage }` döndür; sayfada "Daha fazla yükle" veya "Tüm X eventi görüntüle" butonu ekle.

---

### 3.6 YÜKSEK — SSE Bağlantısı Kesilince Kalıcı Polling Moduna Geçiyor, Hiç Yeniden Bağlanmıyor

**Dosya:** `useEventStream.ts`

**Sorun:**
```ts
eventSource.onerror = () => {
  setConnected(false);
  eventSource.close();
  setUseSSE(false); // Kalıcı olarak SSE'yi kapatıyor
};
```

Network geçici kesilse, proxy yeniden başlasa veya worker restart olsa; SSE bir daha açılmaz. Kullanıcı sayfayı yenilemeli.

**Öneri:** Exponential backoff ile SSE yeniden bağlanma mekanizması ekle. Örneğin: 3 kez başarısız olduktan sonra polling'e geç, ama X dakika sonra SSE'yi tekrar dene.

---

### 3.7 ORTA — `formatEventType` Fonksiyonu İki Dosyada Kopyalandı

**Dosya:** `apps/dashboard/app/events/page.tsx` (satır 9-11) ve `EventGroups.tsx` (satır 14-16)

**Sorun:** Aynı satırlarca birbirine özdeş:
```ts
function formatEventType(type: string): string {
  return type.replace(/([A-Z])/g, " $1").trim();
}
```

**Öneri:** `apps/dashboard/lib/format.ts` (mevcut dosyaya) veya `apps/dashboard/lib/events.ts`'e taşı ve export et.

---

### 3.8 ORTA — Event Tipi Filtre Butonları Eksik (7/23)

**Dosya:** `apps/dashboard/app/events/page.tsx`

**Sorun:** `eventTypes` dizisi sadece 7 tip içeriyor:
```ts
const eventTypes = ["all", "Purchased", "Refunded", "ProceedsPaid", "Withdraw", "Deposit", "OwnerMinted", "OwnershipTransferred"];
```

Sistemde tanımlı 23 event tipi var (`types.ts`). Eksik olanlar: `TokenURIsUpdated`, `ContractURIUpdated`, `SaleEnabledUpdated`, `MaxPerWalletUpdated`, `PaymentTokenUpdated`, `SaleQuantitiesUpdated`, `SalePricesUpdated`, `RefundParamsUpdated`, `DueDateUpdated`, `AuctionProceedsPerTokenUpdated`, `WalletLimitExclusionUpdated`, `RoleGranted`, `RoleRevoked`, `RoleAdminChanged`, `Transfer`.

Bu eventler için gelişmiş filtreyi kullanmak gerekiyor; tek tek seçilemiyor.

**Öneri:** Tüm tipleri `EventType` union'ından otomatik üret, ya da sık/nadir şeklinde gruplama yap (dropdown menü, kategori bazında gruplar). "Admin" / "Financial" / "Transfer" kategorileri kullanılabilir.

---

### 3.9 ORTA — Stats Filtreleri ile Event Listesi Filtreleri Senkronize Değil

**Dosya:** `useEventStats.ts` + `page.tsx`

**Sorun:** Stats hook'u sadece `address` filtresiyle çağrılıyor:
```ts
useEventStats({ address: filterAddress.trim() || undefined })
```

Kullanıcı tarih aralığı veya tip filtresi ayarlasa bile stats bar güncellenmez. Gösterilen sayılar yanlış context verir.

**Öneri:** `useEventStats`'a `fromDate`, `toDate`, `type` parametrelerini de ilet.

---

### 3.10 ORTA — `addEvent` (Tekil Insert) N+1 Read Yapıyor

**Dosya:** `packages/db/src/events.ts`

**Sorun:**
```ts
export async function addEvent(event: ParsedEvent): Promise<boolean> {
  const existing = await prisma.event.findUnique({ where: { id } }); // 1. sorgu
  if (existing) return false;
  await prisma.event.create({ data: { ... } }); // 2. sorgu
  ...
}
```

İki DB round-trip yerine tek bir `upsert` veya Prisma'nın `skipDuplicates` özelliği kullanılabilir.

**Öneri:**
```ts
// Önerilen yaklaşım
const created = await prisma.event.createMany({
  data: [{ ...data }],
  skipDuplicates: true,
});
return created.count === 1;
```

---

### 3.11 ORTA — `incrementEventStats` Sıralı Upsert Yapıyor

**Dosya:** `packages/db/src/event-stats.ts`

**Sorun:**
```ts
for (const [key, delta] of keyToCount) {
  await prisma.eventStats.upsert(...); // Her iterasyonda tek DB çağrısı
}
```

Her farklı `(date, type, contractAddress)` kombinasyonu için ayrı await. 10 farklı kontrat × 5 tip = 50 sıralı DB çağrısı.

**Öneri:** `Promise.all(...)` ile paralel çalıştır veya tek bir raw SQL `INSERT ... ON CONFLICT DO UPDATE` ile batch yap.

---

### 3.12 ORTA — `addBatchFromBackfill` Gereksiz Alias

**Dosya:** `packages/db/src/events.ts`

**Sorun:**
```ts
export async function addBatchFromBackfill(
  incoming: ParsedEvent[],
  options?: AddBatchEventsOptions,
): Promise<number> {
  return addBatchEvents(incoming, options); // Sadece delegate ediyor
}
```

Hem isimlendirme kafa karıştırıcı hem de `AddBatchEventsOptions` type'ını kullandığı halde `AddBatchFromBackfillOptions` diye farklı bir interface da tanımlı (ama hiç kullanılmıyor).

**Öneri:** `addBatchFromBackfill`'i kaldır, backfill.ts'de doğrudan `addBatchEvents` kullan. Alternatif: gerçek anlamsal fark varsa bunu belgeye ekle.

---

### 3.13 ORTA — `buildGroupsFromMetadata` Sadece 1 Seviye Derinliği Destekliyor

**Dosya:** `EventGroups.tsx`

**Sorun:**
```ts
const related: NestedEvent[] = groupEvents
  .filter((e) => e.id !== primaryId && e.parentEventId === primaryId) // Sadece doğrudan child
  .map(...)
```

`computeGroupsForTx` teorik olarak `NestedEvent.children` ile derin hiyerarşi destekler. Eğer ilerleyen zamanlarda grandchild event'ler oluşursa (ör. `parentEventId` → başka bir child'ı gösteriyorsa), bu eventler UI'da görünmez.

Şu an için algoritma sadece 1 derinlik üretiyor, bu yüzden kritik değil; ancak algoritma değişirse UI sessizce kırılır.

**Öneri:** `buildGroupsFromMetadata`'yı recursive yap, ya da tek seviye derinliğinin kesin kısıt olduğunu dokümante et.

---

### 3.14 ORTA — `getEventsWithUserFilter` ile `buildWhere` Arasındaki Mantık Çıkışı

**Dosya:** `packages/db/src/events.ts`

**Sorun:** `getEvents()` içinde user filtresi varsa `getEventsWithUserFilter`'a devrediliyor. Bu fonksiyon, `buildWhere`'deki tüm filtreleri (type, address, txHash, block range, date range, tokenId) **manuel olarak** Raw SQL'de tekrar uyguluyor. `buildWhere`'e yeni bir filtre eklenirse, `getEventsWithUserFilter`'a da eklenmesi gerekiyor; ancak bu kolayca gözden kaçar.

**Öneri:**
- `buildWhere`'den üretilen Prisma where koşullarını Raw SQL'e dönüştüren ortak bir helper yaz, ya da
- Prisma'nın raw query yerine `$queryRawUnsafe`'i daha yapısal kullan, ya da
- Kullanıcı araması için PostgreSQL Full-Text Search veya ayrı bir indexed kolona taşımayı değerlendir.

---

### 3.15 ORTA — `backfillEventStats` Tüm Event Tablosunu Belleğe Çekiyor

**Dosya:** `packages/db/src/event-stats.ts`

**Sorun:**
```ts
const events = await prisma.event.findMany({
  select: { type: true, contractAddress: true, blockTimestamp: true },
});
```

Pagination yok. 100k+ event varsa bu işlem bellek sorununa yol açabilir.

**Öneri:** `take`/`skip` ile chunk'lara böl veya DB tarafında aggregate yap:
```sql
SELECT DATE(to_timestamp("blockTimestamp")), type, "contractAddress", COUNT(*)
FROM events GROUP BY 1,2,3
```

---

### 3.16 DÜŞÜK — `ETHERSCAN_BASE` Sepolia'ya Hardcoded

**Dosya:** `EventGroups.tsx`

**Sorun:**
```ts
const ETHERSCAN_BASE = "https://sepolia.etherscan.io";
```

Network değişirse tüm linkler kırılır.

**Öneri:** `process.env.NEXT_PUBLIC_CHAIN_ID` veya bir config dosyasından oku; mainnet, Sepolia, Base vb. için mapping yap.

---

### 3.17 DÜŞÜK — `formatTimestamp` Lokali Türkçe'ye Hardcoded

**Dosya:** `EventGroups.tsx`

**Sorun:**
```ts
return date.toLocaleString("tr-TR", { ... });
```

Uluslararası kullanıcılar veya farklı deployment'lar için yanlış format.

**Öneri:** `undefined` (sistem lokali) veya `navigator.language` kullan; ya da sabit ISO-8601 formatı tercih et.

---

### 3.18 DÜŞÜK — `formatTimestamp` İçindeki Block Number Heuristik Tehlikeli

**Dosya:** `EventGroups.tsx`

**Sorun:**
```ts
if (ts >= 5e6 && ts <= 2e7) {
  return `Block #${ts.toLocaleString()}`;
}
```

5.000.000 – 20.000.000 arası değerler hem Sepolia blok numarası hem de geçerli Unix timestamp (1970 + ~2 ay) olabilir. Bu aralıktaki gerçek bir timestamp "Block #5312000" gibi yanlış gösterilir. Backfill zaten gerçek timestamp'i DB'ye yazıyor; bu kod yolu hiç çalışmamalı.

**Öneri:** Bu heuristiği kaldır; `blockTimestamp`'in her zaman Unix seconds olduğunu kabul et.

---

### 3.19 DÜŞÜK — Header'da `ContractLabel` İki Kez Gösteriliyor

**Dosya:** `apps/dashboard/app/events/page.tsx`

**Sorun:** Hem `<header>` bloğunda (satır 96-103) hem de filtre barında (satır 188-194) seçili kontrat etiketlenir. Aynı bilgi çift gösterilmiş oluyor.

**Öneri:** Header'daki `ContractLabel`'ı kaldır; filtre barındaki yeterli.

---

### 3.20 DÜŞÜK — SSE Multi-Instance Desteği Yok

**Dosya:** `apps/worker/src/routes/events.ts` + `sse-emitter.ts`

**Sorun:** `eventEmitter` in-process Node.js EventEmitter. Birden fazla worker instance çalışıyorsa, bir instance'da işlenen event diğer instance'a bağlı SSE client'larına ulaşmaz.

**Öneri:** Horizontal scaling gerekirse Redis Pub/Sub veya benzer bir message broker ile SSE broadcast katmanını ayrıştır.

---

### 3.21 DÜŞÜK — `includeSiblings` Mantığı Ters Yazılmış

**Dosya:** `apps/worker/src/routes/events.ts`

**Sorun:**
```ts
const includeSiblings = req.query.includeSiblings !== "false";
```

Parametre yoksa `true` kabul ediliyor; yani varsayılan siblings dahil. Okunabilirlik açısından `=== "true"` || `!== "false"` ayrımı karışıklık yaratıyor.

**Öneri:**
```ts
const includeSiblings = req.query.includeSiblings !== "false"; // mevcut, kabul edilebilir
// veya daha açık:
const includeSiblings = req.query.includeSiblings === undefined || req.query.includeSiblings === "true";
```

Ya da default parametreyi açıkça dokümante et.

---

### 3.22 DÜŞÜK — `siblings` Sorgusu Büyük `IN` Listesi Üretebilir

**Dosya:** `apps/worker/src/routes/events.ts`

**Sorun:** `getEventsByTxHashes(txHashes)` → limit 100 event varsa en fazla 100 unique tx hash → `WHERE "transactionHash" IN (100 değer)`. Bu kısa vadede sorun değil, ancak `transactionHash` indeksi yoksa (bkz. 3.2) ve koşul 3.2 düzeltilmezse yavaşlar.

---

### 3.23 BİLGİ — `addBatchEvents` Chunk Size 100

**Dosya:** `packages/db/src/events.ts`

```ts
const BATCH_CHUNK_SIZE = 100;
```

Backfill genellikle blok başına çok sayıda event getirir. Prisma'nın `createManyAndReturn` ile `skipDuplicates` kombinasyonunda chunk başına bir DB round-trip yapılıyor. Bu genelde iyi; PostgreSQL'in parametre limiti (~65k) aşılmıyor. Değer olduğu gibi bırakılabilir.

---

## 4. Kullanılmayan / Fazla Kod

| Öğe | Konum | Durum |
|---|---|---|
| `AddBatchFromBackfillOptions` interface | `packages/db/src/events.ts` | Tanımlanmış ama hiç kullanılmıyor; `addBatchFromBackfill` signature'ı `AddBatchEventsOptions` kullanıyor |
| `addBatchFromBackfill` fonksiyonu | `packages/db/src/events.ts` | `addBatchEvents`'in birebir delegate'i; anlamsal fark yok |
| `getMinBlockNumber` | `packages/db/src/events.ts` | Backfill'de kullanılıyor mu kontrol edilmeli; genel backfill `BackfillState` tablosunu kullanıyor |
| `byDay` alanı EventStats yanıtında | `apps/dashboard/lib/api.ts` + `packages/db/src/event-stats.ts` | `getEventStats` `byDay` döndürüyor; `useEventStats` bunu alıyor; ama `EventsPage` sadece `byType` kullanıyor; `byDay` hiç render edilmiyor |
| `pollingIntervalMs: 5000` | `apps/dashboard/app/events/page.tsx` | Hook varsayılanı zaten 5000; explicit geçmeye gerek yok |

---

## 5. Eksik Özellikler

| Özellik | Önem | Açıklama |
|---|---|---|
| **"Daha fazla yükle" / Pagination UI** | Yüksek | Sadece ilk 100 event görünüyor; API'nin sayfalama desteği kullanılmıyor |
| **Tüm event tiplerini kapsayan filtre** | Orta | `TokenURIsUpdated`, `RoleGranted` vb. için hızlı filtre butonu yok |
| **byDay grafiği** | Orta | `EventStats` `byDay` veriyi döndürüyor ama UI'da gösterilmiyor; stats bar sadece totals gösteriyor |
| **Gerçek zamanlı stats güncellemesi** | Orta | SSE'den event gelince `refetchStats` tetikleniyor, doğru; ancak stats `address` dışında filtreli değil |
| **Export / CSV** | Düşük | Filtrelenmiş event listesini dışa aktarma yok |
| **Event detay sayfası / modal** | Düşük | `args` tek satırda gösteriliyor; büyük args nesneleri için expand/pretty-print yok |
| **SSE yeniden bağlanma** | Yüksek | Geçici ağ kesintisinden sonra otomatik yeniden bağlanma mekanizması yok |

---

## 6. Performans Değerlendirmesi

| Alan | Durum | Not |
|---|---|---|
| `createManyAndReturn` + `skipDuplicates` | ✅ İyi | Batch insert için doğru tercih |
| `Promise.all([findMany, count])` | ✅ İyi | Paralel sorgu |
| `getEventsByTxHashes` IN sorgusu | ⚠️ İndeks Eksik | `transactionHash` indeksi yok (bkz. 3.2) |
| `incrementEventStats` sıralı upsert | ⚠️ Yavaş | Paralel yapılabilir |
| `backfillEventStats` tüm bellekte | ⚠️ Ölçek sorunu | Chunk'lanmalı |
| `addEvent` findUnique + create | ⚠️ Gereksiz RT | `createMany+skipDuplicates` ile tek çağrıya indirilmeli |
| SSE event → client-side re-grouping | ⚠️ Yüksek öncelik | Tüm liste `computeGroupsForTx`'e gidiyor |
| EventGroups useMemo | ✅ İyi | Gereksiz re-render'lar engelleniyor |
| `computeGroupsForTx` O(n²) iç döngüler | ✅ Kabul Edilebilir | Tx başına event sayısı küçük; problem değil |

---

## 7. Özet — Öncelikli Aksiyon Listesi

### Kritik (Hemen Yapılmalı)
1. **`schema.prisma`'ya `@@index([transactionHash])` ekle** — her Events isteği bir full scan yapıyor
2. **SSE event gelince `fetchEvents` tetikle** — tüm liste algoritmayla yeniden gruplanıyor

### Yüksek (Sonraki Sprint)
3. **Stats'tan `ArtSenseCreated`'ı çıkar** — toplam sayı yanıltıcı
4. **`ArtSenseCreated`'ı server-side filtrele** — gereksiz network trafiği
5. **Pagination UI ekle** — 100'den fazla eventi göstermek için
6. **SSE yeniden bağlanma mekanizması** — geçici kesintide polling'e kalıcı düşme sorunu

### Orta (Backlog)
7. `formatEventType` fonksiyonunu tek yere taşı
8. Stats'ı aktif filtrelerle senkronize et (fromDate, toDate, type)
9. `addEvent` tek sorguda yap (skipDuplicates)
10. `incrementEventStats` paralel upsert
11. Tüm event tiplerini filtre menüsüne ekle (dropdown/kategoriler)
12. `getEventsWithUserFilter` ile `buildWhere` divergence riskini gider
13. `byDay` verisini kullanarak basit bir grafik ekle

### Düşük (Tech Debt)
14. `ETHERSCAN_BASE` ve locale'i env/config'den oku
15. `formatTimestamp` blok heuristiğini kaldır
16. `addBatchFromBackfill` alias'ını kaldır, `AddBatchFromBackfillOptions`'ı sil
17. Header'daki duplicate `ContractLabel`'ı kaldır
18. `backfillEventStats` chunk'lı yap
