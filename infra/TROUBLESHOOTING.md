# Sorun Giderme Rehberi

## Worker: "invalid address" Hatası

### Sorun
```
Error: getContract validation error - invalid address:
```

### Çözüm

1. **LatestDeployment.json kontrolü:**
   ```bash
   # Container içinde kontrol et
   docker exec -it artsense-infra-worker-dev ls -la /repo/foundry/LatestDeployment.json
   ```

2. **Worker'ı yeniden başlat:**
   ```bash
   cd infra
   ./docker.sh restart worker
   ```

3. **Logları kontrol et:**
   ```bash
   ./docker.sh logs worker
   ```
   
   Şu mesajı görmelisiniz:
   ```
   ✅ LatestDeployment.json bulundu
   [worker] Using contract address: 0xf99c22f345f4ac786639bd5ef9ed3a4113a8b373
   ```

4. **Eğer hala sorun varsa:**
   ```bash
   # Temiz başlangıç
   ./docker.sh clean
   ./docker.sh dev
   ```

## Prisma Client Hatası

### Sorun
```
Error: @prisma/client did not initialize yet. Please run "prisma generate"
```

### Çözüm

```bash
# Container içinde Prisma generate çalıştır
docker exec -it artsense-infra-worker-dev npm -w @fragmented-art/worker run db:generate

# Veya worker'ı yeniden başlat (otomatik generate eder)
./docker.sh restart worker
```

## Port Çakışması

### Sorun
```
Error: bind: address already in use
```

### Çözüm

```bash
# Çalışan servisleri kontrol et
./docker.sh status

# Durdur ve yeniden başlat
./docker.sh stop
./docker.sh dev
```

## LatestDeployment.json Bulunamadı

### Sorun
```
❌ ERROR: foundry/LatestDeployment.json bulunamadı!
```

### Çözüm

1. **Dosyanın var olduğundan emin ol:**
   ```bash
   ls -la foundry/LatestDeployment.json
   ```

2. **Volume mount kontrolü:**
   ```bash
   # docker-compose.dev.yaml'da volume mount kontrolü
   volumes:
     - ../:/repo
   ```

3. **Worker'ı yeniden başlat:**
   ```bash
   ./docker.sh restart worker
   ```

## Build Hataları

### Sorun
TypeScript veya build hataları

### Çözüm

```bash
# Pre-build check çalıştır
cd ..
npm run pre-build-check

# Temiz build
cd infra
./docker.sh clean
./docker.sh prod
```
