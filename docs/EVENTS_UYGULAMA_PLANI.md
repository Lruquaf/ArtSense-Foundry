# /events Sekmesi — Uygulama Planı

**Tarih:** 11 Mart 2026  
**Kaynak analiz:** `docs/EVENTS_TAB_ANALIZ.md`  
**Kapsam:** Kritik + Yüksek öncelikli düzeltmeler + UI iyileştirmeleri  
**Kural:** Kod değişikliği yapılmayacak; sadece adım adım ne yapılacağı tanımlanacak.

---

## Genel Değişiklik Haritası

```
DB Layer            API Layer            Hook Layer           UI Layer
──────────          ──────────           ──────────           ────────
schema.prisma       GET /api/events      useEventStream       page.tsx
  + transactionHash   excludeTypes         SSE → fetchEvents    filtreler üstte
  index               query param          reconnect backoff    stats filtreyle
                      default exclude      loadMore             pagination
                      ArtSenseCreated      total/hasMore        "Daha fazla"
events.ts                                  expose
  excludeType                             useEventStats
  filter option                            filterType/date
                    GET /api/events/stats
                      (değişmez)
```

---

## KISIM 1 — KRİTİK SORUNLAR

---

### 1.1 — `transactionHash` Kolonu İndeksleme

**Sorun:** `getEventsByTxHashes()` her Events sekmesi yüklenişinde `WHERE "transactionHash" IN (...)` sorgusu çalıştırıyor. Bu kolonda indeks yok → full sequential scan.

**Etkilenen dosyalar:**
- `packages/db/prisma/schema.prisma`
- `packages/db/prisma/migrations/` → yeni migration

#### Adım 1.1.1 — schema.prisma'ya indeks ekle

`Event` modelinde mevcut indeksler:
```prisma
@@index([blockNumber(sort: Desc)])
@@index([type])
@@index([contractAddress])
@@index([contractAddress, blockTimestamp(sort: Desc)])
@@index([createdAt(sort: Desc)])
@@index([groupPrimaryId, groupOrder])
```

**Eklenecek satır** (mevcut indeksler listesine, `@@map("events")` öncesine):
```prisma
@@index([transactionHash])
```

#### Adım 1.1.2 — Migration oluştur

```bash
cd packages/db
npx prisma migrate dev --name add_transaction_hash_index
```

Bu komut otomatik olarak şu SQL'i içeren bir migration dosyası üretir:
```sql
CREATE INDEX "events_transactionHash_idx" ON "events"("transactionHash");
```

#### Adım 1.1.3 — Kontrol

Migration sonrası:
```bash
npx prisma studio
# veya
psql $DATABASE_URL -c "\d events"
# events_transactionHash_idx satırını görmelisin
```

---

### 1.2 — SSE Event Gelince Tüm Liste Yeniden Algoritmayla Gruplanıyor

**Kök neden:** `addBatchEvents`'teki `onInserted` callback'i, DB'ye yazılan metadata-zengin versiyonu değil, orijinal input `ParsedEvent`'i çağırıyor. Bu yüzden SSE payload'ı metadata taşımıyor ve `hasGroupingMetadata` global kontrolü tüm listeyi fallback'e düşürüyor.

**Çözüm: İki Katmanlı Yaklaşım**

**Katman 1 — Kökteki Fix: `addBatchEvents`'te SSE payload'ına metadata ekle**

`packages/db/src/events.ts` içinde `onInserted` çağrılmadan önce metadata merge et:

```ts
// Mevcut:
const parsed = chunkById.get(normalizedId) ?? chunkById.get(c.id);
if (parsed) {
  insertedEvents.push(parsed); // metadata YOK
}

// Değiştirilecek:
const parsed = chunkById.get(normalizedId) ?? chunkById.get(c.id);
if (parsed) {
  const meta = metadataByEventId?.get(normalizedId) ?? metadataByEventId?.get(parsed.id);
  insertedEvents.push(
    meta
      ? { ...parsed, groupPrimaryId: meta.groupPrimaryId, parentEventId: meta.parentEventId ?? undefined, groupOrder: meta.groupOrder }
      : parsed
  );
}
```

