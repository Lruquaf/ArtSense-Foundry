# Problem 5: Event Validation ve Monitoring – Analiz ve Piyasa Araştırması Raporu

**Tarih:** 4 Şubat 2026  
**Durum:** Tartışma ve Karar Desteği  
**Kapsam:** FAZ2 İyileştirme Planı Problem 5

---

## 1. Event Validation – Gerekli mi?

### 1.1 Mevcut Durum Özeti

ArtSense projesinde event akışı şöyle işliyor:

1. **Alchemy webhook** → imza doğrulaması (`x-alchemy-signature` + HMAC-SHA256) zaten yapılıyor
2. **viem `decodeEventLog`** → ABI ile decode; event imzası/formatı uyumsuzsa hata fırlatıyor
3. **DB yazma** → Parse edilmiş event’ler `addBatchEvents` ile kaydediliyor

### 1.2 Dokümandaki Önerilen Validation Kuralları

| Kural | Açıklama |
|-------|----------|
| Event type kontrolü | Beklenen type listesinde mi? |
| Args validation | Gerekli alanlar (buyer, amount vb.) var mı? |
| Block number sanity | Çok eski / gelecekte block? |
| Timestamp validation | Block timestamp mantıklı mı? |
| Address validation | Contract address doğru mu? |

### 1.3 Değerlendirme

**Öneri: Ek event validation eklenmesin.**

**Gerekçeler:**

1. **İmza doğrulaması yeterli:**  
   Webhook payload’ı Alchemy’den geldiği imza ile doğrulanıyor. Sahte veya manipüle edilmiş payload kabul edilmiyor. Bu, “provider’a güven” değil, kriptografik doğrulama.

2. **ABI decode zaten şema kontrolü yapıyor:**  
   viem `decodeEventLog` ABI’ye göre decode ediyor. Event imzası veya parametre tipi uyumsuzsa decode hata veriyor. Yani:
   - Bilinmeyen event type → decode başarısız
   - Eksik/yanlış args formatı → decode başarısız  
   Ayrı bir “event type listesi” ve “args presence” kontrolü fazlalık.

3. **Block number / timestamp kontrolleri:**  
   - Alchemy gerçek zincir verisi gönderiyor; “gelecekte block” pratikte mümkün değil.
   - “Çok eski block” → historical backfill’de normal; hata sayılmamalı.
   - RPC çağrısı ile `getCurrentBlockNumber` karşılaştırması ek yük ve karmaşıklık ekler, gerçek fayda sağlamaz.

4. **Contract address:**  
   Zaten parse aşamasında sadece configure edilmiş contract’tan gelen event’ler işleniyor. Ek kontrole ihtiyaç yok.

5. **Type-specific args validation:**  
   ABI decode başarılıysa, event tanımındaki parametreler mevcut demektir. Ekstra “Purchased için buyer/amount var mı?” kontrolü tekrar.

**Ne zaman validation mantıklı olur?**

- **Regülasyon / audit:** Mutlak şema uyumluluğu ve loglanması gerekiyorsa
- **Farklı kaynaklar:** Birden fazla provider (Alchemy + QuickNode vb.) kullanılıyorsa
- **Bilinmeyen contract’lar:** Dinamik ABI veya güvenilir olmayan contract’lardan event alınıyorsa

ArtSense’te tek provider (Alchemy), tek bilinen contract, standart ABI decode kullanıldığı için bu senaryolar geçerli değil.

**Sonuç:** Gereksiz karmaşıklık ve bakım maliyeti eklemeden mevcut mimari yeterli. Event validation middleware şu an önerilmez.

---

## 2. Monitoring ve Alerting – Piyasa Araştırması

### 2.1 Akıllı Kontrat Event Monitoring Nasıl Yapılır?

Genel yaklaşımlar:

| Yaklaşım | Açıklama | Örnekler |
|----------|----------|----------|
| **Provider webhooks** | RPC provider event’leri filtreleyip HTTP webhook ile gönderir | Alchemy, QuickNode, Moralis |
| **Bağımsız izleme platformları** | Event/tx izleme + alert + dashboard | Tenderly, OpenZeppelin Monitor |
| **Güvenlik odaklı** | Anomali / exploit tespiti | Forta Network |
| **Self-hosted** | Kendi RPC/indexer + metrics + alerting | Prometheus + Grafana, custom worker |

