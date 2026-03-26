# Worker Service

Event processing worker service for ArtSense contracts. Supports both webhook-based and subgraph-based event processing.

## Features

- **Webhook Processing**: Receives events from Alchemy webhooks
- **Subgraph Polling**: Polls The Graph subgraph for new events (when enabled)
- **Gap Backfill**: Automatically fills missing events using RPC calls
- **SSE Streaming**: Real-time event streaming via Server-Sent Events
- **Event Alerts**: Automatic alert generation for important events

## Environment Variables

### Required

- `THIRDWEB_CLIENT_ID`: Thirdweb client ID
- `ALCHEMY_API_KEY`: Alchemy API key for RPC calls

### Auth (JWT – zorunlu)

- `JWT_SECRET`: Dashboard ile paylaşılan JWT imzalama anahtarı (min 64 hex karakter). `openssl rand -hex 64` ile üret.
- `INITIAL_ADMIN_ADDRESS`: İlk bootstrap için admin cüzdan adresi (seed tamamlandıktan sonra kaldırılabilir).
- `INITIAL_ADMIN_LABEL`: İlk admin için görünen isim (opsiyonel).

### Optional

- `PORT`: Server port (default: 3000)
- `CORS_ORIGIN`: CORS allowed origin (default: http://localhost:5173)
- `POLL_INTERVAL_MS`: Contract state polling interval (default: 15000)
- `GAP_BACKFILL_INTERVAL_MS`: Gap backfill interval (default: 24 hours)

### Subgraph Configuration (Optional)

To enable subgraph-based event processing:

- `SUBGRAPH_URL`: The Graph subgraph GraphQL endpoint URL
  - Example: `https://api.studio.thegraph.com/query/12345/artsense-subgraph/version/latest`
- `SUBGRAPH_API_KEY`: Optional API key for authenticated subgraph access
- `SUBGRAPH_POLL_INTERVAL_MS`: Polling interval in milliseconds (default: 5000)
- `SUBGRAPH_BATCH_SIZE`: Maximum number of events to fetch per poll (default: 1000)

### Webhook Configuration (Optional)

- `ALCHEMY_WEBHOOK_SIGNING_KEY`: HMAC signing key for webhook verification

### Alerting (Optional)

- `SLACK_ALERT_WEBHOOK_URL`: Slack webhook URL for alerts

## Usage

### Development

```bash
npm run dev
```

### Production

```bash
npm run build
npm start
```

## API Endpoints

- `GET /` - Service info and available endpoints
- `POST /api/webhook` - Alchemy webhook endpoint
- `GET /api/events` - Query events
- `GET /api/events/stream` - SSE stream of new events
- `GET /api/events/stats` - Event statistics
- `POST /api/events/backfill` - Birleşik backfill motoru (tüm entity'ler: ArtSense + Factory)
- `GET /api/alerts` - Query alerts
- `GET /api/alerts/stream` - SSE stream of new alerts
- `GET /api/health` - Health check

## Subgraph Integration

When `SUBGRAPH_URL` is set, the worker will:

1. Poll the subgraph for new events at the configured interval
2. Automatically detect new ArtSense contracts created via Factory
3. Process events and store them in the database
4. Emit SSE events for real-time updates
5. Trigger alerts for important events

The subgraph poller runs in parallel with the webhook system, allowing for a gradual migration.

## Architecture

- **Event Sources**: Webhooks (Alchemy) + Subgraph (The Graph)
- **Storage**: PostgreSQL via Prisma
- **Real-time**: Server-Sent Events (SSE)
- **Alerting**: In-memory spike detection + Slack integration
