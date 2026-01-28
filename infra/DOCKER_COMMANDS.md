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

## ⚡ Hızlı Script

Otomatik script kullanmak için:

```bash
cd "/Users/yavuzselim/Desktop/Dashone/Fragmented Art/infra"
./CLEAN_AND_REBUILD.sh
```