Sonuç: SSE event artık `groupPrimaryId`, `parentEventId`, `groupOrder` taşır. `serializeEventArgs` bu alanları silmez (`{ ...event, args: serializeEventArgs(...) }` spread). Client'a metadata-zengin event ulaşır.

**Katman 2 — Defensive Layer: `EventGroups.tsx`'te per-tx hibrit gruplama**

`hasGroupingMetadata` global kontrolü kaldırılır. Yerine `buildGroupsMixed` gelir: her tx grubu için bağımsız karar.

```
events listesi → tx'e göre gruba ayır
  ├─ tx A: [e1(meta), e2(meta)]      → buildGroupsFromMetadata   (hızlı)
  ├─ tx B: [e3(meta), e4(meta)]      → buildGroupsFromMetadata   (hızlı)
  └─ tx C: [e5(no-meta)]             → computeGroupsForTx        (sadece bu tx)
```

Bu sayede:
- Mevcut 98 DB event → hızlı yol
- 2 yeni SSE event → sadece o 2 event için algoritma çalışır
- Metadata fix (katman 1) hayata geçince tüm SSE eventler de hızlı yola geçer

**SSE Handler + Debounce**

SSE event gelince iki şey paralel yapılır:
1. `matchesFilter` → evet ise state'e direkt ekle (anında görünüm)
2. Debounce 300ms → `fetchEvents()` (sibling context için DB'den tam set çek)

Debounce, batch webhook'ta 20 event geldiğinde 20 paralel API isteği yerine tek bir istek atar.

**Etkilenen dosyalar:**
- `packages/db/src/events.ts` — metadata merge in onInserted
- `apps/dashboard/app/events/EventGroups.tsx` — buildGroupsMixed
- `apps/dashboard/lib/hooks/useEventStream.ts` — SSE handler + debounce

---

## KISIM 2 — YÜKSEK ÖNCELİKLİ SORUNLAR

---

### 2.1 — Factory / ArtSense Akışlarının Tam Ayrışması

**Sorun:** `/events` sekmesi `ArtSenseCreated` eventlerini API'den çekip client-side filtreliyor. Bu:
- Gereksiz network trafiği
- `limit: 100`'den ArtSenseCreated kotal kesiyor (gerçek ArtSense event sayısı azalıyor)
- Stats toplamı ArtSenseCreated içeriyor (yanıltıcı)

**İstenen davranış:**
- `/events` sekmesi → SADECE ArtSense kontrat eventleri (ArtSenseCreated dahil değil)
- `/factory` sekmesi → SADECE `ArtSenseCreated` eventleri (zaten `filterType: "ArtSenseCreated"` ile çekiliyor)

**Etkilenen dosyalar:**
1. `packages/db/src/events.ts` — `GetEventsFilters`'a `excludeTypes` ekle
2. `apps/worker/src/routes/events.ts` — default olarak ArtSenseCreated hariç tut
3. `apps/dashboard/lib/hooks/useEventStream.ts` — query'de özel değişiklik gerekmez
4. `apps/dashboard/app/events/page.tsx` — client-side filter kaldır

#### Adım 2.1.1 — DB katmanı: `excludeTypes` filtresi

`packages/db/src/events.ts`'deki `GetEventsFilters` interface'ine yeni alan ekle:
```ts
export interface GetEventsFilters {
  // ... mevcut alanlar ...
  /**
   * Bu tipleri sonuçlardan çıkar. Events sekmesinde ArtSenseCreated'ı dışlamak için kullanılır.
   * type filtresi ile aynı anda kullanılamaz (type bir şey istiyor, excludeTypes ondan farklı şeyleri dışlıyor).
   */
  excludeTypes?: string[];
}
```

`buildWhere` fonksiyonuna ekleme:
```ts
// buildWhere() içinde, mevcut and[] listesi oluştururken:
if (excludeTypes && excludeTypes.length > 0) {
  and.push({ type: { notIn: excludeTypes } });
}
```

`getEventsWithUserFilter` raw SQL'inde ekleme:
```ts
// conditions listesi oluştururken:
if (filters.excludeTypes && filters.excludeTypes.length > 0) {
  conditions.push(
    Prisma.sql`e.type NOT IN (${Prisma.join(filters.excludeTypes.map(t => Prisma.sql`${t}`))})`
  );
}
```

#### Adım 2.1.2 — API route: default olarak ArtSenseCreated hariç tut

`apps/worker/src/routes/events.ts`'deki `GET /` handler'ında:

```ts
// Mevcut: const type = ...
// Eklenecek:

const includeFactory = req.query.includeFactory === "true";

// getEvents çağrısı:
let result = await getEvents({
  type,
  address,
  // ...diğer filtreler...
  // Explicit type filtresi yoksa Factory eventlerini dışla
  // Factory sekmesi zaten type=ArtSenseCreated ile istiyor; bu default onu etkilemez
  excludeTypes: (!type && !includeFactory) ? ["ArtSenseCreated"] : undefined,
});
```

**Mantık:**
- Eğer `type=ArtSenseCreated` açıkça belirtilmişse → `excludeTypes` devreye GİRMEZ (Factory sekmesi çalışır)
- Eğer `type` yok ve `includeFactory=true` yoksa → `ArtSenseCreated` otomatik dışlanır (Events sekmesi varsayılanı)
- `includeFactory=true` geçilirse → her şey dahil edilir (admin/debug için kapı açık)

#### Adım 2.1.3 — Dashboard: client-side filter kaldır

`apps/dashboard/app/events/page.tsx` içinde:

**Kaldırılacak kod (satır 61-63):**
```tsx
// SİL:
const filteredEvents = useMemo(
  () => events.filter((e) => e.type !== "ArtSenseCreated"),
  [events],
);
```

**Yerine:**
```tsx
// events direkt kullan; server-side zaten filtrelenmiş geliyor
```

Tüm `filteredEvents` referanslarını `events` ile değiştir.

#### Adım 2.1.4 — Stats'ta ArtSenseCreated dışlama

Stats API çağrısından ArtSenseCreated hariç tutmak için (2.2'de detaylı ele alınıyor, ama burada da not):
- `byType` filtrelemesi sayfa render'ında kalır
- `total` hesaplaması `byType` değerlerinin toplamı olarak yeniden hesaplanmalı (2.2'de ele alınıyor)

#### Adım 2.1.5 — SSE stream: Factory event filtresi

`GET /api/events/stream` endpoint'i tüm new event'leri SSE ile yayıyor, ArtSenseCreated dahil. İki seçenek:

**Seçenek A (Basit):** SSE'yi olduğu gibi bırak. Artık SSE geldiğinde `fetchEvents()` tetikleniyor ve server-side filtreli sonuç geliyor. Client'ta direkt render yok.

**Seçenek B (İdeal):** SSE stream'inde de type filtresi destekle — `GET /api/events/stream?excludeTypes=ArtSenseCreated`. Events sekmesi bağlantı kurarken bu parametreyi geçer. Factory sekmesi ise SSE kullanmıyor (`includeSiblings: false` ve polling odaklı).

**Öneri:** Seçenek A ile başla (daha az değişiklik). Seçenek B sonraki iterasyonda yapılabilir.

---

### 2.2 — Stats: Aktif Filtrelere Bağlı + ArtSenseCreated Dışlanması

**Sorun:**
1. Stats hook'u yalnızca `address` filtresiyle çağrılıyor; tarih/tip değişince stats güncellenmez
2. `stats.total`, `ArtSenseCreated`'ı içeriyor ama tip listesinde gösterilmiyor

**Etkilenen dosyalar:**
- `apps/dashboard/app/events/page.tsx`
- `apps/dashboard/lib/hooks/useEventStats.ts` (değişmez; zaten tüm parametreleri destekliyor)

#### Adım 2.2.1 — Stats hook çağrısını filtrelerle senkronize et

`apps/dashboard/app/events/page.tsx` içinde `useEventStats` çağrısı:

**Mevcut:**
```ts
const { data: stats, isLoading: statsLoading, refetch: refetchStats } = useEventStats({
  address: filterAddress.trim() || undefined,
});
```

**Değiştirilecek:**
```ts
const { data: stats, isLoading: statsLoading, refetch: refetchStats } = useEventStats({
  address: filterAddress.trim() || undefined,
  fromDate: filterFromDate || undefined,
  toDate: filterToDate || undefined,
  type: filterType !== "all" ? filterType : undefined,
});
```

**Yan etki:** `queryKey` zaten `[fromDate, toDate, type, address]` içeriyor; React Query otomatik olarak yeni filtreler için yeni istek atacak. Herhangi bir değişiklik gerektirmiyor.

#### Adım 2.2.2 — Stats toplamını ArtSenseCreated hariç hesapla

Stats bar render kodu:

**Mevcut:**
```tsx
<span>Toplam: <b>{stats.total}</b></span>
{Object.entries(stats.byType)
  .filter(([type]) => type !== "ArtSenseCreated")
  .map(([type, count]) => (
    <span key={type}>...</span>
  ))}
```

**Değiştirilecek:**
```tsx
{/* ArtSenseCreated dışlandıktan sonra gerçek toplam */}
const displayTotal = Object.entries(stats.byType)
  .filter(([type]) => type !== "ArtSenseCreated")
  .reduce((sum, [, count]) => sum + count, 0);

// Render'da:
<span>Toplam: <b>{displayTotal}</b></span>
{Object.entries(stats.byType)
  .filter(([type]) => type !== "ArtSenseCreated")
  .map(([type, count]) => (...))}
```

**Not:** Bu hesaplamayı `useMemo` içine al, her render'da yeniden çalışmasını önlemek için.

---

### 2.3 — Pagination UI

**Sorun:** API `total`, `hasMore`, `page`, `totalPages` döndürüyor; hook bunları tamamen yok sayıyor. Kullanıcı sadece ilk 100 eventi görebiliyor.

**Etkilenen dosyalar:**
- `apps/dashboard/lib/hooks/useEventStream.ts`
- `apps/dashboard/app/events/page.tsx`

#### Adım 2.3.1 — Hook'u pagination destekleyecek şekilde genişlet

`useEventStream.ts` değişiklikleri:

**State eklemeleri:**
```ts
const [currentPage, setCurrentPage] = useState(1);
const [totalEvents, setTotalEvents] = useState(0);
const [hasMore, setHasMore] = useState(false);
```

**`fetchEvents` güncelleme:**
```ts
const fetchEvents = useCallback(async (page = 1, append = false) => {
  if (!apiBase) return;
  try {
    if (!append) setLoading(true); else setLoadingMore(true);
    const baseUrl = apiBase.replace(/\/$/, "");
    const q = new URLSearchParams({ limit: "50", page: String(page) });
    // ... diğer filtreler ...
    const response = await fetch(`${baseUrl}/api/events?${q}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();

    if (append) {
      setEvents((prev) => {
        const existingIds = new Set(prev.map((e) => e.id));
        const newEvents = (data.events || []).filter((e: ParsedEvent) => !existingIds.has(e.id));
        return [...prev, ...newEvents];
      });
    } else {
      setEvents(data.events || []);
      setCurrentPage(1);
    }

    setTotalEvents(data.total || 0);
    setHasMore(data.hasMore || false);
    setError(null);
  } catch (err) {
    setError(err instanceof Error ? err.message : "Failed to fetch events");
  } finally {
    setLoading(false);
    setLoadingMore(false);
  }
}, [/* deps */]);

