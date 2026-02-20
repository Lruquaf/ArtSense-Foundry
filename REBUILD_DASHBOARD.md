# Dashboard Rebuild Gereksinimi

## Sorun
Dashboard'da hala eski kontrat adresi (`0x...d0eb`) görünüyor ve stats cardlar eski kontratın verilerini gösteriyor.

## Çözüm
Dashboard container'ı eski build ile çalışıyor. Yeniden build edilmesi gerekiyor.

## Adımlar

1. **Dashboard'u yeniden build edin:**
   ```bash
   cd infra
   docker-compose build --no-cache dashboard
   docker-compose up -d dashboard
   ```

2. **Veya tüm servisleri yeniden build edin:**
   ```bash
   cd infra
   docker-compose build --no-cache
   docker-compose up -d
   ```

3. **Browser cache'ini temizleyin:**
   - Hard refresh: `Cmd+Shift+R` (Mac) veya `Ctrl+Shift+R` (Windows/Linux)
   - Veya browser'ın Developer Tools'unda "Disable cache" seçeneğini açın

## Kontrol

Build sonrası dashboard'da şu adres görünmeli:
- **Yeni kontrat adresi:** `0xf99c22f345f4ac786639bd5ef9ed3a4113a8b373`
- **Eski kontrat adresi (artık görünmemeli):** `0x9B05ebaa9Df2a6cB556639e6E56fA66c6448D0eb`

## Notlar

- `LatestDeployment.json` artık tek kaynak olarak kullanılıyor
- `NEXT_PUBLIC_CONTRACT_ADDRESS` env variable'ı kaldırıldı (yorum satırına alındı)
- Build-time'da `NEXT_PUBLIC_CONTRACT_ADDRESS` set edilmezse, `LatestDeployment.json` otomatik olarak kullanılır
