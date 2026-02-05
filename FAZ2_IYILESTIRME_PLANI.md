# Faz 2 İyileştirme Planı - Problem Tanımları ve Çözüm Önerileri

**Tarih:** 4 Şubat 2026  
**Versiyon:** 1.0  
**Durum:** Analiz ve Planlama Aşaması

---

## 📋 İçindekiler

1. [Genel Bakış](#genel-bakış)
2. [Problem 1: Webhook Reliability](#problem-1-webhook-reliability)
3. [Problem 2: Event Processing Optimization](#problem-2-event-processing-optimization)
4. [Problem 3: Database İyileştirmeleri](#problem-3-database-iyileştirmeleri)
5. [Problem 4: Real-time Updates](#problem-4-real-time-updates)
5. [Problem 5: Event Validation ve Monitoring](#problem-5-event-validation-ve-monitoring)
6. [Problem 6: Event Filtering ve Search](#problem-6-event-filtering-ve-search)
7. [Önceliklendirme ve Uygulama Sırası](#önceliklendirme-ve-uygulama-sırası)

---

## 🎯 Genel Bakış

Faz 2 (MVP-2) kapsamında event'lerin webhook üzerinden yakalanması, parse edilmesi ve database'e kaydedilmesi temel olarak tamamlanmış durumda. Ancak production-ready bir sistem için aşağıdaki kritik iyileştirmeler gerekmektedir:

### Mevcut Durum Özeti

**✅ Çalışan Özellikler:**
- Alchemy webhook signature verification
- Event parsing ve decoding (viem ile)
- Database'e event kaydetme (Prisma)
- Duplicate detection (id-based)
- Historical backfill endpoint
- Frontend event feed (polling ile)

**⚠️ İyileştirme Gereken Alanlar:**
1. Webhook failure durumunda event kaybı riski
2. Her event için ayrı DB write (performance sorunu)
3. Polling-based real-time updates (verimsiz)
4. Event validation eksikliği
5. Gelişmiş filtering ve search yok
6. Monitoring ve alerting eksik

---

## 🔴 Problem 1: Webhook Reliability

### Problem Tanımı

**Mevcut Durum:**
- Webhook endpoint'i (`/api/webhook`) başarısız olduğunda event kaybı riski var
- Retry mekanizması yok
- Dead letter queue yok
- Webhook health monitoring yok

**Risk Analizi:**
- **Yüksek Risk:** Network timeout, database connection failure, parsing error durumlarında event'ler kaybolabilir
- **Orta Risk:** Geçici hatalar (rate limiting, temporary DB unavailability) için retry yok
- **Düşük Risk:** Alchemy'in kendi retry mekanizması var ama yeterli olmayabilir

**Etkilenen Senaryolar:**
1. Database connection pool exhaustion
2. Network timeout (webhook processing çok uzun sürerse)
3. Parsing error (yeni bir event type eklendiğinde)
4. Rate limiting (çok fazla event geldiğinde)
5. Worker crash/restart durumları

### Çözüm Önerileri

#### Çözüm 1.1: Retry Queue Sistemi (Önerilen)

**Yaklaşım:** In-memory veya database-based retry queue

**Avantajlar:**
- Basit implementasyon
- Worker restart sonrası da çalışır (DB-based ise)
- Exponential backoff desteği
- Configurable retry limits

**Dezavantajlar:**
- Database-based ise ek DB load
- In-memory ise worker restart'ta kayıp riski

**Implementasyon Detayları:**

```typescript
// Yeni tablo: webhook_retry_queue
interface WebhookRetry {
  id: string; // UUID
  payload: string; // Raw webhook body
  signature: string; // x-alchemy-signature
  attempts: number; // Retry sayısı
  lastAttempt: Date;
  nextRetryAt: Date; // Exponential backoff
  error: string | null; // Son hata mesajı
  createdAt: Date;
}

// Retry stratejisi:
// - İlk retry: 1 dakika sonra
// - İkinci retry: 5 dakika sonra
// - Üçüncü retry: 15 dakika sonra
// - Dördüncü retry: 1 saat sonra
// - Max 5 deneme, sonrası DLQ'ya
```

**Adımlar:**
1. `packages/db/prisma/schema.prisma` içine `WebhookRetry` modeli ekle
2. `apps/worker/src/lib/webhook-retry.ts` oluştur (retry logic)
3. `apps/worker/src/routes/webhook.ts` içinde error handling'i güncelle
4. Background worker ekle (retry queue'yu periyodik kontrol et)
5. Dead letter queue tablosu ekle (`webhook_dlq`)

**Alternatif Yaklaşım:** Redis-based queue (daha performanslı ama ek dependency)

#### Çözüm 1.2: Dead Letter Queue (DLQ)

**Amaç:** Max retry sayısını aşan webhook'ları manuel inceleme için sakla

**Implementasyon:**
```typescript
interface DeadLetterQueue {
  id: string;
  originalPayload: string;
  signature: string;
  finalError: string;
  attempts: number;
  createdAt: Date;
  resolved: boolean; // Manuel olarak çözüldü mü?
  resolvedAt: Date | null;
  resolvedBy: string | null; // Admin kullanıcı
}
```

**Kullanım Senaryoları:**
- Yeni event type eklendiğinde schema güncellemesi gerekebilir
- Parsing error'ları manuel inceleme gerektirebilir
- Admin dashboard'da DLQ görüntüleme ve retry butonu

#### Çözüm 1.3: Webhook Health Monitoring

**Metrikler:**
- Webhook success rate (son 1 saat, 24 saat)
- Average processing time
- Retry queue size
- DLQ size
- Failed webhook count (son 24 saat)

**Implementasyon:**
```typescript
// Yeni tablo: webhook_metrics
interface WebhookMetrics {
  id: string;
  timestamp: Date;
  success: boolean;
  processingTimeMs: number;
  eventsProcessed: number;
  errorType: string | null; // 'signature', 'parsing', 'database', etc.
}
```

**Dashboard Endpoint:**
```
GET /api/webhook/health
Response: {
  successRate24h: 0.98,
  avgProcessingTime: 150,
  retryQueueSize: 5,
  dlqSize: 2,
  recentErrors: [...]
}
```

### Önerilen Çözüm Kombinasyonu

**Kısa Vadeli (MVP):**
1. ✅ Database-based retry queue
2. ✅ Dead letter queue
3. ✅ Basic health metrics

**Orta Vadeli:**
4. ✅ Admin dashboard'da DLQ görüntüleme
5. ✅ Manual retry butonu
6. ✅ Alerting (DLQ size > threshold)

---

## ⚡ Problem 2: Event Processing Optimization

### Problem Tanımı

**Mevcut Durum:**
- Her event için ayrı `addEvent()` çağrısı yapılıyor (`processWebhook` içinde loop)
- Her `addEvent()` çağrısı ayrı DB query (N+1 problem)
- Batch insert yok
- Transaction rollback handling yok

**Performans Etkisi:**
- 10 event geldiğinde → 10 ayrı DB write
- Her write için network round-trip
- Database connection pool tüketimi
- Yavaş processing → webhook timeout riski

**Kod Referansı:**
```typescript
// apps/worker/src/lib/webhook.ts:539-548
let storedCount = 0;
for (const event of events) {
  const inserted = await addEvent(event); // Her event için ayrı DB call
  if (inserted) {
    storedCount++;
  }
}
```

### Çözüm Önerileri

#### Çözüm 2.1: Batch Insert (Önerilen)

**Yaklaşım 1: Prisma Transaction ile Batch Upsert**

```typescript
// packages/db/src/events.ts
export async function addBatchEvents(events: ParsedEvent[]): Promise<number> {
  if (events.length === 0) return 0;
  
  let added = 0;
  await prisma.$transaction(async (tx) => {
    for (const event of events) {
      const id = eventIdKey(event.id);
      const existing = await tx.event.findUnique({ where: { id } });
      if (!existing) {
        await tx.event.create({
          data: {
            id,
            type: event.type,
            contractAddress: event.contractAddress,
            transactionHash: event.transactionHash,
            blockNumber: BigInt(event.blockNumber),
            blockTimestamp: BigInt(event.blockTimestamp),
            logIndex: event.logIndex,
            args: event.args as object,
          },
        });
        added++;
      }
    }
  });
  return added;
}
```

**Avantajlar:**
- Transaction safety (all-or-nothing)
- Mevcut Prisma kullanımı
- Duplicate detection korunuyor

**Dezavantajlar:**
- Hala N query (her event için findUnique + create)
- Büyük batch'lerde yavaş olabilir

**Yaklaşım 2: Raw SQL Batch Insert (Daha Performanslı)**

```typescript
// packages/db/src/events.ts
export async function addBatchEventsRaw(events: ParsedEvent[]): Promise<number> {
  if (events.length === 0) return 0;
  
  // Prisma raw SQL kullanarak batch insert
  const values = events.map(event => {
    const id = eventIdKey(event.id);
    return `(
      '${id}',
      '${event.type}',
      '${event.contractAddress.toLowerCase()}',
      '${event.transactionHash.toLowerCase()}',
      ${event.blockNumber},
      ${event.blockTimestamp},
      ${event.logIndex},
      '${JSON.stringify(event.args).replace(/'/g, "''")}'::jsonb
    )`;
  }).join(',');
  
  const query = `
    INSERT INTO "Event" (id, type, "contractAddress", "transactionHash", "blockNumber", "blockTimestamp", "logIndex", args)
    VALUES ${values}
    ON CONFLICT (id) DO NOTHING
    RETURNING id;
  `;
  
  const result = await prisma.$queryRawUnsafe<Array<{ id: string }>>(query);
  return result.length;
}
```

**Avantajlar:**
- Tek SQL query
- Çok daha hızlı (100 event için ~50ms vs ~500ms)
- PostgreSQL'in native batch insert optimizasyonu

**Dezavantajlar:**
- SQL injection riski (dikkatli sanitization gerekli)
- Type safety azalıyor
- Prisma'nın type checking'inden faydalanamıyoruz

**Yaklaşım 3: Prisma Extension ile Batch Insert (En İyi Denge)**

```typescript
// packages/db/src/events.ts
export async function addBatchEventsOptimized(events: ParsedEvent[]): Promise<number> {
  if (events.length === 0) return 0;
  
  // Chunk'lar halinde işle (100'lük gruplar)
  const CHUNK_SIZE = 100;
  let totalAdded = 0;
  
  for (let i = 0; i < events.length; i += CHUNK_SIZE) {
    const chunk = events.slice(i, i + CHUNK_SIZE);
    
    // Önce mevcut olanları bul (batch query)
    const ids = chunk.map(e => eventIdKey(e.id));
    const existing = await prisma.event.findMany({
      where: { id: { in: ids } },
      select: { id: true }
    });
    const existingIds = new Set(existing.map(e => e.id));
    
    // Sadece yeni olanları insert et
    const newEvents = chunk.filter(e => !existingIds.has(eventIdKey(e.id)));
    
    if (newEvents.length > 0) {
      await prisma.event.createMany({
        data: newEvents.map(event => ({
          id: eventIdKey(event.id),
          type: event.type,
          contractAddress: event.contractAddress.toLowerCase(),
          transactionHash: event.transactionHash.toLowerCase(),
          blockNumber: BigInt(event.blockNumber),
          blockTimestamp: BigInt(event.blockTimestamp),
          logIndex: event.logIndex,
          args: event.args as object,
        })),
        skipDuplicates: true, // Prisma 2.16+ özelliği
      });
      totalAdded += newEvents.length;
    }
  }
  
  return totalAdded;
}
```

**Avantajlar:**
- Type-safe (Prisma kullanıyor)
- Batch query (findMany ile duplicate check)
- `createMany` ile optimize insert
- Chunking ile memory-safe
- `skipDuplicates` ile güvenli

**Dezavantajlar:**
- Hala 2 query per chunk (findMany + createMany)
- Raw SQL kadar hızlı değil ama yeterince hızlı

#### Çözüm 2.2: Transaction Rollback Handling

**Sorun:** Batch insert sırasında bir hata olursa tüm batch kaybolabilir

**Çözüm:** Transaction wrapper ile error handling

```typescript
export async function addBatchEventsSafe(events: ParsedEvent[]): Promise<{
  added: number;
  failed: ParsedEvent[];
  errors: Array<{ event: ParsedEvent; error: string }>;
}> {
  const failed: ParsedEvent[] = [];
  const errors: Array<{ event: ParsedEvent; error: string }> = [];
  let added = 0;
  
  // Her event'i ayrı ayrı try-catch ile işle
  // Böylece bir event fail olsa bile diğerleri kaydedilir
  for (const event of events) {
    try {
      if (await addEvent(event)) {
        added++;
      }
    } catch (error) {
      failed.push(event);
      errors.push({
        event,
        error: error instanceof Error ? error.message : 'Unknown error'
      });
      console.error(`[events] Failed to add event ${event.id}:`, error);
    }
  }
  
  return { added, failed, errors };
}
```

**Alternatif:** Transaction içinde batch insert, hata durumunda retry queue'ya ekle

### Önerilen Çözüm

**Kısa Vadeli:**
1. ✅ `addBatchEventsOptimized` implementasyonu (Prisma createMany ile)
2. ✅ `processWebhook` içinde batch insert kullan
3. ✅ Chunk size: 100 event

**Orta Vadeli:**
4. ✅ Failed event'leri retry queue'ya ekle
5. ✅ Performance monitoring (batch size, processing time)

---

## 🗄️ Problem 3: Database İyileştirmeleri

### Problem Tanımı

**Mevcut Durum:**
- Event aggregation/analytics yok
- Archive strategy yok (eski eventler için)
- Database migration strategy eksik
- Materialized views yok (performans için)

**Sorunlar:**
1. **Analytics Eksikliği:** "Kaç Purchased event'i bugün geldi?" gibi soruları cevaplamak için full table scan gerekiyor
2. **Büyüyen Tablo:** Event sayısı arttıkça query'ler yavaşlayacak
3. **Migration Risk:** Schema değişikliklerinde data loss riski

### Çözüm Önerileri

#### Çözüm 3.1: Event Aggregation ve Analytics

**Yaklaşım:** Materialized views veya aggregation tables

**Seçenek 1: PostgreSQL Materialized Views**

```sql
-- Günlük event özeti
CREATE MATERIALIZED VIEW daily_event_summary AS
SELECT 
  DATE(TO_TIMESTAMP("blockTimestamp"::bigint)) as date,
  type,
  COUNT(*) as count,
  COUNT(DISTINCT "contractAddress") as unique_contracts,
  MIN("blockNumber") as first_block,
  MAX("blockNumber") as last_block
FROM "Event"
GROUP BY date, type;

-- Index ekle
CREATE INDEX idx_daily_event_summary_date_type ON daily_event_summary(date, type);

-- Refresh stratejisi (günlük veya periyodik)
REFRESH MATERIALIZED VIEW CONCURRENTLY daily_event_summary;
```

**Seçenek 2: Aggregation Table (Daha Esnek)**

```prisma
// packages/db/prisma/schema.prisma
model EventStats {
  id        String   @id @default(uuid())
  date      DateTime @db.Date
  type      String
  count     Int      @default(0)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  
  @@unique([date, type])
  @@index([date])
  @@index([type])
}
```

**Update Stratejisi:**
- Her event insert sonrası increment counter
- Veya background job ile periyodik aggregation

**API Endpoint:**
```typescript
GET /api/events/stats
Query params:
  - fromDate: ISO date string
  - toDate: ISO date string
  - type: EventType (optional)
  - groupBy: 'day' | 'hour' | 'type'

Response: {
  total: 1234,
  byType: {
    Purchased: 100,
    Refunded: 20,
    ...
  },
  byDay: [
    { date: '2026-02-04', Purchased: 10, Refunded: 2, ... },
    ...
  ],
  recentActivity: [...]
}
```

#### Çözüm 3.2: Archive Strategy

**Sorun:** Event tablosu büyüdükçe query performansı düşer

**Yaklaşım:** Partitioning veya archive table

**Seçenek 1: Table Partitioning (PostgreSQL)**

```sql
-- Event tablosunu tarih bazlı partition'lara böl
CREATE TABLE "Event" (
  -- mevcut schema
) PARTITION BY RANGE ("blockTimestamp");

-- Partition'lar oluştur (aylık)
CREATE TABLE "Event_2026_01" PARTITION OF "Event"
  FOR VALUES FROM (1704067200) TO (1706745600);

CREATE TABLE "Event_2026_02" PARTITION OF "Event"
  FOR VALUES FROM (1706745600) TO (1709251200);
```

**Seçenek 2: Archive Table**

```prisma
model EventArchive {
  // Event ile aynı schema
  // Eski eventler buraya taşınır (6+ ay eski)
}
```

**Migration Script:**
```typescript
// 6 aydan eski eventleri archive'a taşı
async function archiveOldEvents() {
  const sixMonthsAgo = Math.floor(Date.now() / 1000) - (6 * 30 * 24 * 60 * 60);
  
  await prisma.$executeRaw`
    INSERT INTO "EventArchive"
    SELECT * FROM "Event"
    WHERE "blockTimestamp" < ${sixMonthsAgo}
    ON CONFLICT DO NOTHING;
  `;
  
  await prisma.$executeRaw`
    DELETE FROM "Event"
    WHERE "blockTimestamp" < ${sixMonthsAgo};
  `;
}
```

#### Çözüm 3.3: Database Migration Strategy

**Sorun:** Schema değişikliklerinde data loss riski

**Best Practices:**
1. **Migration Dosyaları:** Her migration için ayrı dosya
2. **Backup:** Migration öncesi database backup
3. **Rollback Plan:** Her migration için rollback script
4. **Staging Test:** Production'a geçmeden önce staging'de test

**Prisma Migration Workflow:**
```bash
# 1. Schema değişikliği yap
# packages/db/prisma/schema.prisma

# 2. Migration oluştur
npx prisma migrate dev --name add_event_stats

# 3. Migration'ı kontrol et
# prisma/migrations/YYYYMMDDHHMMSS_add_event_stats/migration.sql

# 4. Staging'de test et
# 5. Production'da uygula
npx prisma migrate deploy
```

### Önerilen Çözüm

**Kısa Vadeli:**
1. ✅ EventStats aggregation table
2. ✅ Stats API endpoint
3. ✅ Background job (günlük aggregation)

**Orta Vadeli:**
4. ✅ Archive table ve migration script
5. ✅ Table partitioning (event sayısı 1M+ olduğunda)

---

## 🔄 Problem 4: Real-time Updates

### Problem Tanımı

**Mevcut Durum:**
- Frontend polling kullanıyor (5 saniye interval)
- Her 5 saniyede bir `/api/events` endpoint'ine request
- Yeni event yoksa bile gereksiz network trafiği
- Server load (her client için periyodik request)

**Kod Referansı:**
```typescript
// apps/dashboard/app/events/page.tsx:76-80
useEffect(() => {
  fetchEvents();
  const interval = setInterval(fetchEvents, 5000); // 5 saniye polling
  return () => clearInterval(interval);
}, [fetchEvents]);
```

**Sorunlar:**
1. **Gereksiz Network Trafiği:** Yeni event yoksa bile request atılıyor
2. **Server Load:** 10 kullanıcı varsa → 10 request/5 saniye = 120 request/dakika
3. **Latency:** Yeni event'in görünmesi için max 5 saniye bekleniyor
4. **Battery Drain:** Mobile cihazlarda polling battery tüketiyor

### Çözüm Önerileri

#### Çözüm 4.1: Server-Sent Events (SSE) - Önerilen

**Neden SSE?**
- WebSocket'ten daha basit (HTTP-based)
- Automatic reconnection
- Browser native support
- One-way communication yeterli (server → client)

**Implementasyon:**

**Backend (Worker):**
```typescript
// apps/worker/src/routes/events.ts
import { EventEmitter } from 'events';

// Global event emitter (singleton)
export const eventEmitter = new EventEmitter();

// SSE endpoint
router.get('/stream', (req: Request, res: Response) => {
  // SSE headers
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // Nginx için
  
  // Client'a bağlandığını bildir
  res.write('data: {"type":"connected"}\n\n');
  
  // Yeni event listener
  const onNewEvent = (event: ParsedEvent) => {
    res.write(`data: ${JSON.stringify({
      type: 'newEvent',
      event: serializeEventArgs(event)
    })}\n\n`);
  };
  
  eventEmitter.on('newEvent', onNewEvent);
  
  // Client disconnect olduğunda cleanup
  req.on('close', () => {
    eventEmitter.removeListener('newEvent', onNewEvent);
    res.end();
  });
  
  // Keep-alive ping (30 saniyede bir)
  const keepAlive = setInterval(() => {
    res.write(': ping\n\n');
  }, 30000);
  
  req.on('close', () => {
    clearInterval(keepAlive);
  });
});
```

**Webhook Handler'da Event Emit:**
```typescript
// apps/worker/src/lib/webhook.ts
import { eventEmitter } from '../routes/events.js';

// processWebhook içinde, event kaydedildikten sonra:
for (const event of events) {
  const inserted = await addEvent(event);
  if (inserted) {
    storedCount++;
    // SSE client'lara bildir
    eventEmitter.emit('newEvent', event);
  }
}
```

**Frontend:**
```typescript
// apps/dashboard/lib/events.ts veya hook
import { useEffect, useState } from 'react';

export function useEventStream() {
  const [events, setEvents] = useState<ParsedEvent[]>([]);
  const [connected, setConnected] = useState(false);
  
  useEffect(() => {
    const apiBase = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';
    const eventSource = new EventSource(`${apiBase}/api/events/stream`);
    
    eventSource.onopen = () => {
      setConnected(true);
      console.log('[events] SSE connected');
    };
    
    eventSource.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data);
        
        if (data.type === 'connected') {
          // İlk bağlantı, mevcut eventleri yükle
          fetchEvents().then(setEvents);
        } else if (data.type === 'newEvent') {
          // Yeni event geldi, listeye ekle
          setEvents(prev => [data.event, ...prev]);
        }
      } catch (err) {
        console.error('[events] SSE parse error:', err);
      }
    };
    
    eventSource.onerror = (err) => {
      console.error('[events] SSE error:', err);
      setConnected(false);
      // Auto-reconnect (EventSource otomatik yapar)
    };
    
    return () => {
      eventSource.close();
    };
  }, []);
  
  return { events, connected };
}
```

**Avantajlar:**
- ✅ Real-time updates (latency < 100ms)
- ✅ Server load azalır (polling yok)
- ✅ Network trafiği azalır
- ✅ Battery-friendly (mobile)
- ✅ Basit implementasyon

**Dezavantajlar:**
- ⚠️ HTTP connection açık kalıyor (server resource)
- ⚠️ Load balancer/proxy konfigürasyonu gerekebilir
- ⚠️ Browser connection limit (6 concurrent SSE per domain)

#### Çözüm 4.2: WebSocket (Alternatif)

**Ne Zaman Kullanılmalı?**
- İki yönlü communication gerekiyorsa
- Daha kompleks real-time features (chat, notifications)

**Implementasyon:**
- Socket.io veya native WebSocket
- Daha kompleks ama daha esnek

**SSE vs WebSocket:**
- SSE: HTTP-based, basit, one-way yeterli ✅ (bizim durumumuz)
- WebSocket: TCP-based, kompleks, two-way gerekiyorsa ✅

#### Çözüm 4.3: Hybrid Approach (Polling + SSE)

**Yaklaşım:** SSE bağlantısı yoksa polling'e fallback

```typescript
// Frontend'de
function useEvents() {
  const [events, setEvents] = useState<ParsedEvent[]>([]);
  const [useSSE, setUseSSE] = useState(true);
  
  // SSE denemesi
  useEffect(() => {
    if (!useSSE) return;
    
    const eventSource = new EventSource('/api/events/stream');
    eventSource.onerror = () => {
      // SSE başarısız, polling'e geç
      setUseSSE(false);
      eventSource.close();
    };
    // ... SSE logic
  }, [useSSE]);
  
  // Polling fallback
  useEffect(() => {
    if (useSSE) return;
    
    const interval = setInterval(fetchEvents, 5000);
    return () => clearInterval(interval);
  }, [useSSE]);
}
```

### Önerilen Çözüm

**Kısa Vadeli:**
1. ✅ SSE endpoint implementasyonu
2. ✅ EventEmitter ile event broadcasting
3. ✅ Frontend'de EventSource kullanımı
4. ✅ Polling'i kaldır

**Orta Vadeli:**
5. ✅ Connection management (max connections, timeout)
6. ✅ Reconnection strategy
7. ✅ Error handling ve fallback

---

## ✅ Problem 5: Event Validation ve Monitoring

### Problem Tanımı

**Mevcut Durum:**
- Event validation yok (parsed event'ler direkt DB'ye yazılıyor)
- Monitoring ve alerting eksik
- Anormal event pattern'leri tespit edilemiyor

**Riskler:**
1. **Invalid Data:** Parsing hatası olsa bile DB'ye yazılabilir
2. **Anormal Patterns:** Büyük withdraw, refund spike tespit edilemiyor
3. **Operational Issues:** System health görünmüyor

### Çözüm Önerileri

#### Çözüm 5.1: Event Validation Middleware

**Validation Rules:**
1. Event type kontrolü (beklenen type'lar listesinde mi?)
2. Args validation (required fields var mı?)
3. Block number sanity check (çok eski/gelecek block?)
4. Timestamp validation (block timestamp mantıklı mı?)
5. Address validation (contract address doğru mu?)

**Implementasyon:**
```typescript
// apps/worker/src/lib/event-validation.ts
interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export function validateEvent(event: ParsedEvent): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  
  // 1. Event type validation
  const validTypes: EventType[] = [
    'Purchased', 'Minted', 'Refunded', 'BoughtRefunded',
    'ProceedsPaid', 'Withdraw', 'Deposit', 'OwnerMinted',
    'ContractURIUpdated', 'SaleEnabledUpdated', ...
  ];
  if (!validTypes.includes(event.type)) {
    errors.push(`Invalid event type: ${event.type}`);
  }
  
  // 2. Block number sanity check
  const currentBlock = await getCurrentBlockNumber(); // RPC call
  const blockDiff = currentBlock - event.blockNumber;
  if (blockDiff < 0) {
    errors.push(`Future block number: ${event.blockNumber} > ${currentBlock}`);
  }
  if (blockDiff > 1000) {
    warnings.push(`Very old block: ${blockDiff} blocks behind`);
  }
  
  // 3. Timestamp validation
  const now = Math.floor(Date.now() / 1000);
  const timeDiff = now - event.blockTimestamp;
  if (timeDiff < -300) { // 5 dakika gelecek
    errors.push(`Future timestamp: ${event.blockTimestamp}`);
  }
  if (timeDiff > 365 * 24 * 60 * 60) { // 1 yıldan eski
    warnings.push(`Very old timestamp: ${timeDiff} seconds ago`);
  }
  
  // 4. Required args validation (type-specific)
  if (event.type === 'Purchased') {
    if (!event.args.buyer || !event.args.amount) {
      errors.push('Purchased event missing required args: buyer, amount');
    }
  }
  // ... diğer type'lar için
  
  return {
    valid: errors.length === 0,
    errors,
    warnings
  };
}

// processWebhook içinde kullan
const validation = validateEvent(event);
if (!validation.valid) {
  console.error(`[webhook] Invalid event ${event.id}:`, validation.errors);
  // DLQ'ya ekle veya skip et
  continue;
}
if (validation.warnings.length > 0) {
  console.warn(`[webhook] Event ${event.id} warnings:`, validation.warnings);
}
```

#### Çözüm 5.2: Monitoring ve Alerting

**Metrikler:**
1. **Event Rate:** Saniyede kaç event geliyor?
2. **Event Type Distribution:** Hangi type'lar daha sık?
3. **Anormal Patterns:** Büyük withdraw, refund spike
4. **System Health:** Webhook success rate, processing time

**Implementasyon:**

**Metrics Collection:**
```typescript
// apps/worker/src/lib/metrics.ts
interface EventMetrics {
  timestamp: Date;
  type: EventType;
  processingTimeMs: number;
  blockNumber: number;
  args?: Record<string, unknown>;
}

export async function recordEventMetric(metric: EventMetrics) {
  // In-memory buffer (sonra DB'ye batch write)
  metricsBuffer.push(metric);
  
  // Alert checks
  await checkAlerts(metric);
}

async function checkAlerts(metric: EventMetrics) {
  // Büyük withdraw alert
  if (metric.type === 'Withdraw' && metric.args?.amount) {
    const amount = BigInt(metric.args.amount as string);
    const threshold = BigInt('1000000000000000000'); // 1 ETH
    if (amount > threshold) {
      await sendAlert({
        type: 'large_withdraw',
        severity: 'high',
        message: `Large withdraw detected: ${amount.toString()}`,
        event: metric
      });
    }
  }
  
  // Refund spike alert
  if (metric.type === 'Refunded') {
    const recentRefunds = await getRecentEventCount('Refunded', 60); // Son 1 saat
    if (recentRefunds > 50) {
      await sendAlert({
        type: 'refund_spike',
        severity: 'medium',
        message: `Refund spike detected: ${recentRefunds} refunds in last hour`
      });
    }
  }
}
```

**Alerting System:**
```typescript
// apps/worker/src/lib/alerting.ts
interface Alert {
  type: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  message: string;
  timestamp: Date;
  metadata?: Record<string, unknown>;
}

export async function sendAlert(alert: Alert) {
  // 1. Database'e kaydet
  await prisma.alert.create({ data: alert });
  
  // 2. Email/Slack notification (critical/high için)
  if (['critical', 'high'].includes(alert.severity)) {
    await sendSlackNotification(alert);
    // await sendEmail(alert);
  }
  
  // 3. Log
  console.warn(`[alert] ${alert.severity.toUpperCase()}: ${alert.message}`);
}
```

**Dashboard Endpoint:**
```typescript
GET /api/metrics
Response: {
  eventRate: {
    lastMinute: 10,
    lastHour: 500,
    lastDay: 10000
  },
  byType: {
    Purchased: 100,
    Refunded: 20,
    ...
  },
  alerts: [
    { type: 'large_withdraw', count: 2, lastOccurred: '...' },
    ...
  ],
  systemHealth: {
    webhookSuccessRate: 0.98,
    avgProcessingTime: 150,
    ...
  }
}
```

### Önerilen Çözüm

**Kısa Vadeli:**
1. ✅ Basic event validation (type, block number, timestamp)
2. ✅ Metrics collection (in-memory buffer)
3. ✅ Basic alerting (large withdraw, refund spike)

**Orta Vadeli:**
4. ✅ Metrics dashboard
5. ✅ Slack/Email notifications
6. ✅ Advanced pattern detection

---

## 🔍 Problem 6: Event Filtering ve Search

### Problem Tanımı

**Mevcut Durum:**
- Basit type ve address filtering var
- Block range filtering yok
- Token ID filtering yok
- User address filtering yok
- Full-text search yok
- Transaction hash search yok

**Kod Referansı:**
```typescript
// apps/worker/src/routes/events.ts:18-50
const type = (req.query.type as EventType) ?? undefined;
const address = (req.query.address as string) ?? undefined;
// Sadece bu iki filter var
```

### Çözüm Önerileri

#### Çözüm 6.1: Gelişmiş Filtering

**Yeni Filter Parametreleri:**
```typescript
GET /api/events
Query params:
  - type: EventType (mevcut)
  - address: string (mevcut)
  - fromBlock: number (yeni)
  - toBlock: number (yeni)
  - tokenId: number | string (yeni)
  - user: string (address) (yeni)
  - txHash: string (yeni)
  - fromDate: ISO date string (yeni)
  - toDate: ISO date string (yeni)
  - limit: number (mevcut)
  - page: number (mevcut)
```

**Implementasyon:**
```typescript
// packages/db/src/events.ts
export interface GetEventsFilters {
  type?: EventType;
  address?: string;
  fromBlock?: number;
  toBlock?: number;
  tokenId?: number | string;
  user?: string;
  txHash?: string;
  fromDate?: Date;
  toDate?: Date;
  limit?: number;
  page?: number;
}

export async function getEvents(filters: GetEventsFilters = {}): Promise<GetEventsResult> {
  const {
    type,
    address,
    fromBlock,
    toBlock,
    tokenId,
    user,
    txHash,
    fromDate,
    toDate,
    limit = 50,
    page = 1
  } = filters;
  
  const take = Math.min(Math.max(1, limit), 1000);
  const skip = (Math.max(1, page) - 1) * take;
  
  const where: any = {};
  
  if (type) where.type = type;
  if (address) where.contractAddress = address.toLowerCase();
  if (txHash) where.transactionHash = txHash.toLowerCase();
  
  // Block range
  if (fromBlock || toBlock) {
    where.blockNumber = {};
    if (fromBlock) where.blockNumber.gte = BigInt(fromBlock);
    if (toBlock) where.blockNumber.lte = BigInt(toBlock);
  }
  
  // Date range (timestamp'ten)
  if (fromDate || toDate) {
    where.blockTimestamp = {};
    if (fromDate) {
      where.blockTimestamp.gte = BigInt(Math.floor(fromDate.getTime() / 1000));
    }
    if (toDate) {
      where.blockTimestamp.lte = BigInt(Math.floor(toDate.getTime() / 1000));
    }
  }
  
  // Token ID ve user filtering (args içinde arama)
  // Bu için JSONB query kullanılmalı
  if (tokenId || user) {
    where.OR = [];
    if (tokenId) {
      where.OR.push(
        { args: { path: ['tokenId'], equals: tokenId.toString() } },
        { args: { path: ['tokenIds'], array_contains: [tokenId.toString()] } }
      );
    }
    if (user) {
      const userLower = user.toLowerCase();
      where.OR.push(
        { args: { path: ['buyer'], equals: userLower } },
        { args: { path: ['user'], equals: userLower } },
        { args: { path: ['to'], equals: userLower } },
        { args: { path: ['from'], equals: userLower } }
      );
    }
  }
  
  const [events, total] = await Promise.all([
    prisma.event.findMany({
      where,
      orderBy: [{ blockNumber: 'desc' }, { logIndex: 'desc' }],
      skip,
      take,
    }),
    prisma.event.count({ where }),
  ]);
  
  // ... rest of the code
}
```

#### Çözüm 6.2: Full-text Search

**Yaklaşım:** PostgreSQL full-text search veya JSONB içinde arama

**Seçenek 1: Transaction Hash Search (Basit)**
```typescript
// Zaten var, sadece case-insensitive yap
if (txHash) {
  where.transactionHash = {
    contains: txHash.toLowerCase(),
    mode: 'insensitive'
  };
}
```

**Seçenek 2: Args İçinde Arama (JSONB)**
```typescript
// PostgreSQL JSONB operators kullan
if (searchText) {
  where.args = {
    string_contains: searchText // Tüm args içinde text arama
  };
}
```

**Seçenek 3: Full-text Search Index (Gelişmiş)**
```sql
-- Transaction hash ve args için full-text search index
CREATE INDEX idx_event_search ON "Event" 
USING gin(to_tsvector('english', 
  "transactionHash" || ' ' || 
  COALESCE("args"::text, '')
));
```

**API:**
```typescript
GET /api/events?search=0x1234...
// Transaction hash veya args içinde arama
```

### Önerilen Çözüm

**Kısa Vadeli:**
1. ✅ Block range filtering (fromBlock, toBlock)
2. ✅ Date range filtering (fromDate, toDate)
3. ✅ Transaction hash search
4. ✅ Token ID filtering (args içinde)

**Orta Vadeli:**
5. ✅ User address filtering (args içinde)
6. ✅ Full-text search (transaction hash + args)
7. ✅ Search index optimization

---

## 📊 Önceliklendirme ve Uygulama Sırası

### Faz 2.1: Kritik İyileştirmeler (1-2 Hafta)

**Öncelik: YÜKSEK**

1. **Batch Insert Optimization** ⚡
   - Impact: Yüksek (performance)
   - Effort: Orta
   - Risk: Düşük
   - **Önerilen:** Prisma `createMany` ile batch insert

2. **Webhook Retry Queue** 🔄
   - Impact: Yüksek (reliability)
   - Effort: Orta
   - Risk: Orta
   - **Önerilen:** Database-based retry queue

3. **SSE Real-time Updates** 🔄
   - Impact: Yüksek (UX)
   - Effort: Orta
   - Risk: Düşük
   - **Önerilen:** Server-Sent Events

### Faz 2.2: Önemli İyileştirmeler (2-3 Hafta)

**Öncelik: ORTA**

4. **Event Validation** ✅
   - Impact: Orta (data quality)
   - Effort: Düşük
   - Risk: Düşük

5. **Dead Letter Queue** 📬
   - Impact: Orta (operational)
   - Effort: Düşük
   - Risk: Düşük

6. **Gelişmiş Filtering** 🔍
   - Impact: Orta (UX)
   - Effort: Orta
   - Risk: Düşük

### Faz 2.3: İleri Seviye İyileştirmeler (1 Ay+)

**Öncelik: DÜŞÜK**

7. **Event Aggregation ve Analytics** 📊
   - Impact: Orta (insights)
   - Effort: Yüksek
   - Risk: Düşük

8. **Monitoring ve Alerting** 🚨
   - Impact: Orta (operational)
   - Effort: Yüksek
   - Risk: Düşük

9. **Archive Strategy** 🗄️
   - Impact: Düşük (şimdilik gerekli değil)
   - Effort: Orta
   - Risk: Orta

---

## 📝 Sonuç

Bu doküman, Faz 2 iyileştirmeleri için kapsamlı bir problem analizi ve çözüm önerileri sunmaktadır. Her problem için:

1. ✅ **Detaylı problem tanımı**
2. ✅ **Mevcut durum analizi**
3. ✅ **Çoklu çözüm önerileri**
4. ✅ **Implementasyon detayları**
5. ✅ **Avantaj/dezavantaj analizi**
6. ✅ **Önerilen yaklaşım**

**Öncelikli Aksiyonlar:**
1. Batch insert optimization (performance kritik)
2. Webhook retry queue (reliability kritik)
3. SSE real-time updates (UX iyileştirmesi)

Bu iyileştirmeler tamamlandığında, sistem production-ready hale gelecek ve ölçeklenebilir bir event processing pipeline'ına sahip olacaktır.

---

**Son Güncelleme:** 4 Şubat 2026  
**Hazırlayan:** AI Assistant  
**Versiyon:** 1.0
