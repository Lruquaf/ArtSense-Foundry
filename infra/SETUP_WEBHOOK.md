# Docker + ngrok + Alchemy Webhook Kurulum Rehberi

Bu rehber Docker container'larını temizleyip yeniden kurarak webhook entegrasyonunu tamamlamanızı sağlar.

## 📋 Ön Hazırlık

### 1. ngrok Kurulumu

ngrok, yerel sunucunuzu internet üzerinden erişilebilir hale getiren bir tunnel servisidir. Alchemy webhook'ları HTTPS gerektirdiği için gereklidir.

#### ngrok Hesabı Oluşturma

1. [ngrok Dashboard](https://dashboard.ngrok.com/signup) → Ücretsiz hesap oluşturun
2. Email doğrulaması yapın

#### ngrok Kurulumu (macOS)

```bash
# Homebrew ile kurulum
brew install ngrok

# Eğer Homebrew yoksa:
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
brew install ngrok
```

#### ngrok Authtoken Ayarlama

1. [ngrok Dashboard](https://dashboard.ngrok.com/get-started/your-authtoken) → **Your Authtoken** sayfasına gidin
2. Authtoken'ı kopyalayın
3. Terminal'de:

```bash
ngrok authtoken YOUR_AUTH_TOKEN_HERE
```

✅ Başarılı olursa: `Authtoken saved to configuration file`

### 2. Environment Variables Hazırlama

`apps/dashboard/.env.local` dosyasını kontrol edin veya oluşturun:

```bash
cd "/Users/yavuzselim/Desktop/Dashone/Fragmented Art/apps/dashboard"
cat .env.local
```

**Gerekli değişkenler:**
```bash
# Mevcut değişkenler
NEXT_PUBLIC_THIRDWEB_CLIENT_ID=your_thirdweb_client_id
NEXT_PUBLIC_ALCHEMY_API_KEY=your_alchemy_api_key
NEXT_PUBLIC_CONTRACT_ADDRESS=0xb3DBaCb826739e4b41CDAd5d6Db8c1B435c8a170

# Webhook signing key (şimdilik boş, sonra dolduracağız)
ALCHEMY_WEBHOOK_SIGNING_KEY=
```

**Not:** `ALCHEMY_WEBHOOK_SIGNING_KEY` şimdilik boş bırakılabilir, Alchemy webhook oluşturduktan sonra dolduracağız.

---

## 🚀 Docker Kurulumu

### Adım 1: Mevcut Container'ları Temizle

```bash
cd "/Users/yavuzselim/Desktop/Dashone/Fragmented Art/infra"
docker-compose down
```

### Adım 2: Yeniden Build ve Başlat

**Otomatik script ile:**
```bash
cd "/Users/yavuzselim/Desktop/Dashone/Fragmented Art/infra"
./CLEAN_AND_REBUILD.sh
```

**Manuel olarak:**
```bash
cd "/Users/yavuzselim/Desktop/Dashone/Fragmented Art/infra"

# Build (cache olmadan)
docker-compose build --no-cache

# Başlat
docker-compose up -d

# Log'ları kontrol et
docker-compose logs -f dashboard
```

### Adım 3: Container'ların Çalıştığını Doğrula

```bash
# Container durumunu kontrol et
docker-compose ps

# Dashboard'u test et
curl http://localhost:5173/api/webhook

# Beklenen response:
# {"status":"ok","message":"Alchemy webhook endpoint is ready",...}
```

---

## 🌐 ngrok Tunnel Kurulumu

### Adım 1: ngrok Tunnel Başlat

**Yeni bir terminal penceresi açın:**

```bash
ngrok http 5173
```

**Çıktı:**
```
ngrok

Session Status                online
Account                       Your Name (Plan: Free)
Version                       3.x.x
Region                        United States (us)
Forwarding                    https://abc123-def456.ngrok.io -> http://localhost:5173
```

**ÖNEMLİ:** `Forwarding` satırındaki HTTPS URL'yi kopyalayın:
```
https://abc123-def456.ngrok.io
```

### Adım 2: ngrok Web Interface

ngrok çalışırken şu adrese gidebilirsiniz:
```
http://localhost:4040
```

Bu sayfa webhook request'lerini görmenizi sağlar (test için çok faydalı).

### Adım 3: ngrok URL'ini Test Et

```bash
curl https://abc123-def456.ngrok.io/api/webhook
```

✅ Aynı response'u görmelisiniz.

---

## 🔗 Alchemy Webhook Oluşturma

### Adım 1: Alchemy Dashboard'a Giriş

1. [Alchemy Dashboard](https://dashboard.alchemy.com/) → Giriş yapın
2. Sepolia network'ünde bir app seçin

### Adım 2: Webhook Oluşturma

1. Sol menüden **Webhooks** seçin
2. **Create Webhook** butonuna tıklayın

### Adım 3: Webhook Ayarları

**Sol Panel:**

1. **Webhook type:** `Custom` seçili olmalı ✅
2. **Name:** `ArtSenseV2 Events`
3. **Chain:** `Ethereum`
4. **Network:** `Sepolia`
5. **Webhook URL:** ngrok URL'inizi yapıştırın:
   ```
   https://abc123-def456.ngrok.io/api/webhook
   ```
   **ÖNEMLİ:** `/api/webhook` eklemeyi unutmayın!

### Adım 4: GraphQL Query

**Ortadaki GraphQL Query Editor** bölümüne şu query'yi yapıştırın:

```graphql
{
  block {
    hash
    number
    timestamp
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

### Adım 5: Webhook URL Testi

1. **Test URL** butonuna tıklayın
2. Başarılı olursa yeşil bir onay mesajı göreceksiniz ✅

### Adım 6: Webhook'u Oluşturma

1. **Create Webhook** butonuna tıklayın
2. Webhook başarıyla oluşturuldu! 🎉

---

## 🔑 Signing Key Alma ve Güncelleme

### Adım 1: Signing Key Bulma

1. Alchemy Dashboard → Webhooks → Oluşturduğunuz webhook'a gidin
2. **AUTH TOKEN** butonuna tıklayın
3. **x-alchemy-signature** değerini kopyalayın

### Adım 2: Environment Variable Güncelleme

`apps/dashboard/.env.local` dosyasını açın ve güncelleyin:

```bash
ALCHEMY_WEBHOOK_SIGNING_KEY=paste_your_signing_key_here
```

### Adım 3: Docker Container'ı Yeniden Başlat

```bash
cd "/Users/yavuzselim/Desktop/Dashone/Fragmented Art/infra"

# Container'ı durdur
docker-compose stop dashboard

# Container'ı yeniden başlat (env file'ı yeniden okuyacak)
docker-compose up -d dashboard

# Log'ları kontrol et
docker-compose logs -f dashboard
```

**Alternatif:** Environment variable'ı docker-compose.yaml'a ekleyip restart edebilirsiniz (zaten ekledik).

---

## ✅ Test Etme

### 1. Webhook Endpoint Testi

```bash
# Local
curl http://localhost:5173/api/webhook

# ngrok üzerinden
curl https://abc123-def456.ngrok.io/api/webhook
```

### 2. Alchemy Dashboard'dan Test

1. Alchemy Dashboard → Webhooks → Oluşturduğunuz webhook'a gidin
2. **Test Webhook** butonuna tıklayın
3. Başarılı olursa yeşil bir mesaj göreceksiniz ✅

### 3. ngrok Web Interface'den Kontrol

1. Browser'da `http://localhost:4040` adresine gidin
2. Sol menüden **Inspect** → **HTTP** seçin
3. Alchemy'den gelen webhook request'lerini görebilirsiniz

### 4. Event'leri Kontrol Etme

```bash

```

**Beklenen Response:**
```json
{
  "events": [],
  "total": 0,
  "returned": 0,
  "timestamp": "2025-01-28T..."
}
```

### 5. Gerçek Event Testi

1. ArtSenseV2 contract'ında bir işlem yapın (testnet'te)
2. Birkaç saniye bekleyin
3. Event'leri tekrar kontrol edin:
   ```bash
   curl http://localhost:5173/api/events
   ```
4. Event'lerin geldiğini görmelisiniz! 🎉

---

## 🔍 Troubleshooting

### Docker Sorunları

**Sorun:** Container başlamıyor
**Çözüm:**
```bash
# Log'ları kontrol et
docker-compose logs dashboard

# Container'ı yeniden build et
docker-compose build --no-cache dashboard
docker-compose up -d dashboard
```

**Sorun:** API route'ları 404 veriyor
**Çözüm:**
- Container'ı yeniden build ettiğinizden emin olun
- `apps/dashboard/app/api/` klasörünün Docker build'e dahil olduğunu kontrol edin

### ngrok Sorunları

**Sorun:** `ngrok: command not found`
**Çözüm:**
```bash
brew install ngrok
```

**Sorun:** `Authtoken is required`
**Çözüm:**
```bash
ngrok authtoken YOUR_TOKEN
```

**Sorun:** Tunnel bağlantı hatası
**Çözüm:**
- Docker container'ının çalıştığından emin olun
- Port 5173'ün doğru olduğunu kontrol edin
- Firewall'u kontrol edin

### Webhook Sorunları

**Sorun:** Test URL başarısız
**Çözüm:**
1. ngrok'un çalıştığından emin olun (`ngrok http 5173`)
2. Docker container'ının çalıştığından emin olun
3. URL'in doğru olduğunu kontrol edin (`/api/webhook` dahil)

**Sorun:** Signature verification hatası
**Çözüm:**
1. `.env.local` dosyasında `ALCHEMY_WEBHOOK_SIGNING_KEY` doğru mu kontrol edin
2. Docker container'ı yeniden başlatın
3. Signing key'i Alchemy dashboard'dan tekrar kopyalayın

---

## 📚 Özet: ngrok Neden Gerekli?

1. **Alchemy HTTPS gerektirir:** Webhook'lar HTTPS üzerinden gönderilir
2. **Localhost HTTP'dir:** `http://localhost:5173` HTTPS değil
3. **ngrok tunnel sağlar:** `https://abc123.ngrok.io` → `http://localhost:5173`
4. **Development için ideal:** Production'da kendi domain'iniz olur

**Alternatifler:**
- Production: Kendi domain + SSL sertifikası
- Development: ngrok (en kolay ve hızlı)

---

## 🎯 Sonraki Adımlar

Webhook başarıyla kurulduktan sonra:
1. Event feed UI sayfasını oluşturun (`/events`)
2. Real-time event monitoring ekleyin
3. Event filtering ve search özellikleri ekleyin
4. Production'a deploy edin (ngrok yerine kendi domain'inizi kullanın)
