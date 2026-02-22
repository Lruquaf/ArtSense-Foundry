# LatestDeployment.json güncelleme

## Ne yapar?

`update-latest-deployment.js` script'i, Foundry broadcast çıktılarını (`broadcast/<DeployScript>/<chainId>/run-latest.json`) ve derlenmiş artifact'ları (`out/...`) okuyup `LatestDeployment.json` dosyasını üretir.

## LatestDeployment.json yapısı

- **sepolia**, **mainnet**, **anvil**: Ağ adı (anahtar).
- Her ağda:
  - `chainId`: 11155111 (Sepolia), 1 (Mainnet), 31337 (Anvil).
  - `ArtSenseV2`: `{ "address": "0x...", "abi": [...] }` veya o ağda deploy yoksa `null`.
  - `USDCMock`: Aynı şekilde adres + ABI veya `null`.

Örnek:

```json
{
  "sepolia": {
    "chainId": 11155111,
    "ArtSenseV2": { "address": "0x...", "abi": [...] },
    "USDCMock": { "address": "0x...", "abi": [...] }
  },
  "mainnet": {
    "chainId": 1,
    "ArtSenseV2": null,
    "USDCMock": null
  },
  "anvil": {
    "chainId": 31337,
    "ArtSenseV2": null,
    "USDCMock": null
  }
}
```

## Ne zaman güncellenir?

1. **Otomatik**: `make deploy` veya `make deploy-usdc-mock` çalıştırdığında deploy sonrası script otomatik koşar; `LatestDeployment.json` güncellenir.
2. **Manuel**: `make update-latest-deployment` veya `node scripts/update-latest-deployment.js` (foundry/ dizininden).

## Gereksinimler

- `forge build` yapılmış olmalı (ABI'lar `out/` altında).
- Adresler için ilgili ağda en az bir kez deploy yapılmış olmalı; yoksa o ağda ilgili kontrat `null` kalır.
