#NOTLAR


---

# Docker Kurulumu: Boş Ubuntu'dan Üretime Hazır Ortam

Bu doküman, boş bir Ubuntu 22.04 sunucuda Docker tabanlı proje kurulumunu adım adım anlatır.
Hedef: sunucuyu güvenli şekilde hazırlamak ve projeyi `docker compose` ile çalıştırabilecek noktaya getirmek.

## 1) Başlangıç Durumu

- Sunucu: Ubuntu 22.04 (boş kurulum)
- Erişim: SSH key ile bağlanıyorsun
- Hedef: Repo'yu sunucuya çekip Docker Compose ile production ortamını ayağa kaldırmak
- Tercih edilen yöntem: dosya taşıma yerine sunucuda `git clone` / `git pull` ile ilerlemek
- Bu proje için hedef branch: `factory-v3`

### 1.1) SSH Key ile Erişim Akışı (Bastion/Jumphost Üzerinden)

Bu kurulumda doğrudan hedef sunucuya değil, önce bir ara sunucuya (bastion/jumphost) bağlanıldı.  
Akış şu şekilde ilerler:

1. Mac'ten SSH key ile bastion sunucuya bağlan:

```bash
ssh -i Desktop/karbonkey.pem ubuntu@18.185.148.238
```

2. Bastion üzerinde bağlantı script'inin yerini doğrula:

```bash
ls
```

3. `bin/conapp01.sh` script'i ile hedef uygulama sunucusuna geç:

```bash
bin/conapp01.sh
```

Özet: Erişim modeli `Mac -> bastion -> hedef sunucu` şeklindedir.  
Bu yöntem, hedef sunucuyu doğrudan internete açmadan güvenli erişim sağlar.

## 2) İlk Sistem Hazırlığı

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y ca-certificates curl gnupg git
```

Ne işe yarar:
- `apt update/upgrade`: sistem paket listesini günceller ve güvenlik/yama paketlerini kurar.
- `ca-certificates`: HTTPS bağlantılarında sertifika doğrulaması için gerekir.
- `curl`, `gnupg`: resmi repo anahtarı indirme ve doğrulama adımları için gerekir.
- `git`: repoyu sunucuya klonlamak için gerekir.

## 3) Docker Resmi APT Reposunu Ekleme

```bash
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo $VERSION_CODENAME) stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt update
```

Ne işe yarar:
- Docker paketlerini Ubuntu'nun varsayılan reposu yerine Docker'ın resmi kaynağından alırsın.
- GPG key adımı, indirilen paket index'inin gerçekten Docker tarafından imzalandığını doğrular.

## 4) Docker Engine + Compose Plugin Kurulumu

```bash
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
```

Ne işe yarar:
- `docker-ce`: Docker engine
- `docker-compose-plugin`: `docker compose` komutu
- `buildx`: modern image build özellikleri

Kontrol:

```bash
docker --version
docker compose version
sudo systemctl status docker --no-pager
```

## 5) (Opsiyonel ama Önerilen) Sudo'suz Docker Kullanımı

```bash
sudo usermod -aG docker $USER
newgrp docker
docker ps
```

Ne işe yarar:
- Her docker komutunda `sudo` yazma zorunluluğunu kaldırır.

## 6) Karşılaşılan Hata ve Çözüm (PGDG NO_PUBKEY)

Bu süreçte görülen hata:
- `NO_PUBKEY 7FCC7D46ACCC4CF8`
- Kaynak: `apt.postgresql.org` repo anahtarı sistemde yoktu.

Çözüm:

```bash
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc | sudo gpg --dearmor -o /etc/apt/keyrings/postgresql.gpg
sudo chmod a+r /etc/apt/keyrings/postgresql.gpg
echo "deb [signed-by=/etc/apt/keyrings/postgresql.gpg] http://apt.postgresql.org/pub/repos/apt jammy-pgdg main" | sudo tee /etc/apt/sources.list.d/pgdg.list > /dev/null
sudo apt update
```

Not:
- Docker key ile PostgreSQL key farklıdır; her APT repo kendi imza anahtarını kullanır.
- Bir repo için key eklenmiş olması diğer repo için otomatik geçerli değildir.

## 7) Şu Anki Durum (Checkpoint)

`sudo apt update` sonunda:
- `All packages are up to date.` görüldü.
- Bu, Docker kurulum adımlarının ve repo tarafının çalışır durumda olduğunu gösterir.

## 8) Kernel Upgrade Uyarısı (Pending Kernel Upgrade)

`apt upgrade` sonrası aşağıdaki türde bir uyarı gelebilir:
- Yeni kernel paketi kuruldu
- Sistem hâlâ eski kernel ile çalışıyor

Bu bir hata değildir. Yeni kernel'in aktif olması için yeniden başlatma gerekir.

Önerilen adım:

```bash
sudo reboot
```

Bağlantı yeniden geldikten sonra doğrula:

```bash
uname -r
```

Ne işe yarar:
- Güvenlik/kararlılık güncellemelerinin gerçekten aktif kernel üzerinde çalışmasını sağlar.

## 9) GitHub'dan Repo Çekme - HTTPS Hatası ve SSH Çözümü

HTTPS ile clone sırasında şu hata görülebilir:
- `Invalid username or token. Password authentication is not supported for Git operations.`

Anlamı:
- GitHub, kullanıcı şifresi ile git işlemlerini (clone/pull/push) kabul etmez.
- Çözüm: SSH key veya Personal Access Token kullanmaktır.

Bu kurulumda SSH key yöntemi kullanıldı.

### 9.1) Sunucuda SSH key üret

```bash
ssh-keygen -t ed25519 -C "your-email@example.com"
```

Not:
- `Enter file in which to save the key` sorusunda varsayılan yolu kullanmak için Enter yeterlidir.
- Passphrase zorunlu değildir; güvenlik için önerilir.

### 9.2) Key'i SSH agent'a ekle

```bash
eval "$(ssh-agent -s)"
ssh-add ~/.ssh/id_ed25519
```

Ne işe yarar:
- Passphrase kullanıyorsan sürekli değil, oturum başına bir kez girmen yeterli olur.

### 9.3) Public key'i GitHub hesabına ekle

```bash
cat ~/.ssh/id_ed25519.pub
```

Çıktıyı kopyalayıp GitHub > Settings > SSH and GPG keys bölümüne ekle.

### 9.4) İlk SSH bağlantı uyarısı

İlk bağlantıda şu soru normaldir:
- `The authenticity of host ... can't be established ... Are you sure you want to continue connecting?`

