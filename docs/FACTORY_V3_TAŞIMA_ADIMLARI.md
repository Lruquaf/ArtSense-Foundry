# factory-v3: Kökteki Foundry Dosyalarını foundry/ Klasörüne Taşıma — Adım Adım Rehber

Bu rehber, **factory-v3** branch'inde kökte bulunan kontrat/Foundry dosya ve klasörlerini **foundry/** altına taşıyıp kökü temizlemeniz ve her şeyin **çalışır** kalması için yapmanız gerekenleri adım adım anlatır.

---

## Ön koşul

- **Branch:** `factory-v3` üzerinde çalışın.
- **Temiz çalışma ağacı:** `git status` ile commit edilmemiş değişiklikleri commit edin veya stash’leyin.
- **Yedek (önerilir):**  
  `git branch backup-factory-v3-pre-move`  
  Böylece taşıma öncesi hal geri alınabilir.

---

## Adım 1: foundry/ içindeki eski içeriği güncel (kökteki) ile değiştir

Kökteki **güncel** dosyalar foundry/ içine kopyalanacak. foundry/ içinde zaten broadcast, cache, lib, out, src (neredeyse boş) var; bunları kökteki versiyonla **üzerine yazacağız**.

### 1.1 Konfigürasyon dosyaları

- **foundry.toml**  
  - Kökteki `foundry.toml` dosyasını **foundry/foundry.toml** olarak kopyalayın (mevcut foundry/foundry.toml varsa üzerine yazın).  
  - İçeriği **değiştirmeyin**: `src = "src"`, `out = "out"`, `libs = ["lib"]` zaten foundry/ içine göre relative, doğru.

- **foundry.lock**  
  - Kökteki `foundry.lock` dosyasını **foundry/foundry.lock** olarak kopyalayın.

### 1.2 Kaynak, test ve script