const loadMore = useCallback(() => {
  if (!hasMore || loadingMore) return;
  const nextPage = currentPage + 1;
  setCurrentPage(nextPage);
  fetchEvents(nextPage, true);
}, [hasMore, loadingMore, currentPage, fetchEvents]);
```

**Dönüş değeri güncellemesi:**
```ts
return {
  events,
  loading,
  loadingMore,    // yeni
  error,
  connected,
  useSSE,
  fetchEvents,
  loadMore,       // yeni
  totalEvents,    // yeni
  hasMore,        // yeni
};
```

**Önemli:** SSE event gelince debounce ile `fetchEvents(1, false)` çağrılır (sayfa 1'e sıfırla). Bu, yeni event geldiğinde listenin tepesini günceller, eski eventleri korur.

#### Adım 2.3.2 — Events page'e pagination UI ekle

`apps/dashboard/app/events/page.tsx`:

```tsx
const {
  events,
  loading,
  loadingMore,
  error,
  connected,
  useSSE,
  fetchEvents,
  loadMore,
  totalEvents,
  hasMore,
} = useEventStream({ ... });
```

Sayfa alt kısmına "Daha fazla yükle" butonu:
```tsx
{/* Alt: sayaç ve pagination */}
{events.length > 0 && (
  <div className="mt-6 flex flex-col items-center gap-3">
    <p className="text-sm text-neutral-500 dark:text-neutral-400">
      {events.length} / {totalEvents} event gösteriliyor
    </p>
    {hasMore && (
      <button
        type="button"
        onClick={loadMore}
        disabled={loadingMore}
        className="rounded-full border border-neutral-200 bg-white px-6 py-2.5 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300"
      >
        {loadingMore ? "Yükleniyor…" : `Daha fazla yükle (${totalEvents - events.length} kaldı)`}
      </button>
    )}
  </div>
)}
```

**Not:** Yeni SSE event gelince `fetchEvents(1, false)` çağrılır → state sıfırlanır → kullanıcı sayfa 2'deyse ilk sayfaya döner. Bu kabul edilebilir bir davranış (yeni data var, başa dön). İstenirse gelecekte "Yeni X event var, yükle" butonu pattern'ı uygulanabilir.

---

### 2.4 — SSE Yeniden Bağlanma (Exponential Backoff)

**Sorun:** SSE bağlantısı kesilince `setUseSSE(false)` ile kalıcı polling moduna geçiliyor; hiçbir zaman SSE tekrar denenmez.

**Etkilenen dosyalar:**
- `apps/dashboard/lib/hooks/useEventStream.ts`

#### Adım 2.4.1 — Reconnect state ekle

```ts
const reconnectAttemptsRef = useRef(0);
const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
const MAX_RECONNECT_ATTEMPTS = 5;      // 5 başarısız denemeden sonra polling'e geç
const BASE_RECONNECT_DELAY_MS = 1000;  // 1s → 2s → 4s → 8s → 16s
```

#### Adım 2.4.2 — SSE `useEffect`'te reconnect mekanizması kur

**Mevcut `onerror`:**
```ts
eventSource.onerror = () => {
  setConnected(false);
  eventSource.close();
  sseRef.current = null;
  setUseSSE(false); // ← kalıcı olarak kapatıyor
};
```

**Yeni `onerror`:**
```ts
eventSource.onerror = () => {
  setConnected(false);
  eventSource.close();
  sseRef.current = null;

  reconnectAttemptsRef.current += 1;

  if (reconnectAttemptsRef.current > MAX_RECONNECT_ATTEMPTS) {
    // Maksimum deneme aşıldı → polling'e geç (kalıcı)
    console.warn(`[SSE] ${MAX_RECONNECT_ATTEMPTS} başarısız deneme sonrası polling moduna geçiliyor`);
    setUseSSE(false);
    return;
  }

  // Exponential backoff ile yeniden bağlan
  const delay = BASE_RECONNECT_DELAY_MS * Math.pow(2, reconnectAttemptsRef.current - 1);
  console.info(`[SSE] Bağlantı kesildi. ${delay}ms sonra yeniden deneniyor... (deneme ${reconnectAttemptsRef.current}/${MAX_RECONNECT_ATTEMPTS})`);

  reconnectTimerRef.current = setTimeout(() => {
    // useSSE state'i değiştirmeden effect'i yeniden tetikle
    // Bu için useSSE'yi geçici false → true yapabiliriz VEYA
    // ayrı bir reconnectTrigger state kullanabiliriz
    setReconnectTrigger((n) => n + 1); // yeni state: number, artırılınca effect yeniden çalışır
  }, delay);
};
```

**Reconnect trigger state:**
```ts
const [reconnectTrigger, setReconnectTrigger] = useState(0);
```

**SSE useEffect bağımlılıkları güncellemesi:**
```ts
useEffect(() => {
  if (!useSSE || !apiBase) return;
  // ... SSE kurulum kodu ...
  
  eventSource.onopen = () => {
    reconnectAttemptsRef.current = 0; // başarılı bağlantı → sayacı sıfırla
    setConnected(true);
    fetchEvents();
  };
  
  // cleanup:
  return () => {
    if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
    eventSource.close();
    sseRef.current = null;
    setConnected(false);
  };
}, [useSSE, apiBase, fetchEvents, reconnectTrigger]); // reconnectTrigger eklendi
```

**Özet akış:**
```
SSE bağlantı hata
  → deneme < MAX → setTimeout(delay) → reconnectTrigger++ → useEffect yeniden çalışır → yeni EventSource
  → deneme >= MAX → setUseSSE(false) → polling moduna kalıcı geçiş
  → bağlantı başarılı → reconnectAttemptsRef.current = 0 → sayaç sıfırlandı