Doğru host'a bağlandığından eminsen `yes` yazılır.  
Bu işlem host anahtarını `known_hosts` dosyasına kaydeder.

### 9.5) Bağlantıyı test et

```bash
ssh -T git@github.com
```

`Hi <username>! You've successfully authenticated, but GitHub does not provide shell access.` mesajı başarıdır.

## 10) Sonraki Adımlar (Bu Dokümandan Sonra)

1. Sunucuda repoyu `factory-v3` branch'i ile klonla

```bash
git clone --branch factory-v3 --single-branch git@github.com:Lruquaf/ArtSense-Foundry.git "Fragmented Art"
cd "Fragmented Art"
```

Not: Repo daha önce klonlandıysa yeniden clone etmek yerine `git pull` kullan:

```bash
cd "Fragmented Art"
git checkout factory-v3
git pull origin factory-v3
```

2. Env dosyalarını (`infra/.env`, `apps/dashboard/.env`, `apps/worker/.env`) doldur
3. `infra/docker.sh prod` ile production build + up
4. Log ve health kontrolleri yap

## 10.1) İlk Aşama: Sadece PostgreSQL Servisini Ayağa Kaldırma

Canlıya geçişte tüm servisleri aynı anda kaldırmak yerine önce sadece veritabanını doğrulamak daha güvenli bir yaklaşımdır.
Bu aşamada amaç, PostgreSQL container'ının sağlıklı başladığını ve bağlantı kabul ettiğini görmek.

### Adım 1: `infra/.env` dosyasını oluştur

Repo kökünden:

```bash
cd infra
cp .env.example .env
nano .env
```

Bu aşamada minimum gerekli değer:

```env
POSTGRES_PASSWORD=guclu-bir-sifre
```

### Adım 2: Sadece `postgres` servisini başlat

```bash
docker compose -f docker-compose.yaml up -d postgres
```

Ne işe yarar:
- Sadece veritabanı servisini ayağa kaldırır.
- Dashboard/worker build süreçlerine girmeden önce temel altyapı doğrulanır.

### Adım 3: Servis durumunu kontrol et

```bash
docker compose -f docker-compose.yaml ps
```

Beklenen:
- `postgres` servisi `Up` görünmeli.

### Adım 4: Loglardan hazır olma durumunu doğrula

```bash
docker compose -f docker-compose.yaml logs -f postgres
```

Beklenen log ifadesi:
- `database system is ready to accept connections`

