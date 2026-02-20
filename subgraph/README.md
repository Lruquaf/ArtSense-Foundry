# ArtSense Subgraph

The Graph subgraph for indexing ArtSense Factory and ArtSense contract events.

## Setup

1. Install dependencies:
```bash
npm install
```

2. Generate code from schema:
```bash
npm run codegen
```

3. Build the subgraph:
```bash
npm run build
```

## Deployment

### To The Graph Studio (Hosted Service)

1. **Create a subgraph on [The Graph Studio](https://thegraph.com/studio/)**
   - Go to https://thegraph.com/studio/
   - Click "Create a Subgraph"
   - Enter a name (e.g., `artsense-subgraph`)
   - Select "Sepolia" network
   - Copy your subgraph slug (format: `username/subgraph-name`)

2. **Authenticate with The Graph Studio**
   ```bash
   # Deploy key'inizi gireceksiniz (Studio'da subgraph sayfasında göreceksiniz)
   npm run auth
   # Veya direkt:
   graph auth --studio
   ```
   
   Deploy key'inizi Studio'da subgraph sayfanızda bulabilirsiniz. Bu key sadece bir kez girmeniz yeterli, bilgisayarınızda saklanır.

3. **Deploy:**
   ```bash
   # Önce build edin
   npm run build
   
   # Sonra deploy edin (subgraph slug'ını soracak)
   npm run deploy
   # Veya direkt slug ile:
   graph deploy --studio username/subgraph-name
   ```

**Not:** 
- `graph auth` komutu ile authenticate olduktan sonra deploy key'inizi tekrar girmenize gerek yok
- Deploy key'inizi asla git'e commit etmeyin!
- `.env` dosyası artık gerekli değil, `graph auth` kullanıyoruz

### Local Development

1. Start a local Graph node (requires Docker):
```bash
docker-compose up -d
```

2. Create the subgraph:
```bash
npm run create-local
```

3. Deploy:
```bash
npm run deploy-local
```

## Configuration

- **Factory Address**: `0x3c3b6b53fc5adac96009bd02383ebb5c2480e144` (Sepolia)
- **Network**: Sepolia testnet
- **Start Block**: Update `subgraph.yaml` with the actual Factory deployment block number

## Schema

The subgraph indexes:
- Factory events: `ArtSenseCreated`
- ArtSense contract events: All events from ArtSenseV3 contracts

## Query Examples

See `SUBGRAPH_MIGRATION_PLAN.md` for GraphQL query examples.