```

---

## KISIM 3 — UI LAYOUT DEĞİŞİKLİĞİ

---

### 3.1 — Filtre Alanını Stats'ın Üstüne Taşı + Stats'ı Filtreye Duyarlı Yap

**Mevcut düzen:**
```
[Header]
[Stats bar]
[Filtre alanı]
[Event listesi]
```

**Yeni düzen:**
```
[Header]
[Filtre alanı]           ← filtreler üste
[Stats bar]              ← stats filtrelerle güncelleniyor
[Event listesi]
```

**Etkilenen dosya:** `apps/dashboard/app/events/page.tsx`

#### Adım 3.1.1 — Sayfa JSX yapısını yeniden düzenle

Mevcut sayfa içinde iki büyük blok var:
- `{/* Stats summary */}` — satır 120-149
- `{/* Backfill + Filter */}` — satır 151-291

Bu blokların yerlerini değiştir. Header'dan sonra önce Filtre, ardından Stats gelecek:

```tsx
{/* 1. Header */}
<header>...</header>

{/* 2. Filtre + Kontrat seçici */}
<div className="mb-6 space-y-4">
  {/* Kontrat toggle + event type butonları + advanced filtreler */}
  ...
</div>

{/* 3. Stats (aktif filtrelere göre dinamik) */}
{!statsLoading && stats && (
  <div className="mb-6 ...">
    <h2>Event İstatistikleri</h2>
    {/* filterType !== "all" ise hangi tip için gösterildiğini belirt */}
    {filterType !== "all" && (
      <p className="text-xs text-neutral-500">
        Filtre: <b>{formatEventType(filterType)}</b>
        {filterFromDate && ` · ${filterFromDate}`}
        {filterToDate && ` – ${filterToDate}`}
      </p>
    )}
    <div>Toplam: <b>{displayTotal}</b></div>
    {/* byType chips */}
  </div>
)}