Not:
- Log takibinden çıkmak için `Ctrl + C` kullanılır (container çalışmaya devam eder).

### Adım 5: Sağlık kontrolü (container içinden)

```bash
docker compose -f docker-compose.yaml exec postgres pg_isready -U artsense -d artsense_dev
```

Beklenen çıktı:
- `accepting connections`

İsteğe bağlı SQL testi:

```bash
docker compose -f docker-compose.yaml exec postgres psql -U artsense -d artsense_dev -c "SELECT now();"
```

### Önemli Not (Prod Compose Davranışı)

`docker-compose.yaml` içinde PostgreSQL portu host'a public olarak açılmaz.
Bu bilinçli bir güvenlik tercihidir; doğrulama `docker compose exec` üzerinden yapılmalıdır.

## 10.2) İkinci Aşama: Worker (Backend) Servisini Ayağa Kaldırma

PostgreSQL doğrulandıktan sonra sıradaki adım worker servisidir.
Bu adımda en kritik konu, env değişkenlerinin hangi dosyadan geldiğini doğru anlamaktır.

### Adım 1: Worker env dosyasını hazırla

```bash
cd "Fragmented Art"
cp apps/worker/.env.example apps/worker/.env
nano apps/worker/.env
```

Minimum kritik değişkenler:
- `THIRDWEB_CLIENT_ID`
- `ALCHEMY_API_KEY`
- `CORS_ORIGIN`
- `ALCHEMY_FACTORY_WEBHOOK_SIGNING_KEY`
- `ALCHEMY_ARTSENSE_WEBHOOK_SIGNING_KEY`
- `ALCHEMY_ARTSENSE_V1_WEBHOOK_SIGNING_KEY`

### Adım 2: Compose env önceliğini bil (çok önemli)

`infra/docker-compose.yaml` içinde worker için iki kaynak vardır:
- `env_file: ../apps/worker/.env`
- `environment:` bloğu (`JWT_SECRET=${JWT_SECRET}`, `DATABASE_URL=...${POSTGRES_PASSWORD}...`)

Bu nedenle `JWT_SECRET` gibi değerler pratikte `infra/.env` dosyasından interpolate edilerek container'a geçer ve
`apps/worker/.env` içindeki aynı anahtarı override edebilir.

### Adım 3: Worker'ı başlat

```bash
cd infra
docker compose -f docker-compose.yaml up -d worker
docker compose -f docker-compose.yaml logs -f worker
```

### Adım 4: JWT_SECRET hatası alınırsa hızlı teşhis

Örnek hata:
- `JWT_SECRET — Minimum 32 karakter gerekli (mevcut: 31 karakter)`

Bu durumda önce `infra/.env` içindeki değeri düzelt:

```bash
cd "Fragmented Art/infra"
nano .env
```

Yeni güçlü değer üret:

```bash
openssl rand -hex 64
```

Not:
- Değer tek satır olmalı
- Baştaki/sondaki boşluklar uzunluk kontrolünü bozabilir

Worker içinde gerçekten gelen uzunluğu doğrulama:

```bash
docker compose -f docker-compose.yaml exec worker sh -lc 'node -e "console.log((process.env.JWT_SECRET||\"\").trim().length)"'
```

### Adım 5: Container yeniden oluştur

```bash
docker compose -f docker-compose.yaml up -d --force-recreate worker
docker compose -f docker-compose.yaml logs -f worker
```

## 10.3) Worker Başladı Ama Prisma Tabloları Yoksa (P2021)

Worker loglarında aşağıdaki türde hatalar görülürse:
- `The table public.admin_wallets does not exist`
- `The table public.known_contracts does not exist`
- `The table public.alerts does not exist`

Bu, veritabanı migration'larının henüz uygulanmadığını gösterir.

### Kontrol

```bash
cd "Fragmented Art/infra"
docker compose -f docker-compose.yaml exec postgres sh -lc 'psql -U artsense -d artsense_dev -c "\dt public.*"'
```

`Did not find any relations.` görüyorsan migration gereklidir.

### Çözüm (schema sync / migration uygulama)

Geliştirme worker image'ı ile schema sync çalıştırılabilir:

```bash
cd "Fragmented Art"
docker build -t artsense-worker-migrate -f apps/worker/Dockerfile.dev .

POSTGRES_PASSWORD_VALUE="$(awk -F= '/^POSTGRES_PASSWORD=/{print $2; exit}' infra/.env)"

docker run --rm \
  --network artsense-infra_default \
  -v "$PWD":/repo -w /repo \
  -e "DATABASE_URL=postgresql://artsense:${POSTGRES_PASSWORD_VALUE}@postgres:5432/artsense_dev?sslmode=disable" \
  artsense-worker-migrate \
  sh -lc "npm -w @fragmented-art/db run db:push -- --accept-data-loss"
```

