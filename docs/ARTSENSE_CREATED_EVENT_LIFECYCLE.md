# ArtSenseCreated Event Yaşam Döngüsü

Bu dokümanda Factory webhook’tan başlayarak **ArtSenseCreated** event’inin nasıl alındığı, nereye kaydedildiği, nasıl yayıldığı ve arayüzde nasıl gösterildiği adım adım anlatılmaktadır.

---

## 1. Tetikleyici: Alchemy → Worker

**Ne olur:** Sepolia’da ArtSenseFactory kontratında `createArtSense` çağrıldığında zincirde `ArtSenseCreated(address indexed artsense, string name, string symbol, address indexed deployer)` event’i emit edilir. Alchemy, bu kontratı dinleyen **Custom Webhook** ile event’i worker’a POST eder.

**Çağrı:**
- **URL:** `https://<worker-host>/api/webhook/factory`
- **Method:** `POST`
- **Headers:** `Content-Type: text/plain` (veya `*/*`), `x-alchemy-signature: <hmac-sha256-hex>`
- **Body:** Ham string (Alchemy’nin gönderdiği JSON). Express tarafında **raw string** olarak alınır (imza doğrulama için byte-identical olmalı).

**Worker tarafı (server.ts):**
```ts
app.use("/api/webhook", text({ type: "*/*" }), webhookRoutes);
```
- `text({ type: "*/*" })` ile body `req.body` olarak **string** gelir (parse edilmiş JSON değil).

---

## 2. Route: POST /api/webhook/factory

**Dosya:** `apps/worker/src/routes/webhook.ts`

**Akış:**
1. `requestId` üretilir, log: `[webhook/factory] 📨 POST [requestId]`.
2. Body boşsa → `200 { success: true, message: "Empty body - health check acknowledged" }`.
3. `ALCHEMY_FACTORY_WEBHOOK_SIGNING_KEY` yoksa → `500`.
4. `x-alchemy-signature` yoksa → `401`.
5. `processFactoryWebhook(body, signature, signingKey)` çağrılır.
6. Başarılıysa → `200 { success: true, newContractAddress?, timestamp, requestId }`.
7. Başarısızsa → `500 { error, message, newContractAddress?, requestId }`.

---

## 3. İmza Doğrulama

**Dosya:** `apps/worker/src/lib/webhook.ts` → `verifyAlchemySignature(body, signature, signingKey)`

- **signingKey:** `ALCHEMY_FACTORY_WEBHOOK_SIGNING_KEY` (Alchemy Dashboard’daki webhook’un “Signing key” / AUTH TOKEN).
- Body aynen (UTF-8 string) HMAC-SHA256 ile hash’lenir; `whsec_` prefix’i varsa hem tam key hem `whsec_` olmadan deneme yapılır.
- Sonuç hex string olarak `x-alchemy-signature` ile karşılaştırılır. Eşleşmezse `false` döner ve handler `{ success: false, error: "Invalid signature" }` döner.

---

## 4. Payload Parse: parseFactoryWebhook

**Dosya:** `apps/worker/src/lib/webhook.ts` → `parseFactoryWebhook(payload)`

**Girdi:** `JSON.parse(body)` ile elde edilen `payload` (object).

**Desteklenen formatlar:**
- **Format 1:** `payload.block.logs` — dizi, her eleman bir log veya transaction wrapper.
- **Format 2:** `payload.event.data.block.logs` — Alchemy Custom Webhook (GRAPHQL) formatı.
- **Format 3:** `payload.event.activity[]` — Alchemy Address Activity; her `item.log` bir log.

**Log toplama:**
- Factory adresi: `getArtSenseFactoryAddress("sepolia")` (veya `LatestDeployment.json`).
- Sadece `log.address` veya `log.account?.address` Factory adresiyle eşleşen log’lar alınır.
- Alchemy bazen `block.logs[i]` içinde `transaction: { hash }, logs: [ ... ]` verir; bu durumda içteki `logs` açılıp her biri `transaction.hash` ile birlikte toplanır.

**Decode:**
- Toplanan her log için viem `decodeEventLog` ile Factory ABI kullanılır (`getArtSenseFactoryABI("sepolia")`).
- Event adı `ArtSenseCreated` değilse atlanır.
- İlk decode edilen ArtSenseCreated için şu nesne döndürülür:

**Çıktı (FactoryWebhookResult):**
```ts
{
  newContractAddress: string;   // args.artsense veya args.newContractAddress (lowercase)
  blockNumber: number;
  transactionHash: string;      // lowercase
  logIndex: number;
  deployer?: string;
  name?: string;
  symbol?: string;
  emittingContractAddress?: string;  // log'un ait olduğu kontrat = Factory adresi
}
```

ArtSenseCreated yoksa `null` döner; handler başarılı sayılır, event kaydı yapılmaz.

---