{/* 4. Event listesi */}
...
```

#### Adım 3.1.2 — Stats yüklenirken skeleton göster

Stats loading durumu için filtrenin altında placeholder:
```tsx
{statsLoading && (
  <div className="mb-6 animate-pulse rounded-xl bg-neutral-100 p-4 dark:bg-neutral-900">
    <div className="h-4 w-32 rounded bg-neutral-300 dark:bg-neutral-700" />
  </div>
)}
```

---

## Uygulama Sırası ve Bağımlılıklar

```
Önce yapılmalı (bağımsız):
  [1] schema.prisma → transactionHash index → migration (1.1)
  [2] events.ts → excludeTypes filtresi (2.1.1)

Bunlara bağımlı:
  [3] API route → excludeTypes query param + default ArtSenseCreated hariç (2.1.2)  ← [2] gerektirir
  [4] page.tsx → client-side filter kaldır (2.1.3)                                   ← [3] gerektirir
  [5] page.tsx → stats çağrısını filtrelerle senkronize et (2.2.1)                   ← bağımsız
  [6] page.tsx → stats totalde ArtSenseCreated dışla (2.2.2)                         ← bağımsız
  [7] useEventStream.ts → SSE debounce ile fetchEvents (1.2)                         ← bağımsız
  [8] useEventStream.ts → pagination desteği (2.3.1)                                 ← [7] ile birlikte
  [9] page.tsx → pagination UI (2.3.2)                                               ← [8] gerektirir
  [10] useEventStream.ts → SSE reconnect backoff (2.4)                               ← bağımsız
  [11] page.tsx → filtre/stats düzeni değiştir (3.1)                                 ← [5,6,9] sonra

