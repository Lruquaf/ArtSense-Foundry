# Environment Variables Setup Guide

Bu dokümanda hangi klasörde hangi env dosyalarının olması gerektiği ve içerikleri açıklanmaktadır.

---

## 📁 1. `infra/.env` (Docker Compose için)

**Konum:** `/Users/yavuzselim/Desktop/Dashone/Fragmented Art/infra/.env`

**Açıklama:** Docker Compose'un kullandığı ortam değişkenleri. Bu dosya `docker-compose.dev.yaml` içindeki `${VARIABLE_NAME}` ifadelerini doldurur.

**İçerik:**

```bash
# PostgreSQL
POSTGRES_PASSWORD=dev_password

# Ngrok (Alchemy webhook için public URL oluşturmak için)
NGROK_AUTHTOKEN=senin_ngrok_auth_token_buraya

# Dashboard için (Next.js build-time env vars)
NEXT_PUBLIC_THIRDWEB_CLIENT_ID=senin_thirdweb_client_id
NEXT_PUBLIC_ALCHEMY_API_KEY=senin_alchemy_api_key
# Faz 5: Kontrat listesi Factory'den; belirtilmezse LatestDeployment.json kullanılır
NEXT_PUBLIC_ART_SENSE_FACTORY_ADDRESS=0x...

# RPC URL override (opsiyonel – belirtilmezse Alchemy kullanılır)
# NEXT_PUBLIC_RPC_URL=https://eth-sepolia.g.alchemy.com/v2/your-key

# Worker için (docker-compose.dev.yaml'da kullanılır)
# Factory webhook için: Alchemy Dashboard → Webhooks → /api/webhook/factory URL'ine sahip webhook → AUTH TOKEN (Signing Key) kopyala – başka webhook'un key'i çalışmaz
ALCHEMY_FACTORY_WEBHOOK_SIGNING_KEY=senin_factory_webhook_signing_key

# Worker API URL (dashboard frontend'in worker'a erişmesi için)
# Tarayıcı host'tan worker'a erişeceği için localhost:3000
NEXT_PUBLIC_API_URL=http://localhost:3000

# Dashboard server-side route handler'larının worker container'a erişimi için
WORKER_API_URL=http://worker:3000

# Dashboard (proxy) ve Worker (audit-log route) arasında paylaşılan secret
AUDIT_LOG_API_KEY=replace-with-a-long-random-secret

# Safe Transaction Service API key (yalnızca server-side)
SAFE_API_KEY=your_safe_builder_api_key

# Safe chain (opsiyonel): NEXT_PUBLIC_SAFE_CHAIN_ID=1 (mainnet) veya 11155111 (Sepolia, varsayılan)
# Safe threshold (opsiyonel): NEXT_PUBLIC_SAFE_THRESHOLD=2
```

**Not:** Bu dosya `docker-compose.dev.yaml` ile aynı dizinde olmalı. Docker Compose otomatik olarak bu dosyayı okur.

---

## 📁 2. `apps/worker/.env.local` (Worker uygulaması için)

**Konum:** `/Users/yavuzselim/Desktop/Dashone/Fragmented Art/apps/worker/.env.local`

**Açıklama:** Worker uygulamasının çalışması için gerekli değişkenler. `dotenv/config` ile yüklenir.

**İçerik:**