## 5. KnownContract Kaydı

**Dosya:** `apps/worker/src/lib/factory-webhook-handler.ts`

**Çağrı:** `addKnownContract(addr, { createdAt, createdAtBlock, creator, name, symbol })`

- **addr:** Yeni ArtSense kontrat adresi (lowercase).
- **createdAt:** `blockNumber * 1000` (yaklaşık ms).
- **createdAtBlock:** `blockNumber`.
- **creator:** deployer adresi.
- **name / symbol:** event args’tan.

**Veritabanı:** `packages/db` → `KnownContract` modeli (Prisma `known_contracts` tablosu).

- Yeni kontrat ArtSense webhook’un “addresses” listesine eklenmek üzere kullanılır (Alchemy variable güncellemesi).
- Hata olursa handler `{ success: false, error: "...", newContractAddress: addr }` döner; event kaydı yapılmaz.

---

## 6. Event Kaydı (DB)

**Dosya:** `apps/worker/src/lib/factory-webhook-handler.ts` → `addEvent(artsenseCreatedEvent)`

**Oluşturulan event nesnesi (ParsedEvent):**
```ts
{
  id: `${transactionHash}-${logIndex}`,   // lowercase, benzersiz
  type: "ArtSenseCreated",
  contractAddress: emittingAddress,       // Factory adresi (lowercase); arayüz filtresi için kritik
  transactionHash: result.transactionHash.toLowerCase(),
  blockNumber: result.blockNumber,
  blockTimestamp: Math.floor(createdAtMs / 1000),
  logIndex: result.logIndex,
  args: {
    newContractAddress: addr,
    deployer: result.deployer,
    name: result.name,
    symbol: result.symbol,
  },
}
```

**addEvent (packages/db/src/events.ts):**
- `id` normalize edilir (`toLowerCase`).
- `prisma.event.findUnique({ where: { id } })` ile duplicate kontrolü; varsa `false` döner (insert yok).
- Yoksa `prisma.event.create({ data: { id, type, contractAddress, transactionHash, blockNumber, blockTimestamp, logIndex, args } })`.
- `contractAddress` ve `transactionHash` DB’ye lowercase yazılır.
- `incrementEventStats([{ type, contractAddress, blockTimestamp }])` ile `event_stats` tablosu güncellenir.

**Prisma model (events tablosu):**
| Alan             | Tip     | Açıklama                          |
|------------------|--------|-----------------------------------|
| id               | String | PK, `txHash-logIndex` (lowercase) |
| type             | String | "ArtSenseCreated"                 |
| contractAddress  | String | Factory adresi (lowercase)        |
| transactionHash | String | lowercase                         |
| blockNumber      | BigInt |                                   |
| blockTimestamp   | BigInt | Unix saniye                       |
| logIndex         | Int    |                                   |
| args             | Json   | { newContractAddress, deployer, name, symbol } |
| createdAt        | DateTime | otomatik                        |

Insert başarılıysa `true`, duplicate’se `false` döner.

---

## 7. SSE ile Yayın

**Dosya:** `apps/worker/src/lib/factory-webhook-handler.ts` → `emitNewEvents([artsenseCreatedEvent])`

**Dosya:** `apps/worker/src/lib/sse-emitter.ts`

- `eventEmitter` (Node EventEmitter), `eventEmitter.emit("newEvent", event)` ile her event’i dinleyenlere iletir.
- Sadece **yeni insert edilen** event için çağrılır (`eventInserted === true` ise).

**SSE endpoint (apps/worker/src/routes/events.ts):**
- `GET /api/events/stream` → `Content-Type: text/event-stream`, `Cache-Control: no-cache`, `Connection: keep-alive`.
- İlk mesaj: `data: {"type":"connected"}\n\n`.
- `eventEmitter.on("newEvent", onNewEvent)` ile dinlenir; her yeni event’te:
  - `serializeEventArgs(event.args)` ile BigInt’ler string’e çevrilir.
  - `data: ${JSON.stringify({ type: "newEvent", event: serialized })}\n\n` yazılır.
- Her 30 saniyede `: ping\n\n` gönderilir.
- İstek kapanınca listener kaldırılır.

Yani ArtSenseCreated DB’ye yazıldığı anda, `/api/events/stream`’e bağlı tüm istemciler aynı event’i anında alır.

---

## 8. Alert Oluşturma

**Dosya:** `apps/worker/src/lib/factory-webhook-handler.ts`

- Sadece **event gerçekten insert edildiyse** (`eventInserted === true`):
  - `createAlert({ type: "event_admin", severity: "critical", code: "artsense_created", message: "Yeni ArtSense kontratı deploy edildi: ...", metadata: { ... } })`.
- Metadata: `eventType`, `txHash`, `contractAddress`, `newContractAddress`, `deployer`, `name`, `symbol`, `blockNumber`.