Sonrasında worker'ı yeniden başlat:

```bash
cd "Fragmented Art/infra"
docker compose -f docker-compose.yaml up -d --force-recreate worker
docker compose -f docker-compose.yaml logs -f worker
```

## 10.4) Üçüncü Aşama: Dashboard (Frontend) Servisini Ayağa Kaldırma

DB ve worker sağlıklı çalıştıktan sonra dashboard servisi eklenir.
Bu aşamada en önemli konu, dashboard için hem build-time (`NEXT_PUBLIC_*`) hem runtime (server-side) env'lerin doğru verilmesidir.

### Adım 1: Dashboard env dosyasını hazırla

```bash
cd "Fragmented Art"
cp apps/dashboard/.env.example apps/dashboard/.env
nano apps/dashboard/.env
```

Minimum kritik değişkenler:
- `NEXT_PUBLIC_THIRDWEB_CLIENT_ID`
- `NEXT_PUBLIC_ALCHEMY_API_KEY`
- `NEXT_PUBLIC_API_URL`
- `NEXT_PUBLIC_APP_URL`
- `NEXT_PUBLIC_SAFE_ADDRESS`
- `JWT_SECRET` (worker ile aynı olmalı)
- `WORKER_API_URL=http://worker:3000`
- `DATABASE_URL=postgresql://artsense:<POSTGRES_PASSWORD>@postgres:5432/artsense_dev?sslmode=disable`
- `SAFE_API_KEY`

Not:
- `NEXT_PUBLIC_*` değişkenleri build sırasında frontend bundle'a gömülür.
- `JWT_SECRET`, `SAFE_API_KEY`, `WORKER_API_URL`, `DATABASE_URL` server-side amaçlıdır.

### Adım 2: `apps/dashboard/.env` dosyasının varlığını doğrula

```bash
cd "Fragmented Art"
ls -la apps/dashboard/.env
```

Bu dosya yoksa compose komutları env parse aşamasında hata verir.

### Adım 3: Dashboard image build

```bash
cd "Fragmented Art/infra"
docker compose -f docker-compose.yaml build --no-cache dashboard
```

### Adım 4: Dashboard servisini başlat

```bash
docker compose -f docker-compose.yaml up -d dashboard
docker compose -f docker-compose.yaml logs -f dashboard
```

### Adım 5: Servis durumunu toplu kontrol et

```bash
docker compose -f docker-compose.yaml ps
```

Beklenen:
- `artsense-infra-postgres` → Up
- `artsense-infra-worker` → Up
- `artsense-infra-dashboard` → Up

### Adım 6: İlk erişim testi

```bash
curl -I http://localhost:5173
```

HTTP 200/30x benzeri yanıt dashboard'un ayağa kalktığını gösterir.

## 11) Terminal Üzerinden Pratik Env Yönetimi (Yeni Standart: `.env`)

Bu kurulumda karışıklığı azaltmak için `apps/*/.env.local` yerine `apps/*/.env` kullanılır.
Docker compose dosyaları buna göre güncellenmiştir.

### 11.1) Dosyaları örneklerden üret

```bash
cd "Fragmented Art"
cp infra/.env.example infra/.env
cp apps/dashboard/.env.example apps/dashboard/.env
cp apps/worker/.env.example apps/worker/.env
```

### 11.2) Terminalde düzenleme yöntemleri

En basit yöntem (`nano`):

```bash
nano infra/.env
nano apps/dashboard/.env
nano apps/worker/.env
```

`nano` kısa tuşlar:
- Kaydet: `Ctrl + O`, Enter
- Çıkış: `Ctrl + X`

### 11.3) Hızlı değer yazma (tek satır ekleme/güncelleme)

```bash
echo 'JWT_SECRET=replace-with-strong-secret' >> infra/.env
echo 'POSTGRES_PASSWORD=replace-with-strong-password' >> infra/.env
```

Not: Aynı anahtar dosyada birden fazla kez varsa son satır geçerli olur. Temiz dosya düzeni için tekrar eden satırları kaldır.

---

Bu dosya "ilk kurulum referansı"dır. Yeni sunucu açıldığında aynı adımlar tekrar uygulanabilir.
