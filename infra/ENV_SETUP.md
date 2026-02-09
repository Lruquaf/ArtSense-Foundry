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
NEXT_PUBLIC_CONTRACT_ADDRESS=0x... (opsiyonel, varsayılan Sepolia address kullanılır)

# Worker için (docker-compose.dev.yaml'da kullanılır)
CONTRACT_ADDRESS=0x... (opsiyonel, varsayılan Sepolia address kullanılır)
ALCHEMY_WEBHOOK_SIGNING_KEY=senin_alchemy_webhook_signing_key

# Worker API URL (dashboard frontend'in worker'a erişmesi için)
# Tarayıcı host'tan worker'a erişeceği için localhost:3000
NEXT_PUBLIC_API_URL=http://localhost:3000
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

# Contract Address (opsiyonel - belirtilmezse varsayılan Sepolia address kullanılır)
CONTRACT_ADDRESS=0x...

# Alchemy Webhook Signing Key (webhook signature verification için)
ALCHEMY_WEBHOOK_SIGNING_KEY=senin_alchemy_webhook_signing_key

# Polling interval (ms) - opsiyonel, varsayılan 15000
POLL_INTERVAL_MS=15000

# Port - opsiyonel, varsayılan 3000
PORT=3000

# Alert bildirimleri (opsiyonel)
SLACK_ALERT_WEBHOOK_URL=https://hooks.slack.com/services/...
RESEND_API_KEY=re_...                    # Email için (Resend API)
ALERT_EMAIL_RECIPIENTS=admin@example.com # Virgülle ayrılmış
ALERT_EMAIL_FROM=alerts@yourdomain.com   # Resend'de doğrulanmış domain
```

**Not:** 
- `DATABASE_URL` Docker Compose tarafından otomatik olarak set edilir (container içinde).
- `CONTRACT_ADDRESS` belirtilmezse `packages/contracts` içindeki varsayılan Sepolia address kullanılır.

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

# Contract Address (opsiyonel - belirtilmezse varsayılan Sepolia address kullanılır)
NEXT_PUBLIC_CONTRACT_ADDRESS=0x...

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
- `${NEXT_PUBLIC_CONTRACT_ADDRESS}` → Dashboard container
- `${CONTRACT_ADDRESS}` → Worker container
- `${ALCHEMY_WEBHOOK_SIGNING_KEY}` → Worker container
- `${DATABASE_URL}` → Worker container (otomatik oluşturulur: `postgresql://artsense:${POSTGRES_PASSWORD}@postgres:5432/artsense_dev`)

### Worker (`apps/worker/.env.local`)
- `THIRDWEB_CLIENT_ID` → `src/index.ts` (thirdweb client oluşturma)
- `ALCHEMY_API_KEY` → `src/index.ts` (contract bağlantısı), `src/lib/config.ts` (RPC URL)
- `CONTRACT_ADDRESS` → `src/index.ts` (opsiyonel)
- `ALCHEMY_WEBHOOK_SIGNING_KEY` → `src/routes/webhook.ts` (signature verification)
- `PORT` → `src/server.ts` (Express server portu)
- `POLL_INTERVAL_MS` → `src/index.ts` (contract state polling interval)
- `SLACK_ALERT_WEBHOOK_URL` → `src/lib/alert.ts` (Slack bildirimi, opsiyonel)
- `RESEND_API_KEY`, `ALERT_EMAIL_RECIPIENTS`, `ALERT_EMAIL_FROM` → `src/lib/alert.ts` (Email bildirimi, opsiyonel)

### Dashboard (`apps/dashboard/.env.local`)
- `NEXT_PUBLIC_THIRDWEB_CLIENT_ID` → Frontend'de thirdweb SDK
- `NEXT_PUBLIC_ALCHEMY_API_KEY` → Frontend'de RPC bağlantısı
- `NEXT_PUBLIC_CONTRACT_ADDRESS` → Frontend'de contract address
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