Alchemy aynı event’i birden fazla kez gönderebilir; duplicate insert yapılmadığı için ikinci seferde alert tekrar oluşturulmaz.

---

## 9. Alchemy Variable Güncelleme

**Dosya:** `apps/worker/src/lib/factory-webhook-handler.ts` → `updateCustomWebhookVariable(getCustomWebhookVariableName(), { add: [addr] })`

- ArtSense Custom GraphQL webhook’un “addresses” listesine yeni kontrat adresi eklenir; böylece bu kontratın Purchased, Minted vb. event’leri de ArtSense webhook’tan gelmeye başlar.

---

## 10. Yeni Kontrat İçin Backfill

**Dosya:** `apps/worker/src/lib/factory-webhook-handler.ts` → `performBackfillForNewContract(addr, result.blockNumber)`

- Yeni ArtSense kontratının creation block’undan güncel block’a kadar zincirden event’ler çekilir ve DB’ye eklenir (ArtSense event’leri, ArtSenseCreated değil). Yanıt beklenmez; arka planda çalışır.

---

## 11. Dashboard: Event’leri Çekme

**Bileşen:** `apps/dashboard/components/factory/FactoryEventsList.tsx`

**Hook:** `useEventStream({ filterType: "ArtSenseCreated", filterAddress: "", pollingIntervalMs: 8000 })`

- **filterAddress: ""** → Sadece tip filtresi; adres filtresi yok. Böylece DB’deki **tüm** ArtSenseCreated event’leri gelir (contractAddress’i Factory veya başka bir şey olsa da).

**useEventStream (apps/dashboard/lib/hooks/useEventStream.ts):**

1. **API base:** `process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000"` (worker’ın adresi olmalı).
2. **İlk istek:** SSE’ye bağlanır: `new EventSource(`${apiBase}/api/events/stream`)`.
3. **onopen:** `fetchEvents()` çağrılır.
4. **fetchEvents:**  
   `GET ${apiBase}/api/events?type=ArtSenseCreated&limit=100`  
   (filterAddress boş olduğu için `address` query parametresi eklenmez.)
5. **Yanıt:** `{ events, total, returned, page, totalPages, hasMore, timestamp }`.  
   `setEvents(data.events || [])`.
6. **SSE onmessage:** Gelen mesaj `{ type: "newEvent", event }` ise ve `matchesFilter(event)` (tip ArtSenseCreated, adres filtresi boş olduğu için geçer) ise event listeye baştan eklenir (duplicate id kontrolü ile).

**Worker GET /api/events (apps/worker/src/routes/events.ts):**
- Query: `type=ArtSenseCreated`, `address` boş, `limit=100`, `page=1`.
- `getEvents({ type: "ArtSenseCreated", limit: 100, page: 1 })` çağrılır (address yok).
- **packages/db** `getEvents` → `buildWhere` sadece `type: "ArtSenseCreated"` ile filtreler; `prisma.event.findMany({ where, orderBy: [{ blockNumber: "desc" }, { logIndex: "desc" }], skip, take })`.
- Event’ler `serializeEventArgs` ile serialize edilir (BigInt → string).
- Dönen: `{ events, total, returned, page, totalPages, hasMore, timestamp }`.

Yani Factory sekmesi hem ilk yüklemede hem “Yenile” ile worker’daki `/api/events?type=ArtSenseCreated&limit=100` sonucunu gösterir; SSE ile gelen yeni event’ler de anında listeye eklenir.

---

## 12. Arayüzde Gösterim

**Bileşen:** `apps/dashboard/components/factory/FactoryEventsList.tsx`

- **events** (ParsedEvent[]) → `mapFactoryEvent` ile UI için dönüştürülür:
  - **artsenseAddress:** `args.artsense` || `args.artsenseAddress` || `args.newContractAddress`
  - **name:** `args.name`
  - **symbol:** `args.symbol`
  - **deployer:** `args.deployer`
  - **timestamp:** `event.blockTimestamp`
  - **transactionHash,** **factoryAddress** (event.contractAddress) aynen.

Tablo sütunları: Date (formatTimestamp), Contract (name, symbol, artsense link), Deployer (link), Tx (Etherscan link).

Butonlar:
- **Yenile:** `fetchEvents()` — aynı GET /api/events çağrısını tekrarlar.
- **Zincirden yükle:** `POST /api/events/backfill-factory` → worker zincirden ArtSenseCreated’ları çekip DB’ye yazar, ardından `fetchEvents()`.

---

## Özet Akış Şeması