- **src/**  
  - Kökteki `src/` içeriğinin **tamamını** (ArtSense.sol, ArtSenseFactory.sol, ArtSenseV2.sol, ArtSenseV2Optimized.sol, ArtSenseV3.sol, USDCMock.sol) **foundry/src/** içine kopyalayın. foundry/src/ içinde sadece .DS_Store varsa üzerine yazın.

- **test/**  
  - Kökteki `test/` klasörünü **tüm içeriğiyle** (unit/, invariant/, vb.) **foundry/test/** olarak kopyalayın. foundry/test/ yoksa oluşturup içine kopyalayın.

- **script/**  
  - Kökteki `script/` klasörünü **tüm içeriğiyle** (Deploy*.s.sol, HelperConfig.s.sol, Interactions/, data/, e2e/) **foundry/script/** olarak kopyalayın. foundry/script/ yoksa oluşturup içine kopyalayın.

### 1.3 lib, broadcast, scripts

- **lib/**  
  - Kökteki `lib/` içeriğini **foundry/lib/** ile birleştirin. Aynı isimde alt modüller (openzeppelin-contracts, ERC721A, foundry-devops) varsa kökteki versiyonu kullanın (genelde aynıdır).

- **broadcast/**  
  - Kökteki `broadcast/` içeriğini **foundry/broadcast/** içine kopyalayın. Aynı script/chain klasörleri varsa kökteki (güncel) dosyaları tercih edin.

- **scripts/** (Node.js: update-latest-deployment.js vb.)  
  - Kökteki `scripts/` klasörünü **foundry/scripts/** olarak kopyalayın (foundry/scripts/ varsa üzerine yazın).  
  - `update-latest-deployment.js` içinde `ROOT = path.resolve(__dirname, "..")` zaten **foundry** klasörünü işaret eder (script foundry/scripts/ içinde olduğu için). Bu sayede broadcast/ ve out/ foundry/ altından okunur, LatestDeployment.json foundry/ altına yazılır; **ek değişiklik gerekmez**.

### 1.4 .env

- Kökteki `.env` (RPC, API key vb.) kullanıyorsanız:
  - **Seçenek A:** Kökteki `.env` dosyasını **foundry/.env** olarak da kopyalayın (foundry içinden `forge` çalıştırıldığında okunsun).
  - **Seçenek B:** .env’i sadece kökte bırakın; Makefile kökten çalıştığı için `-include .env` ile env yüklenecek, `forge -C foundry` bu ortamı devralır.  
  - En azından **foundry/.env.example** olsun: kökteki `.env.example` varsa foundry/.env.example olarak kopyalayın.

---

## Adım 2: Kökteki Foundry dosya ve klasörlerini kaldır

Aşağıdakileri **kökten** silin (taşıma tamamlandığına göre artık sadece kopya):

- `foundry.toml`
- `foundry.lock`
- `src/` (klasörün tamamı)
- `test/` (klasörün tamamı)
- `script/` (klasörün tamamı)
- `scripts/` (klasörün tamamı — Node.js script’ler artık foundry/scripts/ içinde)
- `lib/` (klasörün tamamı)
- `broadcast/` (klasörün tamamı)
- `cache/` (klasörün tamamı)
- `out/` (klasörün tamamı)

**Kökte bırakın:** Makefile, .env (veya sadece .env.example), .gitignore, apps/, packages/, subgraph/, infra/, docs/, .github/, README vb. repo geneli dosyalar.

---

## Adım 3: Makefile’ı foundry/ ile çalışacak şekilde güncelle

Makefile **kökte** kalacak; tüm `forge` komutları **foundry** dizininde çalışacak. Bunun için her `forge` çağrısına `-C foundry` ekleyin ve Foundry’ye ait path’leri buna göre düzenleyin.

### 3.1 FORGE_SCRIPT ve FORGE_DEPLOY_SCRIPT

**Eski:**
```make
FORGE_SCRIPT = forge script $(1) --rpc-url $(RPC_ALIAS) ...
FORGE_DEPLOY_SCRIPT = forge script $(1) --rpc-url $(RPC_ALIAS) ...
```

**Yeni:**
```make
FORGE_SCRIPT = forge -C foundry script $(1) --rpc-url $(RPC_ALIAS) $(CHAIN_ID_FLAG) --broadcast $(FORGE_AUTH) $(VERBOSITY)
FORGE_DEPLOY_SCRIPT = forge -C foundry script $(1) --rpc-url $(RPC_ALIAS) $(CHAIN_ID_FLAG) --broadcast $(FORGE_AUTH) $(VERIFY_FLAGS) $(VERBOSITY)
```

Yani başına `forge -C foundry` ekleyin; script path’leri (`script/...`) aynı kalır (foundry’ye göre relative).

### 3.2 Tekil forge script satırları

Aşağıdaki gibi doğrudan `forge script ...` yazan satırları `forge -C foundry script ...` yapın:

- **admin** hedefi:  
  `forge script script/interactions/Admin.s.sol:Admin ...`  
  →  
  `forge -C foundry script script/interactions/Admin.s.sol:Admin ...`

- **status** hedefi:  
  `forge script script/interactions/Status.s.sol:Status ...`  
  →  
  `forge -C foundry script script/interactions/Status.s.sol:Status ...`

- **happy1-anvil / happy2-anvil:**  
  `forge script script/e2e/...`  
  →  
  `forge -C foundry script script/e2e/...`  
  (Ayrıca Makefile’da `ANVIL_PRIVATE_KEY` kullanılıyor; tanımlı değilse `ANVIL_PRIVATE_KEY ?= $(ANVIL_ADMIN_PRIVATE_KEY)` ekleyebilirsiniz.)

### 3.3 BATCH_JSON

Varsayılan değerleri **değiştirmeyin**:  
`BATCH_JSON ?= script/data/purchaseweb2_batch.json`  
Script, `-C foundry` ile foundry dizininde çalıştığı için bu path foundry/script/data/... olarak çözülür.

### 3.4 update-latest-deployment

**Eski:**  
`node scripts/update-latest-deployment.js`

**Yeni:**  
`node foundry/scripts/update-latest-deployment.js`

Böylece script foundry/scripts/ içinden çalışır, `ROOT = path.resolve(__dirname, "..")` = foundry olur; broadcast/ ve out/ foundry altından okunur, LatestDeployment.json foundry/LatestDeployment.json olarak yazılır.

### 3.5 clean-broadcast

**Eski:**  
`rm -rf broadcast`

**Yeni:**  
`rm -rf foundry/broadcast`

### 3.6 build, test, fmt

- **build:**  
  `forge build` → `forge -C foundry build`

- **test:**  
  `forge test -vvv` → `forge -C foundry test -vvv`

- **test-unit:**  
  `forge test --match-path "test/unit/..."` → `forge -C foundry test --match-path "test/unit/..."`

- **test-invariant:**  
  `forge test --match-path "test/invariant/..."` → `forge -C foundry test --match-path "test/invariant/..."`

- **fmt:**  
  `forge fmt` → `forge -C foundry fmt`

### 3.7 DEPLOY_SCRIPT_V3, DEPLOY_USDC_MOCK, DEPLOY_FACTORY

Bu değişkenlerde path’leri **değiştirmeyin** (zaten `script/...`; foundry’ye göre relative):  
`DEPLOY_SCRIPT_V3 ?= script/DeployArtSenseV3.s.sol:DeployArtSenseV3`  
vb.

---

## Adım 4: .gitignore güncelle

- **foundry/ klasörünü artık ignore etmeyin.**  
  `.gitignore` içindeki `foundry/` satırını **silin**.

- Kökte artık olmayan path’ler:  
  `/cache/`, `/out/`, `/lib/` — isteğe bağlı olarak bırakabilirsiniz (zararsız) veya kaldırıp sadece foundry altındakileri ignore edin:

  - **foundry** build/artifact’ları ignore (tercih):  
    `foundry/cache/`, `foundry/out/`  
    (lib genelde commit’lenir; `foundry/lib/` ignore etmeyin.)

- Broadcast:  
  Kökteki `/broadcast/` kurallarını foundry için uyarlayın, örneğin:  
  `foundry/broadcast/*/31337/`, `foundry/broadcast/**/dry-run/`  
  ve gerekirse `!/foundry/broadcast` ile broadcast’in kendisini takip edin.

Özet: foundry/ artık projenin parçası; onu tamamen ignore eden satır kalkmalı, sadece foundry içindeki geçici klasörler ignore edilmeli.

---

## Adım 5: Doğrulama (çalışır şekilde taşındığını kontrol)

1. **Build**  
   Repo kökünden:  
   `make build`  
   veya  
   `cd foundry && forge build`  
   Hata olmamalı.

2. **Test**  
   `make test`  
   veya  
   `cd foundry && forge test -vvv`  
   Mevcut testler geçmeli.

3. **Script (dry-run)**  
   Örneğin:  
   `make status NET=anvil`  
   (broadcast yapmadan çalışır.)  
   Veya  
   `cd foundry && forge script script/Interactions/Status.s.sol:Status --rpc-url http://127.0.0.1:8545 -vv`  
   (Anvil çalışmıyorsa RPC hatası alırsınız; komutun bulunup çalıştığı önemli.)

