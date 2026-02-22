# update-latest-deployment.js

Foundry deploy sonrası `LatestDeployment.json` dosyasını günceller.

## Ne yapar?

- `broadcast/DeployArtSenseV2Optimized.s.sol/<chainId>/run-latest.json` ve
  `broadcast/DeployUSDCMock.s.sol/<chainId>/run-latest.json` dosyalarını okur.
- `out/ArtSenseV2Optimized.sol/ArtSenseV2.json` ve `out/USDCMock.sol/USDCMock.json` içindeki ABI'leri okur (önce `forge build` gerekir).
- Repo köküne `LatestDeployment.json` yazar.

## Çıktı formatı

- **networks**: Ağ bazlı (sepolia, anvil, mainnet) adres ve ABI.
- **address** / **abi**: Geriye dönük uyumluluk için tek ağlık özet (ilk bulunan ağ).

## Kullanım

```bash
# Makefile ile (deploy sonrası otomatik çalışır)
make update-latest-deployment

# Elle
node scripts/update-latest-deployment.js
```

Deploy sonrası `make deploy` veya `make deploy-usdc-mock` bu script'i otomatik çalıştırır; böylece `LatestDeployment.json` her zaman güncel kalır.