```
Alchemy (Factory event) 
  → POST /api/webhook/factory (body: raw JSON string, header: x-alchemy-signature)
  → verifyAlchemySignature(body, signature, ALCHEMY_FACTORY_WEBHOOK_SIGNING_KEY)
  → JSON.parse(body) → parseFactoryWebhook(payload)
  → addKnownContract(addr, ...)           → known_contracts tablosu
  → addEvent(artsenseCreatedEvent)       → events tablosu (id, type, contractAddress, args, ...)
  → incrementEventStats(...)             → event_stats tablosu
  → emitNewEvents([event])               → eventEmitter.emit("newEvent", event)
  → GET /api/events/stream dinleyenlere  → data: {"type":"newEvent","event":{...}}\n\n
  → updateCustomWebhookVariable(...)     → Alchemy ArtSense webhook addresses
  → createAlert(artsense_created)        → alerts tablosu
  → performBackfillForNewContract(...)   → arka planda yeni kontrat event’leri

Dashboard (Factory sekmesi):
  → useEventStream({ filterType: "ArtSenseCreated", filterAddress: "" })
  → EventSource(apiBase + "/api/events/stream") + GET apiBase + "/api/events?type=ArtSenseCreated&limit=100"
  → events state güncellenir → mapFactoryEvent → tablo (Date, Contract, Deployer, Tx)
```

---

## Duplicate (Çift Kayıt) Konusu

**Soru:** Önceden yaşanan duplicate’in sebebi birden fazla format mıydı?

**Kısa cevap:** Hayır. Birden fazla format **çift kayda** değil, bazen **hiç kayda geçmemeye** yol açıyordu. Duplicate koruması zaten var.

### 1. Aynı payload’da birden fazla format

Bir istekte hem `data.block.logs` hem `data.event.data.block.logs` gelebilir; ikisi de işlenince aynı log teorik olarak `logs` dizisine **iki kez** eklenebilir. Ama `parseFactoryWebhook` sadece **ilk** eşleşen ArtSenseCreated için `return` ediyor; döngüde ikinci log’a hiç gelinmiyor. Yani webhook başına **en fazla bir** `addEvent` çağrısı olur. Çift kayıt buradan oluşmaz.

### 2. Duplicate’e karşı koruma

- **DB:** Event id’si `txHash-logIndex` (benzersiz). `addEvent` önce `findUnique({ where: { id } })` yapıyor; kayıt varsa insert etmeden `false` dönüyor.
- **Alert:** Sadece `eventInserted === true` iken `createAlert("artsense_created")` çağrılıyor. İkinci webhook’ta aynı event için insert yapılmadığından alert de tekrar oluşturulmuyor (yorum: “Alchemy duplicate webhook’ta ikinci kez alert oluşturulmaz”).
- **SSE:** Sadece insert edilen event’ler için `emitNewEvents` çağrılıyor; duplicate insert olmadığı için aynı event iki kez SSE’ye gitmez.

Yani duplicate, “birden fazla format” yüzünden değil; format farkı yüzünden bazen **parse’ın hiç çalışmaması** (event’in hiç gelmemesi) yaşanıyordu.

### 3. Birden fazla formatın asıl etkisi: Bazen hiç parse edilmemesi

Alchemy bazen **sadece** `event.data.block.logs` formatında gönderiyor; burada her eleman `{ transaction: { hash }, logs: [ ... ] }` (iç içe yapı). Eski kodda `block.logs` doğrudan **log nesneleri** dizisi gibi okunuyordu; nested `transaction.logs` yapısı desteklenmediği için:

- Log’lar toplanmıyordu,
- `parseFactoryWebhook` null dönüyordu,
- Event hiç DB’ye yazılmıyordu.

Yani “birden fazla format” = bazen bir format parse edilip kayıt oluyordu, bazen diğer format gelince parse edilmediği için **kayıt hiç olmuyordu**. Duplicate değil, **eksik kayıt** sorunu vardı. Şu an hem düz hem nested (ve gerekiyorsa `event.activity[].log`) formatları desteklendiği için aynı event hangi formatta gelirse gelsin bir kez parse edilip bir kez yazılıyor; duplicate tarafı id + `eventInserted` ile korunuyor.

---

## Kritik Noktalar

1. **Body ham string:** Webhook route’unda body mutlaka raw string olmalı; imza bu string üzerinden hesaplanır.
2. **contractAddress = Factory:** Event’in arayüzde “Factory events” listesinde çıkması için `contractAddress` Factory adresi olarak kaydedilir (`emittingContractAddress ?? factoryAddress ?? addr`). Eski kodda bazen yeni kontrat adresi yazılıyordu; bu düzeltildi.
3. **Event id:** `txHash-logIndex` (lowercase). Aynı log iki kez gelirse duplicate insert yapılmaz.
4. **SSE:** Sadece gerçekten insert edilen event’ler için `emitNewEvents` çağrılır; duplicate’ler SSE’ye gitmez.
5. **Dashboard API URL:** `NEXT_PUBLIC_API_URL` worker’ın gerçek URL’i olmalı; aksi halde Factory sekmesi event’leri çekemez.
