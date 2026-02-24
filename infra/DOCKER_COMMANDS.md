# Docker Komutları - Doğru Kullanım

## ⚠️ ÖNEMLİ: Doğru Dizin

Docker komutlarını çalıştırmadan önce **infra** dizinine gidin:

```bash
cd "/Users/yavuzselim/Desktop/Dashone/Fragmented Art/infra"
```

## 🚀 Temel Komutlar

### Container'ları Başlatma

```bash
# Build ve başlat
docker-compose up --build -d

# Sadece başlat (build olmadan)
docker-compose up -d
```

### Container'ları Durdurma

```bash
# Durdur ve kaldır
docker-compose down

# Sadece durdur (container'ları kaldırma)
docker-compose stop
```

### Container'ları Rebuild Etme

```bash
# Cache olmadan rebuild
docker-compose build --no-cache

# Rebuild ve başlat
docker-compose build --no-cache && docker-compose up -d
```

### Log'ları Görüntüleme

```bash
# Tüm servislerin log'ları
docker-compose logs -f

# Sadece dashboard
docker-compose logs -f dashboard

# Sadece worker
docker-compose logs -f worker
```

### Container Durumunu Kontrol Etme

```bash
# Çalışan container'ları listele
docker-compose ps

# Tüm container'ları listele
docker-compose ps -a
```

## 🔧 Özel Senaryolar

### Sadece Dashboard'u Rebuild Etme

```bash
docker-compose build --no-cache dashboard
docker-compose up -d dashboard
```

### Container'ı Yeniden Başlatma (Restart)

```bash
# Dashboard'u restart et
docker-compose restart dashboard

# Tüm servisleri restart et
docker-compose restart
```

### Environment Variable Değişikliği Sonrası

```bash
# .env.local dosyasını güncelledikten sonra
docker-compose restart dashboard
```

## 🧹 Temizleme

### Container'ları ve Volume'ları Temizleme

```bash
# Container'ları durdur ve kaldır
docker-compose down

# Volume'ları da kaldır (dikkatli!)
docker-compose down -v
```

### Image'ları Temizleme

```bash
# Kullanılmayan image'ları temizle
docker image prune -f

# Tüm image'ları temizle (dikkatli!)
docker image prune -a -f
```

## 📝 Örnek Workflow

### İlk Kurulum

```bash
cd "/Users/yavuzselim/Desktop/Dashone/Fragmented Art/infra"
docker-compose build --no-cache
docker-compose up -d
docker-compose logs -f dashboard
```

### Kod Değişikliği Sonrası

```bash
cd "/Users/yavuzselim/Desktop/Dashone/Fragmented Art/infra"
docker-compose build --no-cache dashboard
docker-compose up -d dashboard
docker-compose logs -f dashboard
```

### Environment Variable Değişikliği Sonrası

```bash
cd "/Users/yavuzselim/Desktop/Dashone/Fragmented Art/infra"
docker-compose restart dashboard
docker-compose logs -f dashboard
```

## 🧼 Tüm Docker'ı temizleyip dev ortamını sıfırdan başlatma (docker.sh)

**infra** dizininden `docker.sh` kullan:

```bash
cd "/Users/yavuzselim/Desktop/Dashone/Fragmented Art/infra"
```

### Adım 1: Tam temizlik (container + image + volume; veritabanı silinir)

```bash
./docker.sh clean-all
```

Script `yes` yazmanı isteyecek; onayladıktan sonra tüm container, image ve volume’lar silinir.

### Adım 2: Dev ortamını sıfırdan başlat

```bash
./docker.sh dev
```

Bu komut dev image’larını build eder ve `docker-compose.dev.yaml` ile servisleri ayağa kaldırır. Worker container ilk açılışta entrypoint içinde **db push** çalıştırır; Postgres yeni volume ile açıldığı için tablolar bu aşamada oluşur.

### Tek satırda (onayı atlamak istemiyorsan)

```bash
cd "/Users/yavuzselim/Desktop/Dashone/Fragmented Art/infra"
./docker.sh clean-all
# "yes" yazıp Enter
./docker.sh dev
```

### Sadece temizlik (volume’ları silmeden)

Veritabanını koruyup sadece container/image temizlemek için:

```bash
./docker.sh clean
./docker.sh dev
```

---

## ⚡ Özet: docker.sh komutları

| Komut | Açıklama |
|-------|----------|
| `./docker.sh dev` | Dev ortamını başlat (build + up -d) |
| `./docker.sh stop` | Tüm servisleri durdur |
| `./docker.sh clean` | Durdur + container/image sil (volume kalır) |
| `./docker.sh clean-all` | Durdur + container/image/volume sil (DB silinir, `yes` gerekir) |
| `./docker.sh rebuild` | Çalışan ortamı cache’siz rebuild + up -d |
| `./docker.sh logs` | Tüm loglar (servis adı verirsen sadece o servis) |
| `./docker.sh status` | Container durumları |
| `./docker.sh restart [servis]` | Tümünü veya bir servisi yeniden başlat |
