# Alchemy Webhook Kurulumu - Sıfırdan Başlangıç Rehberi

Bu rehber Alchemy dokümantasyonuna göre adım adım webhook kurulumunu anlatır.

## 📋 Gereksinimler

- macOS (sizin sisteminiz)
- Node.js ve npm kurulu
- Alchemy hesabı
- Terminal erişimi

---

## 🚀 ADIM 1: ngrok Kurulumu

### 1.1 ngrok Hesabı Oluşturma

1. [ngrok Dashboard](https://dashboard.ngrok.com/signup) → Ücretsiz hesap oluşturun
2. Email doğrulaması yapın
3. Dashboard'a giriş yapın

### 1.2 ngrok Kurulumu (macOS)

Terminal'de şu komutu çalıştırın:

```bash
brew install ngrok
```

Eğer Homebrew yoksa:
```bash
# Homebrew kurulumu
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"

# Sonra ngrok kurulumu
brew install ngrok
```

### 1.3 ngrok Authtoken Ayarlama

1. [ngrok Dashboard](https://dashboard.ngrok.com/get-started/your-authtoken) → **Your Authtoken** sayfasına gidin
2. Authtoken'ı kopyalayın (örn: `2abc123def456ghi789jkl012mno345pqr678stu901vwx234yz_`)
3. Terminal'de şu komutu çalıştırın:

```bash
ngrok authtoken YOUR_AUTH_TOKEN_HERE
```

**Örnek:**
```bash
ngrok authtoken 2abc123def456ghi789jkl012mno345pqr678stu901vwx234yz_
```

✅ Başarılı olursa: `Authtoken saved to configuration file: /Users/your-username/.ngrok2/ngrok.yml`

---

## 🚀 ADIM 2: Docker Container'ı Rebuild Etme (Gerekli!)

**ÖNEMLİ:** Yeni eklenen API route'ları Docker container'ında görünmesi için rebuild gerekli!

### 2.1 Docker Container'ı Rebuild

```bash
cd "/Users/yavuzselim/Desktop/Dashone/Fragmented Art/infra"
docker-compose build dashboard
docker-compose up -d dashboard
```

Veya tüm servisleri rebuild etmek için:
```bash
cd "/Users/yavuzselim/Desktop/Dashone/Fragmented Art/infra"
docker-compose down
docker-compose build
docker-compose up -d
```

### 2.2 Container Log'larını Kontrol

```bash
docker-compose logs -f dashboard
```

## 🚀 ADIM 3: Next.js Dev Server Başlatma (Local Development için)

### 2.1 Environment Variables Ayarlama

`apps/dashboard/.env.local` dosyasını oluşturun (eğer yoksa):

```bash
cd "/Users/yavuzselim/Desktop/Dashone/Fragmented Art/apps/dashboard"
touch .env.local
```

`.env.local` dosyasına şunları ekleyin:

```bash
# Mevcut değişkenler (zaten varsa eklemeyin)
NEXT_PUBLIC_THIRDWEB_CLIENT_ID=your_thirdweb_client_id
NEXT_PUBLIC_ALCHEMY_API_KEY=your_alchemy_api_key
NEXT_PUBLIC_CONTRACT_ADDRESS=0x4c3cc71fe77dbbf26f653be449f1e51ddd0f3ef0
NEXT_PUBLIC_API_URL=http://localhost:3000

# Auth (JWT) – Dashboard ve Worker aynı secret'ı paylaşır
# Üretmek için: openssl rand -hex 64
JWT_SECRET=replace-with-64-char-random-hex
NEXT_PUBLIC_APP_URL=http://localhost:5173

# Server-side proxy secret'leri (client bundle'a girmez)
SAFE_API_KEY=your_safe_builder_api_key
WORKER_API_URL=http://localhost:3000

# Webhook signing key (şimdilik boş bırakın, sonra dolduracağız)
ALCHEMY_WEBHOOK_SIGNING_KEY=
```

### 2.2 Dev Server Başlatma

Yeni bir terminal penceresi açın ve:

```bash
cd "/Users/yavuzselim/Desktop/Dashone/Fragmented Art/apps/dashboard"
npm run dev
```

✅ Başarılı olursa şunu göreceksiniz:
```
▲ Next.js 15.x.x
- Local:        http://localhost:3000
- Ready in Xs
```

**Not:** Port 3000 kullanılıyorsa Next.js otomatik olarak 3001, 3002 gibi bir port seçer. Hangi port'u kullandığını not edin!

---

## 🚀 ADIM 3: ngrok Tunnel Oluşturma

### 3.1 Tunnel Başlatma

Yeni bir terminal penceresi açın (dev server'ın çalıştığı terminal'i kapatmayın):

```bash
ngrok http 3000
```

**Eğer Next.js farklı bir port'ta çalışıyorsa:**
```bash
ngrok http 3001  # veya hangi port kullanıyorsa
```

### 3.2 ngrok URL'ini Kopyalama

ngrok başladıktan sonra şöyle bir çıktı göreceksiniz:

```
ngrok

Session Status                online
Account                       Your Name (Plan: Free)
Version                       3.x.x
Region                        United States (us)
Latency                       45ms
Web Interface                 http://127.0.0.1:4040
Forwarding                    https://abc123-def456.ngrok.io -> http://localhost:3000

Connections                   ttl     opn     rt1     rt5     p50     p90
                              0       0       0.00    0.00    0.00    0.00
```

**ÖNEMLİ:** `Forwarding` satırındaki HTTPS URL'yi kopyalayın:
```
https://abc123-def456.ngrok.io
```

Bu URL'i not edin, Alchemy webhook'unda kullanacağız!

### 3.3 ngrok Web Interface

ngrok çalışırken şu adrese gidebilirsiniz:
```
http://localhost:4040
```

Bu sayfa webhook request'lerini görmenizi sağlar (test için çok faydalı).

---

## 🚀 ADIM 4: Webhook Endpoint Testi

### 4.1 Health Check

Yeni bir terminal penceresi açın ve:

```bash
curl http://localhost:3000/api/webhook
```

**Beklenen Response:**
```json
{
  "status": "ok",
  "message": "Alchemy webhook endpoint is ready",
  "timestamp": "2025-01-28T..."
}
```

### 4.2 ngrok Üzerinden Test

```bash
curl https://abc123-def456.ngrok.io/api/webhook
```

**Not:** `abc123-def456.ngrok.io` yerine kendi ngrok URL'inizi kullanın.

✅ Aynı response'u görmelisiniz.

---

## 🚀 ADIM 5: Alchemy Dashboard'da Webhook Oluşturma

### 5.1 Alchemy Dashboard'a Giriş

1. [Alchemy Dashboard](https://dashboard.alchemy.com/) → Giriş yapın
2. Sepolia network'ünde bir app seçin (veya yeni oluşturun)

### 5.2 Webhook Oluşturma Sayfasına Gitme

1. Sol menüden **Webhooks** seçin
2. **Create Webhook** butonuna tıklayın

### 5.3 Webhook Ayarları

**Sol Panel:**

1. **Webhook type:** `Custom` seçili olmalı ✅
2. **Name:** `ArtSenseV2 Events` (veya istediğiniz bir isim)
3. **Chain:** `Ethereum` seçin
4. **Network:** `Sepolia` seçin (dropdown'dan)
5. **Webhook URL:** ngrok URL'inizi yapıştırın:
   ```
   https://abc123-def456.ngrok.io/api/webhook
   ```
   **ÖNEMLİ:** `/api/webhook` eklemeyi unutmayın!

6. **Include empty messages:** İsteğe bağlı (şimdilik kapalı bırakabilirsiniz)

### 5.4 GraphQL Query Yazma

**Ortadaki GraphQL Query Editor** bölümüne şu query'yi yapıştırın:

```graphql
{
  block {
    hash
    number
    timestamp
    logs(filter: { addresses: ["0x4c3cc71fe77dbbf26f653be449f1e51ddd0f3ef0"] }) {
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

**Bu query ne yapıyor?**
- Her yeni block'u izler
- Sadece ArtSenseV3 contract'ından (`0x4c3cc71fe77dbbf26f653be449f1e51ddd0f3ef0`) gelen event log'larını filtreler
- Event decode için gerekli tüm verileri (`topics`, `data`) alır

### 5.5 Webhook URL Testi

1. **Test URL** butonuna tıklayın
2. Başarılı olursa yeşil bir onay mesajı göreceksiniz ✅
3. Hata alırsanız:
   - ngrok'un çalıştığından emin olun
   - URL'in doğru olduğunu kontrol edin (`/api/webhook` dahil)
   - Next.js dev server'ın çalıştığını kontrol edin

### 5.6 Webhook'u Oluşturma

1. **Create Webhook** butonuna tıklayın
2. Webhook başarıyla oluşturuldu! 🎉

---

## 🚀 ADIM 6: Signing Key Alma

### 6.1 Webhook Listesine Dönme

Webhook oluşturulduktan sonra **Webhooks listesi** sayfasına yönlendirileceksiniz.

### 6.2 Signing Key Bulma

1. Oluşturduğunuz webhook'u listede bulun
2. Webhook'un sağ tarafında **AUTH TOKEN** butonunu bulun
   - Veya webhook adına tıklayarak detay sayfasına gidin
   - Detay sayfasının sağ üst köşesinde **AUTH TOKEN** butonu olmalı

3. **AUTH TOKEN** butonuna tıklayın
4. Açılan popup/modal'da **x-alchemy-signature** değerini görün
5. Bu değeri kopyalayın (uzun bir hex string olacak)

### 6.3 Signing Key'i Environment Variable'a Ekleme

`.env.local` dosyasını açın ve `ALCHEMY_WEBHOOK_SIGNING_KEY` değerini güncelleyin:

```bash
ALCHEMY_WEBHOOK_SIGNING_KEY=paste_your_signing_key_here
```

**Örnek:**
```bash
ALCHEMY_WEBHOOK_SIGNING_KEY=0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef
```

### 6.4 Dev Server'ı Yeniden Başlatma

Environment variable değiştiği için dev server'ı yeniden başlatın:

1. Dev server'ın çalıştığı terminal'de `Ctrl+C` ile durdurun
2. Tekrar başlatın:
   ```bash
   npm run dev
   ```

---

## 🚀 ADIM 7: Webhook Test Etme

### 7.1 Alchemy Dashboard'dan Test

1. Alchemy Dashboard → Webhooks → Oluşturduğunuz webhook'a gidin
2. **Test Webhook** butonuna tıklayın
3. Başarılı olursa yeşil bir mesaj göreceksiniz ✅

### 7.2 ngrok Web Interface'den Kontrol

1. Browser'da `http://localhost:4040` adresine gidin
2. Sol menüden **Inspect** → **HTTP** seçin
3. Alchemy'den gelen webhook request'lerini görebilirsiniz

### 7.3 Event'leri Kontrol Etme

Terminal'de:

```bash
curl http://localhost:3000/api/events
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

Henüz event yoksa boş array göreceksiniz (normal).

### 7.4 Gerçek Event Testi

1. ArtSenseV2 contract'ında bir işlem yapın (testnet'te):
   - Purchase işlemi
   - Mint işlemi
   - Refund işlemi
   - vb.

2. Birkaç saniye bekleyin (Alchemy webhook'u göndermesi için)

3. Event'leri tekrar kontrol edin:
   ```bash
   curl http://localhost:3000/api/events
   ```

4. Event'lerin geldiğini görmelisiniz! 🎉

---

## 🔍 Troubleshooting

### ngrok Kurulumu Sorunları

**Sorun:** `brew: command not found`
**Çözüm:** Homebrew'i kurun:
```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

**Sorun:** `ngrok: command not found`
**Çözüm:** ngrok'u kurun:
```bash
brew install ngrok
```

**Sorun:** `Authtoken is required`
**Çözüm:** ngrok dashboard'dan authtoken alın ve ayarlayın:
```bash
ngrok authtoken YOUR_TOKEN
```

### Webhook Test Sorunları

**Sorun:** Test URL başarısız
**Çözüm:**
1. ngrok'un çalıştığından emin olun (`ngrok http 3000`)
2. Next.js dev server'ın çalıştığından emin olun
3. URL'in doğru olduğunu kontrol edin (`/api/webhook` dahil)
4. Firewall'u kontrol edin

**Sorun:** Signature verification hatası
**Çözüm:**
1. `.env.local` dosyasında `ALCHEMY_WEBHOOK_SIGNING_KEY` doğru mu kontrol edin
2. Dev server'ı yeniden başlatın
3. Signing key'i Alchemy dashboard'dan tekrar kopyalayın

**Sorun:** Event'ler gelmiyor
**Çözüm:**
1. GraphQL query'nin doğru olduğundan emin olun
2. Contract address'in doğru olduğunu kontrol edin
3. Contract'ta gerçekten event emit edildi mi kontrol edin (Etherscan)
4. ngrok web interface'den (`http://localhost:4040`) request'lerin geldiğini kontrol edin

---

## ✅ Başarı Kontrol Listesi

- [ ] ngrok kurulu ve authtoken ayarlı
- [ ] Next.js dev server çalışıyor
- [ ] ngrok tunnel aktif
- [ ] Webhook endpoint test edildi (`/api/webhook`)
- [ ] Alchemy dashboard'da webhook oluşturuldu
- [ ] Signing key alındı ve `.env.local`'e eklendi
- [ ] Dev server yeniden başlatıldı
- [ ] Webhook test edildi (Alchemy dashboard'dan)
- [ ] Event'ler geliyor (`/api/events` endpoint'i)

---

## 🎯 Sonraki Adımlar

Webhook başarıyla kurulduktan sonra:
1. Event feed UI sayfasını oluşturun (`/events`)
2. Real-time event monitoring ekleyin
3. Event filtering ve search özellikleri ekleyin
4. Production'a deploy edin

---

## 📚 Kaynaklar

- [Alchemy Webhooks Quickstart](https://www.alchemy.com/docs/reference/notify-api-quickstart)
- [ngrok Getting Started](https://dashboard.ngrok.com/get-started/setup)
- [Alchemy Custom Webhooks](https://docs.alchemy.com/reference/custom-webhook)
