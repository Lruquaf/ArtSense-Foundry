# Alchemy Webhook Setup Guide

Bu doküman Alchemy webhook entegrasyonu için gerekli adımları açıklar.

## Environment Variables

`.env.local` dosyasına şu değişkeni ekleyin:

```bash
# Alchemy Webhook Signing Key
# Alchemy Dashboard > Webhooks > AUTH TOKEN'dan alın
ALCHEMY_WEBHOOK_SIGNING_KEY=your_signing_key_here
```

## Alchemy Dashboard Setup - ADIM ADIM REHBER

### Adım 1: Custom Webhook Oluşturma

1. [Alchemy Dashboard](https://dashboard.alchemy.com/) → Sol menüden **Webhooks** bölümüne gidin
2. **Create Webhook** butonuna tıklayın
3. **Webhook type** olarak **Custom** seçin (zaten seçili olmalı)
4. **Chain** dropdown'ından **Ethereum** seçin
5. **Network** dropdown'ından **Sepolia** seçin
6. **Name** alanına bir isim verin (örn: "ArtSenseV2 Events")

### Adım 2: GraphQL Query Yazma

**GraphQL Query Editor** bölümüne (ortadaki editör) şu query'yi yapıştırın:

```graphql
{
  block {
    hash
    number
    timestamp
    transactions(filter: { to: "0xb3DBaCb826739e4b41CDAd5d6Db8c1B435c8a170" }) {
      hash
      logs(filter: { addresses: ["0xb3DBaCb826739e4b41CDAd5d6Db8c1B435c8a170"] }) {
        address
        topics
        data
        index
        blockNumber
      }
    }
  }
}
```

**Bu query ne yapıyor?**
- `block`: Her yeni block'u izler
- `transactions(filter: { to: "..." })`: Sadece ArtSenseV2 contract'ına giden transaction'ları filtreler
- `logs(filter: { addresses: ["..."] })`: Sadece ArtSenseV2 contract'ından gelen event log'larını alır
- `topics`, `data`: Event'leri decode etmek için gerekli veriler

**Alternatif Query (Daha basit, tüm transaction'ları alır):**

```graphql
{
  block {
    hash
    number
    timestamp
    logs(filter: { addresses: ["0xb3DBaCb826739e4b41CDAd5d6Db8c1B435c8a170"] }) {
      address
      topics
      data
      index
      blockNumber
      transaction {
        hash
      }
    }
  }
}
```

### Adım 3: Webhook URL Ayarlama

**Webhook URL** alanına endpoint'inizi girin:

**Local Development için:**
1. Terminal'de ngrok başlatın:
   ```bash
   ngrok http 3000
   ```
2. ngrok'un verdiği HTTPS URL'yi kopyalayın (örn: `https://abc123.ngrok.io`)
3. Webhook URL'e şunu yazın: `https://abc123.ngrok.io/api/webhook`

**Production için:**
- `https://your-domain.com/api/webhook` formatında URL girin

### Adım 4: Webhook'u Oluşturma

1. **Test URL** butonuna tıklayarak URL'inizin çalıştığını test edin
2. **Create Webhook** butonuna tıklayın
3. Webhook başarıyla oluşturuldu! ✅

### Adım 5: Signing Key Alma (ÖNEMLİ!)

**Signing Key webhook oluşturulduktan SONRA gösterilir:**

1. Alchemy Dashboard → **Webhooks** sayfasına geri dönün
2. Oluşturduğunuz webhook'u listede bulun
3. Webhook'un sağ tarafında **üç nokta (⋯)** veya **AUTH TOKEN** butonunu bulun
4. **AUTH TOKEN** butonuna tıklayın
5. Açılan popup'ta **x-alchemy-signature** değerini kopyalayın
6. Bu değeri `.env.local` dosyasına ekleyin:

```bash
# apps/dashboard/.env.local
ALCHEMY_WEBHOOK_SIGNING_KEY=paste_your_signing_key_here
```

**Not:** Signing key'i güvenli tutun! Bu key webhook'ların gerçekten Alchemy'den geldiğini doğrulamak için kullanılır.

### Adım 6: Webhook'u Aktif Etme

1. Webhook listesinde webhook'unuzun yanında **toggle switch** olabilir
2. Webhook'un **aktif** olduğundan emin olun
3. Artık event'ler gelmeye başlayacak!

## Local Development

### ngrok ile Tunnel Oluşturma

```bash
# ngrok kurulumu (macOS)
brew install ngrok

# Tunnel başlat
ngrok http 3000

# Çıkan URL'i kopyala (örn: https://abc123.ngrok.io)
# Bu URL'i Alchemy webhook URL olarak kullan
```

### Test Etme

1. Webhook endpoint'i test edin:
```bash
curl http://localhost:3000/api/webhook
```

2. Alchemy Dashboard'dan webhook'u test edin:
   - Webhook detay sayfasında **Test** butonuna tıklayın

3. Event'leri kontrol edin:
```bash
curl http://localhost:3000/api/events
```

## API Endpoints

### POST `/api/webhook`
Alchemy'den gelen webhook'ları alır ve işler.

**Headers:**
- `x-alchemy-signature`: HMAC-SHA256 signature

**Response:**
```json
{
  "success": true,
  "eventsProcessed": 2,
  "timestamp": "2025-01-28T10:00:00.000Z"
}
```

### GET `/api/events`
Stored event'leri döner.

**Query Parameters:**
- `type`: Event type filter (örn: `Purchased`, `Minted`)
- `address`: Contract address filter
- `limit`: Result limit (default: 50, max: 1000)

**Example:**
```bash
curl "http://localhost:3000/api/events?type=Purchased&limit=10"
```

**Response:**
```json
{
  "events": [
    {
      "id": "0x123...-0",
      "type": "Purchased",
      "contractAddress": "0xb3DBaCb826739e4b41CDAd5d6Db8c1B435c8a170",
      "transactionHash": "0x123...",
      "blockNumber": 12345678,
      "blockTimestamp": 1706438400,
      "logIndex": 0,
      "args": {
        "buyer": "0x...",
        "amount": "1",
        "totalPaid": "1000000"
      }
    }
  ],
  "total": 50,
  "returned": 10,
  "timestamp": "2025-01-28T10:00:00.000Z"
}
```

## Event Types

Desteklenen event tipleri:
- `Purchased`
- `Minted`
- `Refunded`
- `BoughtRefunded`
- `ProceedsPaid`
- `Withdraw`
- `Deposit`
- `OwnerMinted`
- `ContractURIUpdated`
- `SaleEnabledUpdated`
- `MaxPerWalletUpdated`
- `PaymentTokenUpdated`
- `SaleQuantitiesUpdated`
- `SalePricesUpdated`
- `RefundParamsUpdated`
- `DueDateUpdated`
- `AuctionProceedsPerTokenUpdated`

## Troubleshooting

### Webhook çalışmıyor

1. **Signature verification hatası:**
   - `ALCHEMY_WEBHOOK_SIGNING_KEY` doğru mu kontrol edin
   - Alchemy Dashboard'dan yeni signing key alın

2. **Event'ler parse edilmiyor:**
   - GraphQL query'nin doğru olduğundan emin olun
   - Contract address doğru mu kontrol edin
   - Development modunda raw payload log'larını kontrol edin

3. **Webhook endpoint'e ulaşılamıyor:**
   - ngrok tunnel aktif mi kontrol edin
   - Firewall/security group ayarlarını kontrol edin
   - HTTPS kullanıldığından emin olun (Alchemy HTTPS gerektirir)

### Event'ler görünmüyor

1. Contract'ta gerçekten event emit edildi mi kontrol edin
2. `/api/events` endpoint'ini test edin
3. Event store'un memory'de olduğunu unutmayın (restart sonrası kaybolur)

## Production Deployment

Production'da:
1. HTTPS endpoint kullanın (Alchemy HTTPS gerektirir)
2. `ALCHEMY_WEBHOOK_SIGNING_KEY` environment variable'ını güvenli şekilde saklayın
3. Webhook endpoint'inizi rate limiting ile koruyun
4. Event store için persistent storage (PostgreSQL, MongoDB) eklemeyi düşünün
