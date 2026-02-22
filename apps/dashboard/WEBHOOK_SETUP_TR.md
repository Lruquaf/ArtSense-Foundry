# Alchemy Webhook Kurulum Rehberi (Türkçe)

Bu rehber Alchemy dashboard'da Custom GraphQL webhook oluşturmanız için adım adım talimatlar içerir.

## 📋 Ön Hazırlık

1. Alchemy hesabınız ve Sepolia network'ünde bir app'iniz olmalı
2. Contract address: `0x4c3cc71fe77dbbf26f653be449f1e51ddd0f3ef0`
3. Local development için ngrok kurulu olmalı (veya başka bir tunnel servisi)

## 🚀 Adım Adım Kurulum

### 1️⃣ Webhook Oluşturma Sayfasına Gitme

1. [Alchemy Dashboard](https://dashboard.alchemy.com/) → Giriş yapın
2. Sol menüden **Webhooks** seçin
3. **Create Webhook** butonuna tıklayın

### 2️⃣ Webhook Tipi ve Network Seçimi

Gördüğünüz ekranda:

- ✅ **Webhook type**: "Custom" seçili olmalı (zaten seçili)
- ✅ **Chain**: "Ethereum" seçin
- ✅ **Network**: "Sepolia" seçin (dropdown'dan)
- ✅ **Name**: "ArtSenseV2 Events" gibi bir isim verin

### 3️⃣ GraphQL Query Yazma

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

**Query'i test etmek için:**
- Sağ taraftaki **Docs** bölümünden GraphQL schema'yı inceleyebilirsiniz
- Query syntax hatası varsa editor size gösterecektir

### 4️⃣ Webhook URL Ayarlama

**Sol taraftaki "Webhook URL" alanına** endpoint'inizi girin:

#### Local Development (ngrok ile):

1. Terminal'de ngrok başlatın:
   ```bash
   ngrok http 3000
   ```
   (Eğer Next.js farklı bir port'ta çalışıyorsa, o port'u kullanın)

2. ngrok'un verdiği HTTPS URL'yi kopyalayın:
   ```
   Forwarding: https://abc123-def456.ngrok.io -> http://localhost:3000
   ```

3. Webhook URL alanına şunu yazın:
   ```
   https://abc123-def456.ngrok.io/api/webhook
   ```

4. **Test URL** butonuna tıklayarak URL'in çalıştığını doğrulayın

#### Production:

```
https://your-domain.com/api/webhook
```

### 5️⃣ Webhook'u Oluşturma

1. Tüm alanları doldurduktan sonra
2. **Create Webhook** butonuna tıklayın
3. Webhook başarıyla oluşturuldu! 🎉

### 6️⃣ Signing Key Alma (EN ÖNEMLİ ADIM!)

**⚠️ ÖNEMLİ:** Signing key webhook oluşturulduktan SONRA gösterilir!

1. Webhook oluşturulduktan sonra **Webhooks listesi** sayfasına yönlendirileceksiniz

2. Oluşturduğunuz webhook'u listede bulun

3. Webhook'un sağ tarafında şunlardan birini göreceksiniz:
   - **AUTH TOKEN** butonu (mavi/yeşil buton)
   - Veya **üç nokta (⋯)** menüsü → **AUTH TOKEN**

4. **AUTH TOKEN** butonuna tıklayın

5. Açılan popup/modal'da:
   - **x-alchemy-signature** başlığı altında bir string göreceksiniz
   - Bu string'i kopyalayın (örnek: `0x1234567890abcdef...`)

6. Bu signing key'i `.env.local` dosyasına ekleyin:

```bash
# apps/dashboard/.env.local
ALCHEMY_WEBHOOK_SIGNING_KEY=0x1234567890abcdef...
```

**Güvenlik Notu:**
- Bu key'i asla public repository'lere commit etmeyin!
- `.env.local` dosyası `.gitignore`'da olmalı
- Production'da environment variable olarak saklayın

### 7️⃣ Webhook'u Aktif Etme

1. Webhook listesinde webhook'unuzun yanında bir **toggle switch** görebilirsiniz
2. Webhook'un **aktif (ON)** olduğundan emin olun
3. Eğer kapalıysa, toggle'ı açın

## ✅ Test Etme

### 1. Webhook Endpoint Testi

```bash
# Health check
curl http://localhost:3000/api/webhook

# Response:
# {"status":"ok","message":"Alchemy webhook endpoint is ready",...}
```

### 2. Event'leri Kontrol Etme

```bash
# Event'leri görüntüle
curl http://localhost:3000/api/events

# Response:
# {"events":[],"total":0,"returned":0,...}
```

### 3. Gerçek Event Testi

1. ArtSenseV2 contract'ında bir işlem yapın (örn: purchase, mint)
2. Birkaç saniye bekleyin
3. `/api/events` endpoint'ini tekrar çağırın
4. Event'lerin geldiğini görmelisiniz!

## 🔍 Troubleshooting

### Signing Key Bulamıyorum

**Sorun:** Webhook listesinde AUTH TOKEN butonu görünmüyor

**Çözüm:**
1. Webhook'un başarıyla oluşturulduğundan emin olun
2. Sayfayı yenileyin (F5)
3. Webhook detay sayfasına girin (webhook adına tıklayın)
4. Detay sayfasında AUTH TOKEN butonu olmalı
5. Hala göremiyorsanız, Alchemy support ile iletişime geçin

### Webhook Event'leri Gelmiyor

**Kontrol Listesi:**
1. ✅ Webhook aktif mi? (toggle switch ON)
2. ✅ Webhook URL doğru mu? (Test URL butonu ile test edin)
3. ✅ Signing key doğru mu? (`.env.local` dosyasını kontrol edin)
4. ✅ Contract'ta gerçekten event emit edildi mi? (Etherscan'de kontrol edin)
5. ✅ GraphQL query doğru mu? (Contract address doğru mu?)

**Debug:**
- Development modunda webhook endpoint log'larını kontrol edin
- Browser console'da veya terminal'de error mesajları var mı bakın
- `/api/webhook` endpoint'ine manuel POST request göndererek test edin

### GraphQL Query Hatası

**Sorun:** Query editor'de syntax hatası gösteriyor

**Çözüm:**
1. Query'nin doğru formatlandığından emin olun
2. Contract address'in doğru olduğunu kontrol edin
3. Sağ taraftaki **Docs** bölümünden schema'yı kontrol edin
4. Örnek query'yi tekrar kopyalayıp yapıştırın

## 📚 Ek Kaynaklar

- [Alchemy Custom Webhooks Docs](https://docs.alchemy.com/reference/custom-webhook)
- [Alchemy GraphQL Examples](https://docs.alchemy.com/reference/custom-webhooks-example)
- [GraphQL Schema Docs](https://docs.alchemy.com/reference/custom-webhook-filters)

## 🎯 Sonraki Adımlar

Webhook başarıyla kurulduktan sonra:
1. Event feed UI sayfasını oluşturun (`/events`)
2. Real-time event monitoring ekleyin
3. Event filtering ve search özellikleri ekleyin
4. Production'a deploy edin