```bash
# Thirdweb Client ID (thirdweb SDK için)
THIRDWEB_CLIENT_ID=senin_thirdweb_client_id

# Alchemy API Key (RPC ve webhook için)
ALCHEMY_API_KEY=senin_alchemy_api_key

# RPC override (opsiyonel): WORKER_RPC_URL veya WORKER_NETWORK=mainnet

# Alchemy Webhook Signing Key (webhook signature verification için)
ALCHEMY_ARTSENSE_WEBHOOK_SIGNING_KEY=senin_artsense_webhook_signing_key

# Polling interval (ms) - opsiyonel, varsayılan 15000
POLL_INTERVAL_MS=15000

# Port - opsiyonel, varsayılan 3000
PORT=3000

# Alert bildirimleri (opsiyonel)
SLACK_ALERT_WEBHOOK_URL=https://hooks.slack.com/services/...
RESEND_API_KEY=re_...                    # Email için (Resend API)
ALERT_EMAIL_RECIPIENTS=admin@example.com # Virgülle ayrılmış
ALERT_EMAIL_FROM=alerts@yourdomain.com   # Resend'de doğrulanmış domain


# Factory (Faz 4 - opsiyonel; belirtilmezse LatestDeployment.json'dan okunur)
# ART_SENSE_FACTORY_ADDRESS=0x...  # KnownContract sync, worker tick log

# Alchemy Notify API (Custom GraphQL webhook variable güncelleme - yeni kontrat eklendiğinde)
ALCHEMY_NOTIFY_TOKEN=senin_alchemy_notify_token
# Custom webhook variable adı (Alchemy Dashboard'da tanımlı; varsayılan: artsenseAddresses)
# ALCHEMY_CUSTOM_WEBHOOK_VARIABLE_NAME=artsenseAddresses

# Alchemy rate limit (429) için – Factory “Zincirden yükle” ve startup backfill
# ALCHEMY_GETLOGS_BLOCK_RANGE=5          # getLogs başına blok sayısı (varsayılan 5; Alchemy Free için düşük tutun)
# BACKFILL_CHUNK_DELAY_MS=80             # Genel backfill chunk arası bekleme (ms)
# BACKFILL_FACTORY_CHUNK_DELAY_MS=500    # Sadece factory backfill için (varsayılan 500; 429 alırsanız 800–1000 deneyin)
```

**Not:** 
- `DATABASE_URL` Docker Compose tarafından otomatik olarak set edilir (container içinde).
- `CONTRACT_ADDRESS` kullanımdan kalktı (Faz 5); event kaynağı artık Alchemy webhooks (Factory + Custom GraphQL).
- `ALCHEMY_NOTIFY_TOKEN`: Alchemy Dashboard → Notify → API token; yeni ArtSense kontratı deploy edildiğinde Custom webhook variable'ına adres eklemek için kullanılır.

---

## 📁 3. `apps/dashboard/.env.local` (Dashboard uygulaması için)

**Konum:** `/Users/yavuzselim/Desktop/Dashone/Fragmented Art/apps/dashboard/.env.local`

**Açıklama:** Next.js dashboard uygulaması için ortam değişkenleri. `NEXT_PUBLIC_*` prefix'li olanlar tarayıcıya expose edilir.

**İçerik:**

```bash
# Thirdweb Client ID (frontend'de thirdweb SDK için)
NEXT_PUBLIC_THIRDWEB_CLIENT_ID=senin_thirdweb_client_id

# Alchemy API Key (frontend'de RPC için)
NEXT_PUBLIC_ALCHEMY_API_KEY=senin_alchemy_api_key

# Factory (Faz 5 - kontrat listesi; belirtilmezse LatestDeployment.json)
NEXT_PUBLIC_ART_SENSE_FACTORY_ADDRESS=0x...

# Worker API URL (frontend'in worker API'ye erişmesi için)
# Tarayıcı host'tan worker'a erişeceği için localhost:3000
NEXT_PUBLIC_API_URL=http://localhost:3000
```

