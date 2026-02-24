# Development Environment Setup

## Hızlı Başlangıç

```bash
cd infra
docker-compose -f docker-compose.dev.yaml up --build
```

## Dev Ortamı Özellikleri

- **Hot Reload**: Source code volume mount ile direkt değişiklikler container'a yansır
- **Basit Yapı**: Production Dockerfile'lar karmaşık, dev Dockerfile'lar çok basit
- **Tüm Dependencies**: Dev dependencies dahil (tsx, prisma CLI, vs.)
- **Otomatik Build**: Entrypoint script'leri packages'ları otomatik build eder

## Servisler

- **postgres**: PostgreSQL 16 (port 5432)
- **worker**: Worker API (port 3000) - Hot reload ile
- **dashboard**: Next.js Dashboard (port 5173) - Hot reload ile
- **ngrok**: Ngrok tunnel (port 4040) - Worker için public URL

## Environment Variables

`.env` dosyası `infra/` klasöründe olmalı. Örnek:

```bash
POSTGRES_PASSWORD=dev_password
NGROK_AUTHTOKEN=your_token_here
NEXT_PUBLIC_THIRDWEB_CLIENT_ID=your_id
NEXT_PUBLIC_ALCHEMY_API_KEY=your_key
ALCHEMY_FACTORY_WEBHOOK_SIGNING_KEY=your_factory_signing_key
ALCHEMY_ARTSENSE_WEBHOOK_SIGNING_KEY=your_artsense_signing_key
```

## Komutlar

```bash
# Tüm servisleri başlat
docker-compose -f docker-compose.dev.yaml up

# Arka planda başlat
docker-compose -f docker-compose.dev.yaml up -d

# Logları izle
docker-compose -f docker-compose.dev.yaml logs -f

# Sadece worker logları
docker-compose -f docker-compose.dev.yaml logs -f worker

# Servisleri durdur
docker-compose -f docker-compose.dev.yaml down

# Servisleri durdur ve volume'ları temizle (veritabanı silinir!)
docker-compose -f docker-compose.dev.yaml down -v

# Sadece worker'ı rebuild et
docker-compose -f docker-compose.dev.yaml build worker
docker-compose -f docker-compose.dev.yaml up -d worker
```

## Production vs Dev

### Production (`docker-compose.yaml`)
- Multi-stage build
- Optimize edilmiş image boyutu
- Sadece production dependencies
- Build-time environment variables

### Dev (`docker-compose.dev.yaml`)
- Tek stage build
- Source code volume mount
- Tüm dependencies (dev dahil)
- Runtime environment variables
- Hot reload

## Sorun Giderme

### Prisma Client Hatası
```bash
# Container içinde Prisma generate çalıştır
docker-compose -f docker-compose.dev.yaml exec worker npm -w @fragmented-art/worker run db:generate
```

### LatestDeployment.json Bulunamadı
- Dosya `foundry/LatestDeployment.json` konumunda olmalı
- Volume mount ile otomatik olarak container'a yansır

### Port Çakışması
- Port'lar `.env` dosyasında veya `docker-compose.dev.yaml`'da değiştirilebilir