Önerilen sıra: 1 → 2 → 3 → 4+5+6 (aynı anda) → 7+8 (aynı anda) → 9 → 10 → 11
```

---

## Regresyon Kontrol Listesi

Her adım sonrası kontrol edilmesi gerekenler:

| Test | Adım |
|---|---|
| Factory sekmesi `ArtSenseCreated` eventleri hâlâ görünüyor | 2.1.2 sonrası |
| Events sekmesinde `ArtSenseCreated` artık görünmüyor | 2.1.3 sonrası |
| Stats çiplerindeki toplam events sayısı ile liste sayısı tutarlı | 2.2.2 sonrası |
| SSE bağlantısı başarılı olunca `reconnectAttemptsRef` sıfırlanıyor | 2.4 sonrası |
| SSE kesilince 5 denemeden sonra polling moduna geçiyor | 2.4 sonrası |
| "Daha fazla yükle" butonu yeni sayfa ekliyor, mevcut listeyi silmiyor | 2.3.2 sonrası |
| Yeni SSE event gelince liste başa sıfırlanıyor (sayfa 1) | 1.2 + 2.3 sonrası |
| Tarih filtresi değişince stats güncelleniyor | 2.2.1 sonrası |
| DB migration'da events_transactionHash_idx index var | 1.1 sonrası |
| `getEventsByTxHashes` sorgusu artık index kullanıyor (EXPLAIN ANALYZE ile doğrula) | 1.1 sonrası |

---

## Özet: Değişen Dosyalar

| Dosya | Değişiklik |
|---|---|
| `packages/db/prisma/schema.prisma` | `@@index([transactionHash])` ekle |
| `packages/db/prisma/migrations/...` | Yeni migration dosyası |
| `packages/db/src/events.ts` | `GetEventsFilters`'a `excludeTypes?: string[]`; `buildWhere`'e; `getEventsWithUserFilter`'a |
| `apps/worker/src/routes/events.ts` | `excludeTypes` query param; default `ArtSenseCreated` hariç |
| `apps/dashboard/lib/hooks/useEventStream.ts` | SSE debounce fetch; pagination; reconnect backoff |
| `apps/dashboard/app/events/page.tsx` | client-side filter kaldır; stats sync; pagination UI; layout değiştir |