4. **update-latest-deployment**  
   `make update-latest-deployment`  
   `foundry/LatestDeployment.json` oluşmalı (veya güncellenmeli).  
   Eğer broadcast/out yoksa script boş/eksik network yazabilir; path’lerin doğru olduğunu kontrol edin.

5. **Kök temiz**  
   Kökte `foundry.toml`, `src/`, `test/`, `script/`, `lib/`, `broadcast/`, `cache/`, `out/` kalmamalı; hepsi foundry/ altında olmalı.

---

## Adım 6: Commit ve (isteğe bağlı) push

- Tüm değişiklikleri stage’leyin:  
  `git add -A`

- Kontrol:  
  `git status`  
  Beklenen: foundry/ altında yeni/güncel dosyalar, kökteki Foundry ile ilgili dosya/klasörlerin silinmesi, Makefile ve .gitignore güncellemeleri.

- Commit:  
  `git commit -m "chore: move root Foundry project into foundry/ (factory-v3)"`

- İsterseniz:  
  `git push origin factory-v3`

---

## Kısa kontrol listesi

- [ ] foundry.toml, foundry.lock → foundry/
- [ ] src/, test/, script/ → foundry/src, foundry/test, foundry/script
- [ ] lib/, broadcast/ → foundry/lib, foundry/broadcast
- [ ] scripts/ → foundry/scripts
- [ ] .env veya .env.example → foundry/.env veya foundry/.env.example
- [ ] Kökteki foundry.toml, foundry.lock, src, test, script, scripts, lib, broadcast, cache, out kaldırıldı
- [ ] Makefile: tüm forge komutları `forge -C foundry ...`, update-latest-deployment `node foundry/scripts/...`, clean-broadcast `foundry/broadcast`
- [ ] .gitignore: foundry/ ignore kaldırıldı; foundry/cache, foundry/out (ve isteğe bağlı broadcast kuralları) eklendi
- [ ] make build, make test, make status NET=anvil (ve gerekirse make update-latest-deployment) sorunsuz çalışıyor

Bu adımlar tamamlandığında, kökteki güncel kontrat tarafı tek bir yerde, **foundry/** altında ve çalışır durumda olacaktır.