**Not:**
- `NEXT_PUBLIC_*` prefix'li değişkenler tarayıcıya expose edilir, bu yüzden hassas bilgileri buraya koyma.
- `NEXT_PUBLIC_API_URL` Docker Compose tarafından da set edilebilir (docker-compose.dev.yaml'da override edilebilir).

---

## 🔄 Değişkenlerin Kullanım Yerleri

### Docker Compose (`infra/docker-compose.dev.yaml`)
- `${POSTGRES_PASSWORD}` → Postgres container
- `${NGROK_AUTHTOKEN}` → Ngrok container
- `${NEXT_PUBLIC_THIRDWEB_CLIENT_ID}` → Dashboard container
- `${NEXT_PUBLIC_ALCHEMY_API_KEY}` → Dashboard container
- `${NEXT_PUBLIC_ART_SENSE_FACTORY_ADDRESS}` → Dashboard container (Faz 5)
- `${ALCHEMY_FACTORY_WEBHOOK_SIGNING_KEY}` → Worker container
- `${ALCHEMY_ARTSENSE_WEBHOOK_SIGNING_KEY}` → Worker container
- `${WORKER_API_URL}` → Dashboard container (server-side proxy -> worker)
- `${AUDIT_LOG_API_KEY}` → Dashboard + Worker container
- `${SAFE_API_KEY}` → Dashboard container (Safe proxy)
- `${DATABASE_URL}` → Worker container (otomatik oluşturulur: `postgresql://artsense:${POSTGRES_PASSWORD}@postgres:5432/artsense_dev`)

### Worker (`apps/worker/.env.local`)
- `THIRDWEB_CLIENT_ID` → `src/index.ts` (thirdweb client oluşturma)
- `ALCHEMY_API_KEY` → `src/index.ts` (contract bağlantısı), `src/lib/config.ts` (RPC URL)
- `ALCHEMY_FACTORY_WEBHOOK_SIGNING_KEY` → Factory webhook signature verification
- `ALCHEMY_ARTSENSE_WEBHOOK_SIGNING_KEY` → ArtSense webhook signature verification
- `PORT` → `src/server.ts` (Express server portu)
- `POLL_INTERVAL_MS` → `src/index.ts` (contract state polling interval)
- `SLACK_ALERT_WEBHOOK_URL` → `src/lib/alert.ts` (Slack bildirimi, opsiyonel)
- `RESEND_API_KEY`, `ALERT_EMAIL_RECIPIENTS`, `ALERT_EMAIL_FROM` → `src/lib/alert.ts` (Email bildirimi, opsiyonel)
- `ALCHEMY_NOTIFY_TOKEN` → `src/lib/alchemy-notify-api.ts` (Custom webhook variable güncelleme; opsiyonel)
- `ALCHEMY_CUSTOM_WEBHOOK_VARIABLE_NAME` → `src/lib/alchemy-notify-api.ts` (variable adı; varsayılan: artsenseAddresses)

### Dashboard (`apps/dashboard/.env.local`)
- `NEXT_PUBLIC_THIRDWEB_CLIENT_ID` → Frontend'de thirdweb SDK
- `NEXT_PUBLIC_ALCHEMY_API_KEY` → Frontend'de RPC bağlantısı
- `NEXT_PUBLIC_ART_SENSE_FACTORY_ADDRESS` → Frontend'de Factory (kontrat listesi)
- `NEXT_PUBLIC_API_URL` → `app/events/page.tsx` (worker API'ye fetch için)

---

## 📝 Örnek Dosya Yapısı

```
Fragmented Art/
├── infra/
│   ├── .env                    ← Docker Compose env vars
│   ├── docker-compose.dev.yaml
│   └── DEV_START.sh
├── apps/
│   ├── worker/
│   │   └── .env.local          ← Worker app env vars
│   └── dashboard/
│       └── .env.local          ← Dashboard app env vars
└── ...
```

---

## ⚠️ Önemli Notlar

1. **`.env` ve `.env.local` dosyaları git'e commit edilmemeli** (`.gitignore`'da olmalı).
2. **`infra/.env`** dosyası Docker Compose tarafından otomatik okunur (docker-compose komutunu çalıştırdığın dizinde olmalı).
3. **`apps/*/.env.local`** dosyaları Docker Compose'un `env_file` direktifi ile container'a mount edilir.
4. **`NEXT_PUBLIC_*`** prefix'li değişkenler tarayıcıya expose edilir, hassas bilgileri buraya koyma.
5. **Worker'ın `DATABASE_URL`** Docker Compose tarafından otomatik set edilir, `apps/worker/.env.local`'a ekleme gerekmez.

---

## 🚀 Hızlı Başlangıç

1. `infra/.env` dosyasını oluştur ve yukarıdaki değişkenleri doldur.
2. `apps/worker/.env.local` dosyasını oluştur ve worker için gerekli değişkenleri doldur.
3. `apps/dashboard/.env.local` dosyasını oluştur ve dashboard için gerekli değişkenleri doldur.
4. `./infra/DEV_START.sh` çalıştır.
