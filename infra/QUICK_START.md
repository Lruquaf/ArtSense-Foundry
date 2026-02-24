# 🚀 Hızlı Başlangıç: Docker + ngrok + Webhook

## 1️⃣ ngrok Kurulumu (5 dakika)

```bash
# ngrok kurulumu
brew install ngrok

# ngrok hesabı oluştur: https://dashboard.ngrok.com/signup
# Authtoken al: https://dashboard.ngrok.com/get-started/your-authtoken

# Authtoken ayarla
ngrok authtoken YOUR_AUTH_TOKEN_HERE
```

## 2️⃣ Docker Temizle ve Yeniden Kur (2 dakika)

```bash
cd "/Users/yavuzselim/Desktop/Dashone/Fragmented Art/infra"

# Otomatik script ile
./CLEAN_AND_REBUILD.sh

# VEYA manuel
docker-compose down
docker-compose build --no-cache
docker-compose up -d
```

## 3️⃣ ngrok Tunnel Başlat (1 dakika)

**Yeni terminal:**
```bash
ngrok http 5173
```

**ngrok URL'ini kopyala:** `https://abc123.ngrok.io`

## 4️⃣ Alchemy Webhook Oluştur (3 dakika)

1. [Alchemy Dashboard](https://dashboard.alchemy.com/webhooks) → Create Webhook
2. **Custom** seçin, **Sepolia** network
3. **Webhook URL:** ArtSense eventleri için `https://abc123.ngrok.io/api/webhook/artsense`, Factory (ArtSenseCreated) için `https://abc123.ngrok.io/api/webhook/factory`
4. **GraphQL Query:**
   ```graphql
   {
     block {
       logs(filter: { addresses: ["0xb3DBaCb826739e4b41CDAd5d6Db8c1B435c8a170"] }) {
         account {
           address
         }
         topics
         data
         index
         block {
           number
         }
         transaction {
           hash
         }
       }
     }
   }
   ```
5. **Create Webhook** → **AUTH TOKEN** → Signing key'i kopyala

## 5️⃣ Signing Key'i Ekle (1 dakika)

```bash
# apps/worker/.env.local (veya infra/.env) dosyasını aç
# ALCHEMY_FACTORY_WEBHOOK_SIGNING_KEY=... ve ALCHEMY_ARTSENSE_WEBHOOK_SIGNING_KEY=... ekle

# Docker container'ı restart et
cd infra
docker-compose restart worker
```

## ✅ Test Et

```bash
# Webhook endpoints (health)
curl http://localhost:3000/api/webhook
curl http://localhost:3000/api/webhook/artsense
curl http://localhost:3000/api/webhook/factory

# Event'ler
curl http://localhost:5173/api/events

# ngrok web interface (request'leri görmek için)
# Browser: http://localhost:4040
```

**Tamamlandı! 🎉**
