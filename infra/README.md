# Docker Infrastructure Setup

## Environment Variables

Before building Docker containers, you need to create `infra/.env` file:

```bash
# Copy environment variables for Docker build
cat ../apps/dashboard/.env.local | grep -E "^NEXT_PUBLIC_" > infra/.env

# Add ngrok authtoken
echo "NGROK_AUTHTOKEN=your_ngrok_authtoken_here" >> infra/.env

# Add webhook signing key (optional, can be in .env.local)
echo "ALCHEMY_WEBHOOK_SIGNING_KEY=your_signing_key_here" >> infra/.env
```

**Required environment variables:**
- `NEXT_PUBLIC_THIRDWEB_CLIENT_ID`
- `NEXT_PUBLIC_ALCHEMY_API_KEY`
- `NEXT_PUBLIC_CONTRACT_ADDRESS`
- `NGROK_AUTHTOKEN` - Get from [ngrok dashboard](https://dashboard.ngrok.com/get-started/your-authtoken)

## Quick Start

### One-Command Setup

```bash
cd infra
./CLEAN_AND_REBUILD_FULL.sh
```

This will:
1. Clean all containers and images
2. Rebuild everything from scratch
3. Start all services (dashboard, worker, ngrok)
4. Show ngrok URL for webhook configuration

### Manual Setup

```bash
# Build and start containers
docker compose -f infra/docker-compose.yaml up --build -d

# Start containers (without rebuild)
docker compose -f infra/docker-compose.yaml up -d

# Stop containers
docker compose -f infra/docker-compose.yaml down
```

## Services

### Dashboard (Frontend)
- **URL:** http://localhost:5173
- **Port:** 5173
- **Routes:**
  - `/` → redirects to `/dashboard`
  - `/dashboard` → Main dashboard
  - `/events` → Event feed

### Worker
- **Port:** 3000
- Reserved for future HTTP API

### ngrok (Tunnel)
- **Web Interface:** http://localhost:4040
- **Tunnel:** Automatically tunnels `dashboard:5173` to public HTTPS URL
- **Get Public URL:**
  ```bash
  curl http://localhost:4040/api/tunnels | jq -r '.tunnels[0].public_url'
  ```

## Getting ngrok Public URL

After starting containers, get the ngrok public URL:

```bash
# Method 1: Using curl and jq
curl -s http://localhost:4040/api/tunnels | jq -r '.tunnels[0].public_url'

# Method 2: Using curl only
curl -s http://localhost:4040/api/tunnels | grep -o '"public_url":"[^"]*' | cut -d'"' -f4

# Method 3: Check ngrok web interface
# Open http://localhost:4040 in browser
```

Use this URL for Alchemy webhook configuration:
```
https://your-ngrok-url.ngrok.io/api/webhook
```

## Database Migrations

Schema değişiklikleri için migration best practices: **`packages/db/MIGRATION.md`**

Worker container başlarken otomatik olarak `prisma migrate deploy` çalıştırır. Yeni migration öncesi staging/production için backup alınması önerilir (`npm -w @fragmented-art/db run db:backup`).

## Logs

```bash
# All services
docker compose logs -f

# Specific service
docker compose logs -f dashboard
docker compose logs -f worker
docker compose logs -f ngrok
```

## Health Checks

```bash
# Check all services
docker compose ps

# Check ngrok status
curl http://localhost:4040/api/tunnels

# Check dashboard
curl http://localhost:5173/api/webhook

# Check events API
curl http://localhost:5173/api/events
```

## Troubleshooting

### ngrok Not Starting

1. Check `NGROK_AUTHTOKEN` is set in `infra/.env`
2. Check ngrok logs: `docker compose logs ngrok`
3. Verify authtoken: `curl http://localhost:4040/api/tunnels`

### Dashboard Not Accessible

1. Check dashboard logs: `docker compose logs dashboard`
2. Verify port 5173 is not in use: `lsof -i:5173`
3. Rebuild: `docker compose build --no-cache dashboard`

### Webhook Not Working

1. Get ngrok public URL (see above)
2. Update Alchemy webhook URL: `https://your-ngrok-url.ngrok.io/api/webhook`
3. Test webhook: `curl https://your-ngrok-url.ngrok.io/api/webhook`
