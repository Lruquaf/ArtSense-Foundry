# Docker Infrastructure

## 🚀 Hızlı Başlangıç

```bash
cd infra

# Dev ortamını başlat (hot reload, volume mount)
./docker.sh dev

# Production build ve start
./docker.sh prod

# Servisleri durdur
./docker.sh stop

# Logları göster
./docker.sh logs

# Sadece worker logları
./docker.sh logs worker
```

## 📋 Komutlar

| Komut | Açıklama |
|-------|----------|
| `./docker.sh dev` | Dev ortamını başlat (hot reload) |
| `./docker.sh prod` | Production build ve start |
| `./docker.sh stop` | Tüm servisleri durdur |
| `./docker.sh clean` | Temizle (volume'lar korunur) |
| `./docker.sh clean-all` | Tam temizlik (volume'lar silinir - DİKKAT!) |
| `./docker.sh logs` | Tüm logları göster |
| `./docker.sh logs [service]` | Belirli servisin logları |
| `./docker.sh status` | Container durumları |
| `./docker.sh restart` | Servisleri yeniden başlat |
| `./docker.sh restart [service]` | Belirli servisi yeniden başlat |

## 🏗️ Servisler

- **postgres**: PostgreSQL 16 (port 5432)
- **dashboard**: Next.js Dashboard (port 5173)
- **worker**: Worker API (port 3000)
- **ngrok**: Ngrok tunnel (port 4040)

## 📁 Dosya Yapısı

```
infra/
├── docker.sh                 # Tek yönetim script'i
├── docker-compose.yaml       # Production compose
├── docker-compose.dev.yaml   # Dev compose
├── docker-entrypoint-worker.sh    # Worker entrypoint (gerekli)
├── docker-entrypoint-dashboard.sh # Dashboard entrypoint (gerekli)
└── .env                      # Environment variables
```

## 🔧 Environment Variables

`infra/.env` dosyası oluşturun:

```bash
POSTGRES_PASSWORD=dev_password
NGROK_AUTHTOKEN=your_token
NEXT_PUBLIC_THIRDWEB_CLIENT_ID=your_id
NEXT_PUBLIC_ALCHEMY_API_KEY=your_key
ALCHEMY_FACTORY_WEBHOOK_SIGNING_KEY=your_factory_signing_key
ALCHEMY_ARTSENSE_WEBHOOK_SIGNING_KEY=your_artsense_signing_key
AUDIT_LOG_API_KEY=shared_secret_for_dashboard_and_worker
SAFE_API_KEY=safe_builder_api_key
WORKER_API_URL=http://worker:3000
```

## 💡 İpuçları

- **Dev ortamı**: Source code değişiklikleri anında yansır (hot reload)
- **Production**: Optimize edilmiş build, küçük image boyutu
- **Loglar**: `./docker.sh logs` ile tüm logları görebilirsiniz
- **Temizlik**: `clean-all` komutu veritabanını da siler, dikkatli kullanın!

## 🐛 Sorun Giderme

### Port çakışması
```bash
# Çalışan servisleri kontrol et
./docker.sh status

# Durdur ve yeniden başlat
./docker.sh stop
./docker.sh dev
```

### Build hataları
```bash
# Temiz build
./docker.sh clean
./docker.sh prod
```

### Veritabanı sorunları
```bash
# Container içinde Prisma migrate
docker exec -it artsense-infra-worker-dev npm -w @fragmented-art/worker run db:migrate
```
