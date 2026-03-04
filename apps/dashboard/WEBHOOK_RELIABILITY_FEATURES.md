# Webhook Reliability Features - Frontend Entegrasyonu

Bu dokümanda webhook güvenilirlik özelliklerinin frontend entegrasyonu açıklanmaktadır.

## Özellikler

### 1. Sistem Durumu Banner'ı (System Status Banner)

**Konum:** Navigation component'inde (tüm sayfalarda görünür)

**Özellikler:**
- Webhook veya backfill'de hata varsa otomatik olarak gösterilir
- Hata mesajı ve zamanı gösterilir
- Her 30 saniyede bir otomatik güncellenir
- Status "ok" olduğunda otomatik gizlenir

**Görünüm:**
- Amber/sarı renkli uyarı banner'ı
- Hata tipi (Webhook/Backfill) ve mesajı
- Hata zamanı (Türkçe format)

### 2. Backfill Durumu (Navigation)

**Konum:** Navigation component'inde (SystemStatusBanner ile birlikte)

**Özellikler:**
- Birleşik backfill motoru durumu (son çalışma, özet) gösterilir
- Backfill otomatik tetiklenir (startup, cron, webhook recovery); manuel buton yok

### 3. Health API Entegrasyonu

**Endpoint:** `GET /api/health`

**Response Format:**
```json
{
  "status": "ok" | "degraded" | "error",
  "webhook": {
    "lastErrorAt": "2026-02-04T17:44:21Z" | null,
    "lastError": "Error message..." | null
  },
  "backfill": {
    "lastErrorAt": "2026-02-04T17:44:21Z" | null,
    "lastError": "Error message..." | null
  },
  "timestamp": "2026-02-04T17:44:21Z"
}
```

## Teknik Detaylar

### API Client (`lib/api.ts`)

- `fetchSystemStatus()`: Health endpoint'inden sistem durumunu çeker

### Hook (`lib/hooks/useSystemStatus.ts`)

- React Query ile sistem durumunu yönetir
- 30 saniyede bir otomatik yenilenir
- Window focus ve reconnect'te otomatik yenilenir
- 3 kez retry yapar

### Component'ler

**Navigation.tsx:**
- `SystemStatusBanner` component'i eklendi
- Status "degraded" veya "error" olduğunda gösterilir
- Hata mesajlarını kısaltılmış formatta gösterir

**Events Page:**
- Event listesi ve filtreler; backfill otomatik (worker tarafında)

## Environment Variables

**Gerekli:**
- `NEXT_PUBLIC_API_URL`: Worker API base URL (varsayılan: `http://localhost:3000`)

**Örnek:**
```bash
# apps/dashboard/.env.local
NEXT_PUBLIC_API_URL=http://localhost:3000
```

## Kullanım Senaryoları

### Senaryo 1: Webhook Hatası

1. Webhook başarısız olduğunda (3 retry sonrası)
2. Navigation'da otomatik olarak amber banner görünür
3. Banner'da webhook hatası ve zamanı gösterilir
4. Gap backfill otomatik tetiklenir
5. Sorun çözüldüğünde banner otomatik kaybolur

### Senaryo 2: Backfill Hatası

1. Birleşik backfill motoru başarısız olduğunda
2. Navigation'da amber banner görünür
3. Banner'da backfill hatası ve zamanı gösterilir
4. Günlük cron job bir sonraki gün tekrar dener

## Monitoring

### Frontend Monitoring

- Navigation banner'ı ile görsel uyarı
- Health endpoint periyodik kontrolü (30 saniye)
- Otomatik yenileme (window focus, reconnect)

### Backend Monitoring

- Worker logları (`console.error`)
- SystemStatus DB tablosu
- Health endpoint (`GET /api/health`)

## Troubleshooting

### Banner Görünmüyor

1. `NEXT_PUBLIC_API_URL` environment variable'ını kontrol edin
2. Worker API'nin çalıştığını kontrol edin (`http://localhost:3000/api/health`)
3. Browser console'da hata olup olmadığını kontrol edin

### Backfill Çalışmıyor

1. Worker API'nin çalıştığını kontrol edin
2. Worker loglarını kontrol edin (`runBackfill`, `BackfillState`)
3. `POST /api/events/backfill` endpoint'ini manuel tetikleyebilirsiniz

### Health Endpoint Hata Veriyor

1. Worker container'ının çalıştığını kontrol edin
2. Database bağlantısını kontrol edin
3. Migration'ların çalıştırıldığını kontrol edin

## İlgili Dosyalar

- `lib/api.ts` - API client fonksiyonları
- `lib/hooks/useSystemStatus.ts` - SystemStatus hook
- `components/Navigation.tsx` - Navigation ve SystemStatusBanner
- `app/events/page.tsx` - Events sayfası