### 2.2 Platform Karşılaştırması

#### Tenderly

- **Ürün:** Real-time blockchain monitoring ve alerting
- **Alert tipleri:** Başarılı/başarısız tx, fonksiyon çağrısı, event, event parametresi, ERC20 transfer, allowlist/blocklist caller, balance değişimi, tx value, state değişimi, view function
- **Bildirim kanalları:** Email, Slack, Discord, Telegram, Webhook, Web3 Actions, PagerDuty, Sentry
- **Özellikler:** 12 tetikleyici tipi, Alert API, webhook entegrasyonu, Web3 Actions ile otomasyon
- **Kullanıcılar:** Aave, Compound, Morpho Labs, Chainlink
- **Fiyatlandırma:** Tier’lı (free / paid)

#### OpenZeppelin Monitor (Detaylı)

**Kaynak:** [OpenZeppelin Monitor Docs](https://docs.openzeppelin.com/monitor)

OpenZeppelin Monitor, Defender’ın devamı olan açık kaynak bir blockchain izleme servisidir. Kendi altyapınızda çalıştırılır; SaaS aboneliği gerektirmez.

**Temel Özellikler:**
- **Gerçek zamanlı izleme:** Belirli event ve transaction’ları izler
- **Expression tabanlı filtreleme:** Fonksiyon argümanları, event parametreleri ve tx alanları için expression kullanımı
- **Multi-chain:** EVM ve Stellar destekli
- **Cron tabanlı schedule:** `cron_schedule` ile izleme sıklığı ayarlanabilir
- **Checkpoint resume:** Son işlenen block kaydedilir, restart sonrası devam edilir

**Bildirim Kanalları:**
- Slack, Discord, Email, Telegram
- Webhook (HMAC imza opsiyonel)
- Custom script (Python, JavaScript, Bash)

**Kurulum:**
- **Rust 1.86+** ile build; binary tek başına çalışır
- **Docker:** `docker compose up -d` ile metrics (Prometheus + Grafana) dahil başlatılabilir
- **Config validation:** `./openzeppelin-monitor --check` ile config doğrulanır

**Monitor Konfigürasyonu:**
- **match_conditions:** `functions`, `events`, `transactions` koşulları birleştirilebilir
- **Expression örnekleri (EVM):**
  - `"event.amount > 1000000"` – Event parametresi threshold
  - `"transaction.value > 1500000000000000000"` – Tx value > 1.5 ETH
  - `"transaction.to == '0x...'"` – Alıcı adresi (case-insensitive)
  - `"event.token_name contains 'USDC'"` – String içerme
- **Template variables:** `${events.0.args.value}`, `${transaction.hash}` ile Slack/Email/Discord mesajları özelleştirilir

**Trigger Condition (Filter):**
- Her match için ek script filtreleri çalıştırılabilir (örn. block number aralığı)
- Script: Bash, Python, JavaScript; `timeout_ms` ile sınırlı

**Secret Yönetimi:**
- Plain text, environment variable veya Hashicorp Cloud Vault
- Slack/Discord webhook URL’leri için env var önerilir

**Performance:**
- `max_past_blocks`: `(cron_interval_ms / block_time_ms) + confirmation_blocks + 1` formülüyle hesaplanmalı
- Ethereum 1 dk cron örneği: ~18 block
- Düşük ayar → kaçan block riski

**ArtSense Uyumu:**
- Withdraw event’i için `amount > X` expression ile büyük çekim uyarısı
- Refunded spike için custom script ile son N dakikadaki Refunded sayısı hesaplanabilir
- Sepolia için network config: `chain_id`, RPC URL, `block_time_ms` ayarlanır

#### QuickNode QuickAlerts

- **Ürün:** Real-time blockchain webhook’ları
- **Özellikler:** 130+ ağ, no-code template’ler, wallet/contract event takibi
- **Reorg:** Reorg handling, otomatik retry
- **Fiyatlandırma:** Başarılı delivery başına (pay-per-delivery)

#### Alchemy (Mevcut)

- **Ürün:** Custom GraphQL webhooks, NFT Activity webhook, Address Activity
- **Özellikler:** Alchemy zaten kullanılıyor; imza doğrulama, reorg handling
- **Limitler:** Free: 5 webhook, pay-as-you-go: 100, enterprise: sınırsız

#### Forta Network

- **Ürün:** Decentralized real-time monitoring (güvenlik odaklı)
- **Yapı:** Detection bot’lar + scan node’lar
- **Bildirim:** Forta App, email, Slack, Defender Forta Sentinel, API
- **Kullanım:** Exploit/anomali tespiti; Synthetix, Yearn, Opyn, dYdX tarafından kullanılıyor

### 2.3 Standartlar ve Ortak Pratikler

Resmi tek bir “blockchain monitoring standardı” yok; genel pattern’ler:

1. **Event-driven mimari:** Event tetikleyici, alert/action sonuç
2. **Çoklu bildirim kanalı:** Slack, Discord, Email, PagerDuty, webhook
3. **Threshold-based alerting:** Örn. büyük withdraw, refund spike
4. **Incident management entegrasyonu:** PagerDuty, Opsgenie, Datadog
5. **Webhook / API:** Otomasyon ve custom pipeline için

### 2.4 ArtSense İçin Uygun Yaklaşımlar

**Seçenek A: Minimal (Önerilen başlangıç)**

- Mevcut Alchemy webhook’u kullanmaya devam
- Worker’da basit metrikler: webhook success/fail sayısı, processing time
- `/api/webhook/health` benzeri bir endpoint (FAZ2 Problem 1 ile uyumlu)
- Logging (örn. Pino) ile hata takibi
- Ek bir monitoring SaaS’ı yok

**Seçenek B: OpenZeppelin Monitor (self-hosted, açık kaynak)**

- Kendi sunucunda çalışır; SaaS maliyeti yok
- ArtSense contract event’leri için expression tabanlı monitor tanımlanabilir
- Örn. `Withdraw(uint256)` event’inde `amount > 1e18` → Slack/Discord alert
- Docker ile Prometheus + Grafana metrics dahil çalıştırılabilir
- Detaylı örnek: Bkz. [Ek A: OpenZeppelin Monitor ArtSense Örneği](#ek-a-openzeppelin-monitor-artsense-örneği)

**Seçenek B2: Hafif self-hosted (Prometheus-only)**

- Prometheus metrics (request count, latency, error rate)
- Grafana dashboard
- Basit alert kuralları (ör. error rate > %X) → Slack webhook veya email

**Seçenek C: SaaS monitoring**

- **Tenderly:** Event/transaction bazlı alert, Slack/Discord/Telegram, kolay kurulum
- **QuickNode QuickAlerts:** Zaten RPC kullanılıyorsa ek bir event pipeline
- Maliyet ve dependency artar

**Seçenek D: Güvenlik odaklı (ileride)**

- **Forta:** Exploit/anomali tespiti için
- Daha çok DeFi / yüksek riskli protocol’ler için

### 2.5 Önerilen Yol Haritası

**Kısa vade (MVP):**

1. Event validation eklenmesin
2. Webhook health endpoint (Problem 1 retry/DLQ ile birlikte)
3. Structured logging (error, warn seviyeleri) korunsun
4. Gerekirse basit bir “webhook failed” alert → Slack/Discord webhook (tek kanal)

**Orta vade:**

1. Prometheus metrics (opsiyonel)
2. Tenderly veya benzeri ile kritik event alert’leri (örn. büyük Withdraw, refund spike)
3. PagerDuty/Opsgenie yalnızca gerçek 7/24 operasyon gerekiyorsa

**Uzun vade:**

1. Forta veya benzeri güvenlik monitoring (DeFi benzeri risk artarsa)
2. Daha gelişmiş analitik dashboard

### 2.6 “Large Withdraw / Refund Spike” Alert’leri

Bu tür iş kuralları alert’leri:

- **Tenderly:** Event parameter / amount threshold ile kolay kurulur
- **Alchemy Custom Webhook:** GraphQL filtre ile belli event’leri zaten alıyorsun; ek threshold mantığı worker’da veya ayrı bir serviste yazılabilir
- **OpenZeppelin Monitor:** Expression ile `amount > X` gibi koşullar tanımlanır

Kendi worker’ında implement etmek için:

- `EventMetrics` benzeri bir yapı
- In-memory veya DB’de basit aggregation
- Eşik aşıldığında Slack/Discord webhook çağrısı

Bu, opsiyonel ve iş ihtiyacına göre eklenebilir; MVP için zorunlu değildir.

---

## 3. Özet ve Tavsiyeler

| Konu | Tavsiye |
|------|---------|
| **Event validation** | Eklenmesin; imza + ABI decode yeterli |
| **Monitoring (kısa vade)** | Webhook health + iyi logging yeterli |
| **Alerting (kısa vade)** | Opsiyonel: webhook failure → Slack/Discord |
| **Alerting (orta vade)** | Tenderly veya basit self-hosted threshold alerts |
| **Güvenlik monitoring** | Uzun vadede Forta değerlendirilebilir |

---

## Ek A: OpenZeppelin Monitor – ArtSense Örnek Konfigürasyonu

Aşağıdaki örnek, [OpenZeppelin Monitor](https://docs.openzeppelin.com/monitor) ile ArtSense contract’ındaki büyük Withdraw event’lerini izleyip Slack’e alert göndermek için kullanılabilir.

### Network: Sepolia

`config/networks/sepolia.json`:

```json
{
  "network_type": "EVM",
  "slug": "sepolia",
  "name": "Sepolia Testnet",
  "chain_id": 11155111,
  "rpc_urls": [{
    "type_": "rpc",
    "url": { "type": "Environment", "value": "SEPOLIA_RPC_URL" },
    "weight": 100
  }],
  "block_time_ms": 12000,
  "confirmation_blocks": 2,
  "cron_schedule": "0 */1 * * * *",
  "max_past_blocks": 18,
  "store_blocks": false
}
```

### Trigger: Slack

`config/triggers/artsense_slack.json`:

```json
{
  "artsense_large_withdraw_slack": {
    "name": "ArtSense Large Withdraw Alert",
    "trigger_type": "slack",
    "config": {
      "slack_url": { "type": "Environment", "value": "SLACK_WEBHOOK_URL" },
      "message": {
        "title": "ArtSense: Büyük Withdraw",
        "body": "Withdraw: `${events.0.args.amount}` wei → `${events.0.args.to}`\n\nTx: https://sepolia.etherscan.io/tx/${transaction.hash}#eventlog"
      }
    }
  }
}
```

### Monitor: Büyük Withdraw

`config/monitors/artsense_large_withdraw.json`:

```json
{
  "name": "ArtSense Large Withdraw",
  "networks": ["sepolia"],
  "paused": false,
  "addresses": [{
    "address": "YOUR_ARTSENSE_CONTRACT_ADDRESS",
    "contract_spec": []
  }],
  "match_conditions": {
    "events": [{
      "signature": "Withdraw(address,uint256)",
      "expression": "amount > 1000000000000000000"
    }]
  },
  "triggers": ["artsense_large_withdraw_slack"]
}
```

- `amount > 1000000000000000000` → 1 ETH (10^18 wei) üzeri withdraw’larda tetiklenir.
- `contract_spec` boş bırakılabilir; event signature eşleşmesi yeterli olur.

### Çalıştırma

```bash
# Config kontrolü
./openzeppelin-monitor --check

# Başlatma (metrics ile)
./openzeppelin-monitor --metrics

# Docker ile
docker compose --profile metrics up -d
```

### Notlar

1. **RPC:** `SEPOLIA_RPC_URL` env var’ı Alchemy/Infura Sepolia endpoint’i olmalı.
2. **Webhook vs Monitor:** Mevcut Alchemy webhook event’leri DB’ye yazmaya devam eder. OpenZeppelin Monitor ek bir katman; sadece alert için kullanılır.
3. **Refund spike:** Expression ile “son N dakikada X’ten fazla Refunded” yapılamaz; bu tür aggregation için trigger_conditions altında custom script kullanılabilir.
