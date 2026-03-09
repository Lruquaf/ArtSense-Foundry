# ArtSenseV3 Makefile El Kitabı (Developer Handbook)

Bu doküman, **Fragmented Art / ArtSenseV3 - Makefile (network-agnostic)** dosyasını geliştirici gözüyle “kolay okunur + kolay uygulanır” bir el kitabına çevirir.  
Amaç: **komutları hızlı çalıştırmak, doğru network’te güvenli şekilde deploy/admin/interaction yapmak, doğrulama (verify) ve parametreleri hatasız yönetmek**.

> Bu Makefile özellikle **mainnet** için “kazayı önleyen” güvenlik kilitleri içerir. Lütfen “Mainnet Güvenlik” bölümünü okumadan mainnet’e dokunmayın.

---

## İçindekiler

1. [Hızlı Başlangıç](#hızlı-başlangıç)
2. [Ön Koşullar](#ön-koşullar)
3. [ENV / .env Yapılandırması](#env--env-yapılandırması)
4. [Network Seçimi (NET)](#network-seçimi-net)
5. [Mainnet Güvenlik Kilidi (CONFIRM_MAINNET)](#mainnet-güvenlik-kilidi-confirm_mainnet)
6. [Etherscan Verify](#etherscan-verify)
7. [Kimlik Doğrulama / Signing (require-auth)](#kimlik-doğrulama--signing-require-auth)
8. [Hedefler (Targets) Referansı](#hedefler-targets-referansı)
   - [Core](#core)
   - [Deploy](#deploy)
   - [Admin](#admin)
   - [Interactions](#interactions)
   - [Status / Snapshot](#status--snapshot)
   - [Factory](#factory)
   - [E2E Happy Path (Anvil)](#e2e-happy-path-anvil)
   - [Time Travel / Fast-forward (Anvil)](#time-travel--fast-forward-anvil)
   - [Dev / Test / Format](#dev--test--format)
9. [Örnek Akışlar (Uçtan Uca)](#örnek-akışlar-uçtan-uca)
10. [Sık Hatalar ve Çözümleri](#sık-hatalar-ve-çözümleri)
11. [Cheat Sheet](#cheat-sheet)
12. [Makefile Tasarım Notları](#makefile-tasarım-notları)

---

## Hızlı Başlangıç

### 1) Anvil’i başlat
```bash
make anvil
```

### 2) Local deploy (Anvil)
```bash
make deploy NET=anvil
```

### 3) Sepolia deploy (keystore account ile)
```bash
export ETH_SEPOLIA_RPC_URL="https://sepolia.infura.io/v3/...."   # veya alchemy vb.
export SEPOLIA_ADMIN_ACCOUNT="artsense-eth-sepolia-deployer"
make deploy NET=eth-sepolia ROLE=admin
```

### 4) Sepolia deploy + verify
```bash
export ETHERSCAN_API_KEY="...."
make deploy NET=eth-sepolia VERIFY=true
```

### 5) Admin örneği (sale aç/kapa)
```bash
make admin NET=eth-sepolia ROLE=op ACTION=sale ENABLE=true
make admin NET=eth-sepolia ROLE=op ACTION=sale ENABLE=false
```

### 6) Web2 purchase örneği
```bash
make web2purchase NET=eth-sepolia ROLE=op TO=0xAbc... QTY=3
```

---

## Ön Koşullar

Bu Makefile şunları varsayar:

- **bash** (`SHELL := /bin/bash`)
- **Foundry**: `forge`, `cast`, `anvil`
- (decimal dönüşümü için) **python3**
- `.env` dosyasını opsiyonel olarak yükler: `-include .env`

> “Çalışmıyor” dediğinizde ilk kontrol: `forge --version`, `cast --version`, `anvil --version`, `python3 --version`.

---

## ENV / .env Yapılandırması

Makefile, `.env` dosyasını (varsa) otomatik include eder.

Örnek `.env` şablonu:

```bash
# ===== Network RPC =====
ANVIL_RPC_URL=http://127.0.0.1:8545

ETH_SEPOLIA_RPC_URL=https://sepolia.<provider>/<key>
# ETH_MAINNET_RPC_URL=...   # ileride

# ===== Signing (Önerilen: keystore account) =====
# Sepolia için (ROLE=admin için):
SEPOLIA_ADMIN_ACCOUNT=artsense-eth-sepolia-deployer
# ROLE=op için:
SEPOLIA_OP_ACCOUNT=artsense-eth-sepolia-operator
# Alternatif: private key
# SEPOLIA_ADMIN_PRIVATE_KEY=0x....
# SEPOLIA_OP_PRIVATE_KEY=0x....

# ===== Verify =====
ETHERSCAN_API_KEY=...

# ===== Opsiyonel =====
# VERBOSITY=-vv
# VERIFY=true
```

> **Not:** Makefile içinde `ANVIL_PRIVATE_KEY` varsayılan olarak set edilmiş. Bu yalnızca local anvil için normal bir pattern.

---

## Network Seçimi (NET)

Makefile üç network tanıyor:

- `NET=anvil` (varsayılan)
- `NET=eth-sepolia`
- `NET=eth-mainnet`

Seçim şu şekilde yapılır:

```bash
make deploy NET=anvil
make deploy NET=eth-sepolia
make deploy NET=eth-mainnet CONFIRM_MAINNET=true
```

### NET’e göre derived değişkenler
Makefile içinde `NET` baz alınarak şunlar türetilir:

- `RPC_ALIAS`:
  - anvil → `anvil`
  - sepolia → `sepolia`
  - mainnet → `mainnet`
- `CHAIN_ID_FLAG`:
  - anvil → boş
  - sepolia → `--chain-id 11155111`
  - mainnet → `--chain-id 1`
- `FORGE_AUTH` (signing): `ROLE` değişkenine göre seçilir
  - anvil → `--private-key $(ANVIL_ADMIN_PRIVATE_KEY)` veya `$(ANVIL_OP_PRIVATE_KEY)`
  - sepolia → `--account $(SEPOLIA_ADMIN_ACCOUNT)` veya `$(SEPOLIA_OP_ACCOUNT)` (ROLE'a göre)
  - mainnet → `--account $(ETH_MAINNET_ACCOUNT)` **veya** `--private-key $(ETH_MAINNET_PRIVATE_KEY)`

---

## Mainnet Güvenlik Kilidi (CONFIRM_MAINNET)

Makefile, **eth-mainnet** üzerinde broadcast (state-changing) işlemlerini **bilerek** kilitler.

- Varsayılan: `CONFIRM_MAINNET=false`
- Mainnet broadcast yapabilmek için:
  - `NET=eth-mainnet`
  - `CONFIRM_MAINNET=true`

Örnek (deploy + verify):
```bash
make deploy NET=eth-mainnet CONFIRM_MAINNET=true VERIFY=true
```

Mainnet’te aşağıdaki target’lar **require-mainnet-confirm** üzerinden korunur:

- `deploy`
- `admin`
- state-changing interaction target’ları: `web2purchase`, `refundweb2`, `payproceeds`, `ownermint`, `deposit`, `withdraw`

> **Tasarımsal amaç:** geri dönüşü olmayan işlemlerde (mainnet tx) “yanlış network” kazasını engellemek.

---

## Etherscan Verify

`VERIFY` bayrağı yalnızca **deploy** runner’ında devreye girer.

- `VERIFY=false` → verify yok
- `VERIFY=true` → `--verify` eklenir

Komut:
```bash
make deploy NET=eth-sepolia VERIFY=true
```

### Verify key guard
- `VERIFY=true` ve `NET != anvil` ise `ETHERSCAN_API_KEY` zorunlu.
- Aksi halde Makefile hedefi abort eder.

```bash
export ETHERSCAN_API_KEY="..."
make deploy NET=eth-sepolia VERIFY=true
```

> Not: Makefile “Verification is ONLY performed during deployment.” diyor. Interaction/admin için verify yok.

---

## Kimlik Doğrulama / Signing (require-auth)

Sepolia ve Mainnet için signing zorunlu:

### Sepolia
Aşağıdakilerden biri gerekli:
- `SEPOLIA_ADMIN_ACCOUNT` (önerilen)  
  Foundry keystore account kullanımı:
  ```bash
  cast wallet import artsense-eth-sepolia-deployer --interactive
  export SEPOLIA_ADMIN_ACCOUNT=artsense-eth-sepolia-deployer
  ```
- veya `SEPOLIA_ADMIN_PRIVATE_KEY`

Eğer ikisi de yoksa:
> “Missing SEPOLIA_ADMIN_ACCOUNT or SEPOLIA_ADMIN_PRIVATE_KEY for NET=eth-sepolia”

### Mainnet
Benzer şekilde:
- `ETH_MAINNET_ACCOUNT` veya `ETH_MAINNET_PRIVATE_KEY`

> Mainnet değişkenleri Makefile’da “ileride” diye işaretli olabilir.

---

## Hedefler (Targets) Referansı

Bu bölüm **tek tek target’ları**, ne yaptıklarını ve gerekli parametrelerini anlatır.

### help
Makefile içindeki detaylı yardım ekranını basar:
```bash
make help
```

---

## Core

### anvil
Local dev chain başlatır:
```bash
make anvil
# anvil -p 8545
```

> Varsayılan RPC: `http://127.0.0.1:8545`

---

## Deploy

### deploy
Seçili network’e deployment (broadcast) yapar.

Guard’lar:
- `require-auth` (sepolia/mainnet için)
- `require-verify-key` (VERIFY=true + public network)
- `require-mainnet-confirm` (mainnet ise)

Komut:
```bash
make deploy NET=anvil
make deploy NET=eth-sepolia
make deploy NET=eth-sepolia VERIFY=true
make deploy NET=eth-mainnet CONFIRM_MAINNET=true VERIFY=true
```

Deploy script değişkeni:
- `DEPLOY_SCRIPT_V3` varsayılan:
  - `script/DeployArtSenseV3.s.sol:DeployArtSenseV3`

> İsterseniz farklı bir script entrypoint ile override edebilirsiniz:
```bash
make deploy NET=eth-sepolia DEPLOY_SCRIPT_V3=script/Your.s.sol:Your
```

#### Deploy alias'ları
```bash
make deploy-anvil
make deploy-eth-sepolia
```

---

### clean-broadcast
Foundry broadcast artefact’larını temizler:
```bash
make clean-broadcast
# rm -rf broadcast
```

---

## Admin

Admin tarafı **tek bir target** üzerinden yönetiliyor: `admin`.  
Davranış, `ACTION` değişkeniyle seçiliyor.

### admin
Guard’lar:
- `require-auth`
- `require-mainnet-confirm`

Minimum:
```bash
make admin NET=eth-sepolia ACTION=sale ENABLE=true
```

Çalıştırdığı script:
- `script/interactions/Admin.s.sol:Admin`

#### ACTION’lar ve parametreleri

> Bu bölüm “hangi ACTION için hangi env gerekiyor?” sorusunun cevabı.

1) **sale** — satış aç/kapa  
Gerekli:
- `ENABLE=true|false`
```bash
make admin NET=eth-sepolia ACTION=sale ENABLE=true
```

2) **maxperwallet** — wallet başına limit  
Gerekli:
- `LIMIT=n`
```bash
make admin NET=eth-sepolia ACTION=maxperwallet LIMIT=3
```

3) **exclude-add** — address'i excluded listesine ekle  
Gerekli:
- `WHO=0x...`
```bash
make admin NET=eth-sepolia ROLE=op ACTION=exclude-add WHO=0xAbc...
```

4) **exclude-remove** — address'i excluded listesinden çıkar  
Gerekli:
- `WHO=0x...`
```bash
make admin NET=eth-sepolia ROLE=op ACTION=exclude-remove WHO=0xAbc...
```

5) **paymenttoken** — ödeme token’ı ayarla  
Gerekli:
- `TOKEN=0x...`
```bash
make admin NET=eth-sepolia ACTION=paymenttoken TOKEN=0xA0b86991...
```

6) **saleqty** — satış miktarları  
Gerekli:
- `Q1=n`
- `Q2=n`
```bash
make admin NET=eth-sepolia ACTION=saleqty Q1=100 Q2=50
```

7) **saleprices** — satış fiyatları (USDC)  
Gerekli:
- `P1=decimal` (örn 3.5)
- `P2=decimal` (örn 5)

Makefile **otomatik USDC base unit** dönüşümü yapar (`USDC_DECIMALS=6`).
```bash
make admin NET=eth-sepolia ACTION=saleprices P1=3.5 P2=5
```

8) **refundparams** — refund parametreleri  
Gerekli:
- `BPS=integer`
```bash
make admin NET=eth-sepolia ACTION=refundparams BPS=250
```

9) **duedate** — due date timestamp  
Gerekli:
- `DUE=timestamp`
```bash
make admin NET=eth-sepolia ACTION=duedate DUE=1735689600
```

10) **auctionproceeds** — proceeds (USDC)  
Gerekli:
- `PROCEEDS=decimal`
```bash
make admin NET=eth-sepolia ACTION=auctionproceeds PROCEEDS=3.5
```

11) **contracturi** — contract-level URI  
Gerekli:
- `CONTRACT_URI='ipfs://...'`
```bash
make admin NET=eth-sepolia ACTION=contracturi CONTRACT_URI='ipfs://Qm...'
```

12) **tokenuris** — base/final token URI  
Gerekli:
- `BASE_URI='ipfs://base/'`
- `FINAL_URI='ipfs://final/'`
```bash
make admin NET=eth-sepolia ACTION=tokenuris BASE_URI='ipfs://base/' FINAL_URI='ipfs://final/'
```

13) **pause** — pause/unpause  
Gerekli:
- `PAUSED=true|false`
```bash
make admin NET=eth-sepolia ACTION=pause PAUSED=true
```

#### Admin alias'ları
```bash
make admin-anvil ACTION=...
make admin-eth-sepolia ACTION=...
```

---

## Interactions

Bu target’lar “kullanıcı/iş akışı” etkileşimlerini yapar ve **state-changing** olduğu için mainnet’te kilide takılır.

### web2purchase
Fonksiyon: `purchaseForWeb2User(TO, QTY)`

Gerekli:
- `TO=0x...`
- `QTY=n`

```bash
make web2purchase NET=eth-sepolia TO=0xAbc... QTY=3
```

Alias:
```bash
make web2purchase-anvil TO=... QTY=...
make web2purchase-eth-sepolia TO=... QTY=...
```

---

### refundweb2
Fonksiyon: `refundForWeb2User(TOKEN_ID)`

Gerekli:
- `TOKEN_ID=n`

```bash
make refundweb2 NET=eth-sepolia TOKEN_ID=7
```

---

### payproceeds
Fonksiyon: `payProceeds(TOKEN_ID, ONCHAIN)`

Gerekli:
- `TOKEN_ID=n`
- `ONCHAIN=true|false`

```bash
make payproceeds NET=eth-sepolia TOKEN_ID=0 ONCHAIN=true
```

---

### ownermint
Fonksiyon: `ownerMint(TO, QTY)`

Gerekli:
- `TO=0x...`
- `QTY=n`

```bash
make ownermint NET=eth-sepolia TO=0xAbc... QTY=2
```

---

### deposit
Fonksiyon: `deposit(AMOUNT)`  
**USDC** bazında amount beklenir, Makefile otomatik base unit’e çevirir. Script approve logic içerir.

Gerekli:
- `AMOUNT=decimal` (örn 10.25)

```bash
make deposit NET=eth-sepolia AMOUNT=10.25
```

---

### withdraw
Fonksiyon: `withdraw(TO, AMOUNT)`  
AMOUNT USDC decimal verilir, Makefile base unit’e çevirir.

Gerekli:
- `TO=0x...`
- `AMOUNT=decimal`

```bash
make withdraw NET=eth-sepolia TO=0xAbc... AMOUNT=5.75
```

---

## Status / Snapshot

### status
Bu hedef **read-only** kabul edilir: **broadcast yok**, **auth yok**.

Çalıştırdığı script:
- `script/interactions/Status.s.sol:Status`

Opsiyonel env parametreleri (script destekliyorsa):
- `NFT=0x...` (default: en son deployment)
- `WHO=0x...` (tokensOfOwner)
- `TOKEN_ID=n` (getTokenDetails + tokenURI)
- `DUMP_OWNERS=true|false` (getAllOwners)

Örnekler:
```bash
make status NET=anvil
make status NET=eth-sepolia
make status NET=eth-sepolia NFT=0xYourContract...
make status NET=eth-sepolia WHO=0xAbc...
make status NET=eth-sepolia TOKEN_ID=12
make status NET=eth-sepolia DUMP_OWNERS=true
```

Alias:
```bash
make status-anvil
make status-eth-sepolia
```

---

## Factory

### create-artsense
ArtSenseFactory üzerinden yeni ArtSenseV3 koleksiyonu deploy eder.

Gerekli:
- `ROLE=admin` (Factory owner olarak imzalanır)
- HelperConfig ve CreateArtSense script'i `InitParams` (name, symbol, baseTokenURI, finalTokenURI, operators, payment, supply, tranches vb.) ile yapılandırılır

```bash
make create-artsense NET=eth-sepolia ROLE=admin
```

> Factory deploy edilmiş olmalıdır (`make deploy-factory`). CreateArtSense script'i `script/Interactions/CreateArtSense.s.sol` kullanır.

---

## E2E Happy Path (Anvil)

Bu hedefler **sadece anvil** için tasarlanmış E2E akışını çalıştırır.

### happy1-anvil
```bash
make happy1-anvil
```

### happy2-anvil
```bash
make happy2-anvil
```

### happy-anvil
Part1 → fastforward → Part2 sırasıyla koşar:
```bash
make happy-anvil
```

---

## Time Travel / Fast-forward (Anvil)

### anvil-fastforward
Anvil time travel + block mining.

Varsayılanlar:
- `FF_SECS=315360000` (≈ 10 yıl)
- `FF_BLOCKS=10`

Kullanım:
```bash
make anvil-fastforward
make anvil-fastforward FF_SECS=3600 FF_BLOCKS=5
```

Bu target şunları yapar:
- `cast rpc evm_increaseTime`
- `cast rpc evm_mine` (loop)
- `cast block latest`

---

## Dev / Test / Format

### build
```bash
make build
# forge build
```

### test
```bash
make test
# forge test -vvv
```

### test-unit
```bash
make test-unit
# forge test --match-path "test/unit/ArtSenseV3Optimized/*.t.sol"
```

### test-invariant
```bash
make test-invariant
# forge test --match-path "test/invariant/ArtSenseV3Optimized/Invariant.t.sol"
```

### fmt
```bash
make fmt
# forge fmt
```

---

## Örnek Akışlar (Uçtan Uca)

### Akış A — Local geliştirme (Anvil)
```bash
# 1) chain
make anvil

# 2) deploy
make deploy NET=anvil

# 3) satış aç
make admin NET=anvil ACTION=sale ENABLE=true

# 4) web2 purchase
make web2purchase NET=anvil TO=0xAbc... QTY=1

# 5) snapshot
make status NET=anvil WHO=0xAbc...
```

---

### Akış B — Sepolia deploy + verify + admin ayarları
```bash
export ETH_SEPOLIA_RPC_URL="https://sepolia.<provider>/<key>"
export SEPOLIA_ADMIN_ACCOUNT="artsense-eth-sepolia-deployer"
export ETHERSCAN_API_KEY="..."

# 1) deploy + verify
make deploy NET=eth-sepolia VERIFY=true

# 2) ödeme token’ı set et
make admin NET=eth-sepolia ACTION=paymenttoken TOKEN=0x...

# 3) fiyatları set et (USDC)
make admin NET=eth-sepolia ACTION=saleprices P1=3.5 P2=5

# 4) satış aç
make admin NET=eth-sepolia ACTION=sale ENABLE=true

# 5) status
make status NET=eth-sepolia
```

---

### Akış C — Mainnet (sadece örnek; kilitli)
⚠️ Mainnet’te broadcast için **iki koşul**:
1) `NET=eth-mainnet`
2) `CONFIRM_MAINNET=true`

Örnek:
```bash
make deploy NET=eth-mainnet CONFIRM_MAINNET=true VERIFY=true
```

> Mainnet private key / account değişkenleri Makefile’da “ileride” diye işaretli olabilir. Bu akışın çalışması için `ETH_MAINNET_RPC_URL` ve signing method’unuzun gerçekten hazır olması gerekir.

---

## Sık Hatalar ve Çözümleri

### 1) “Unknown NET '...'”
**Sebep:** `NET` değerini Makefile’ın tanımadığı bir şey verdiniz.  
**Çözüm:** `NET=anvil | eth-sepolia | eth-mainnet` kullanın.

---

### 2) “Missing SEPOLIA_ADMIN_ACCOUNT or SEPOLIA_ADMIN_PRIVATE_KEY”
**Sebep:** Sepolia’da signing yok.  
**Çözüm:**
- Ya keystore account:
  ```bash
  cast wallet import artsense-eth-sepolia-deployer --interactive
  export SEPOLIA_ADMIN_ACCOUNT=artsense-eth-sepolia-deployer
  ```
- Ya da private key:
  ```bash
  export SEPOLIA_ADMIN_PRIVATE_KEY=0x...
  ```

---

### 3) “Missing ETHERSCAN_API_KEY for VERIFY=true”
**Sebep:** `VERIFY=true` dediniz ama API key yok.  
**Çözüm:**
```bash
export ETHERSCAN_API_KEY="..."
```

---

### 4) “Refusing to run on eth-mainnet without CONFIRM_MAINNET=true”
**Sebep:** Mainnet’te broadcast denediniz.  
**Çözüm:**
```bash
make <target> NET=eth-mainnet CONFIRM_MAINNET=true
```

---

### 5) USDC decimal dönüşümü beklediğiniz gibi değil
**Bilgi:** Makefile `USDC_DECIMALS=6` varsayar ve `python3` ile çevirir.  
Örnek:
- `P1=3.5` → `3500000`
- `AMOUNT=10.25` → `10250000`

**Çözüm:** python3’ün sistemde olduğundan emin olun.

---

## Cheat Sheet

### Network
```bash
make <target> NET=anvil
make <target> NET=eth-sepolia
make <target> NET=eth-mainnet CONFIRM_MAINNET=true
```

### Deploy
```bash
make deploy NET=anvil
make deploy NET=eth-sepolia
make deploy NET=eth-sepolia VERIFY=true
```

### Admin (en sık)
```bash
make admin NET=eth-sepolia ACTION=sale ENABLE=true
make admin NET=eth-sepolia ACTION=saleprices P1=3.5 P2=5
make admin NET=eth-sepolia ACTION=maxperwallet LIMIT=3
make admin NET=eth-sepolia ACTION=pause PAUSED=true
```

### Interactions
```bash
make web2purchase NET=eth-sepolia TO=0x.. QTY=3
make refundweb2  NET=eth-sepolia TOKEN_ID=7
make payproceeds NET=eth-sepolia TOKEN_ID=0 ONCHAIN=true
make ownermint   NET=eth-sepolia TO=0x.. QTY=2
make deposit     NET=eth-sepolia AMOUNT=10.25
make withdraw    NET=eth-sepolia TO=0x.. AMOUNT=5.75
```

### Status
```bash
make status NET=eth-sepolia
make status NET=eth-sepolia WHO=0x..
make status NET=eth-sepolia TOKEN_ID=12
```

---

## Makefile Tasarım Notları

### 1) Network-agnostic tasarım
Aynı target’lar `NET` ile farklı chain’lerde çalışacak şekilde kurgulanmış.  
Backwards-compatible alias’lar (`deploy-anvil`, `admin-eth-sepolia` vb.) “eski alışkanlıklar” için tutulmuş.

### 2) Guard yaklaşımı
- **require-auth**: public network’te signing yoksa fail
- **require-verify-key**: verify istenirse API key yoksa fail
- **require-mainnet-confirm**: mainnet broadcast’ta “çift onay” yaklaşımı

### 3) Decimal helpers
USDC bazında fiyat ve amount girerken insan-dostu decimal kabul edip base unit’e çeviriyor.  
Bu, admin ve interaction script’lerinin “base unit” beklemesi durumunda hata riskini azaltır.

---

## Ek: Bu dokümanı repo’ya nasıl koymalı?

Önerilen yer:
- `docs/makefile-handbook.md`  
veya
- `README.md` içinde kısa özet + “detay” linki

CI/CD ya da onboarding için:
- `make help` çıktısını README’ye de koyabilirsiniz.
- `.env.example` dosyası ekleyip dev’lerin hızlı başlamasını sağlayabilirsiniz.

---

**Son not:** İsterseniz bu el kitabını daha da “pro” yapmak için:
- Makefile içindeki her target’a `##` tarzı açıklamalar ekleyip otomatik doc generator (ör. `make help`’i otomatik çıkaran pattern) eklenebilir.
- Ayrıca “common recipes” (release checklist / deployment checklist / post-deploy sanity) bölümü de eklenebilir.
