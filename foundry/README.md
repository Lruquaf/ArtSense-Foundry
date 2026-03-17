# ArtSenseV3 – NFT Satış, İade ve Envanter Yönetim Protokolü

## Genel Bakış

ArtSenseV3, ERC721A tabanlı bir NFT satış protokolüdür. Protokol; iki kademeli fiyatlandırma (preSale / openSale), zaman sınırlı iade (refund) mekanizması ve iade edilen NFT'lerin yakılmak yerine sözleşme envanterinde tutulup tekrar satılması prensibi üzerine kuruludur.

Bu yapı sayesinde:
- Kullanıcılar, belirlenen süre boyunca satın aldıkları NFT'leri iade edebilir.
- Proje, iade edilen NFT'leri tekrar satışa sunarak arzı verimli şekilde yönetir.
- Satış, iade ve nihai ödeme (proceeds) süreçleri hem **on-chain (Web3)** hem de **off-chain (Web2)** akışlara uyumlu şekilde izlenebilir.

---

## Access Control (Rol Tabanlı Yetkilendirme)

ArtSenseV3, OpenZeppelin `AccessControl` kullanır. Tek bir "owner" yerine iki rol tanımlıdır:

- **DEFAULT_ADMIN_ROLE**: Kritik yönetim fonksiyonları
  - `withdraw`, `deposit`, `setPaymentToken`, `setDueDate`, `setAuctionProceeds`, `unpause`
  - Genellikle Safe multisig adresine verilir

- **OPERATOR_ROLE**: Operasyonel fonksiyonlar
  - `ownerMint`, `purchaseForWeb2User`, `refundForWeb2User`, `payProceeds`
  - `setSaleEnabled`, `setMaxPerWallet`, `setTokenURIs`, `setBaseContractURI`, `pause`
  - Genellikle operasyonel EOA'lara verilir

Rol yönetimi `grantRole` / `revokeRole` ile `DEFAULT_ADMIN_ROLE` sahibi tarafından yapılır.

---

## Factory & InitParams

Yeni ArtSenseV3 koleksiyonları **ArtSenseFactory** üzerinden deploy edilir:

- `ArtSenseFactory.createArtSense(ArtSenseV3.InitParams)` fonksiyonu tek çağrıda yeni kontrat oluşturur.
- **InitParams** struct'ı tüm kurulum parametrelerini içerir:
  - **Metadata**: `name`, `symbol`, `baseTokenURI`, `finalTokenURI`, `contractURI`
  - **Roles**: `multisigAdmin`, `operators[]`
  - **Payment / Supply**: `paymentToken`, `maxSupply`, `reserveSupply`, `publicSupply`
  - **Timing / Refund**: `dueDate`, `refundFeeBps`
  - **Limits / Tranches**: `maxPerWallet`, `preSaleQty`, `openSaleQty`, `preSalePrice`, `openSalePrice`

---

## Temel Kavramlar

### NFT Arz Yapısı

Toplam arz üç ana bileşenden oluşur:

- **MAX_SUPPLY**: Koleksiyonun toplam token limiti
- **RESERVE_SUPPLY**: OPERATOR_ROLE sahibi tarafından mint edilebilecek rezerv tokenlar
- **PUBLIC_SUPPLY**: Public satış için ayrılan tokenlar

> `MAX_SUPPLY = RESERVE_SUPPLY + PUBLIC_SUPPLY`  
> Bu ilişki sözleşme seviyesinde garanti altına alınır.

---

## Satış Modeli

### İki Kademeli (Tranche) Fiyatlandırma

Public satış iki aşamalıdır:

1. **preSale**
   - İlk `preSaleQuantity` adet token
   - `preSalePrice` fiyatından satılır

2. **openSale**
   - Kalan public arz
   - `openSalePrice` fiyatından satılır

Hangi fiyatın geçerli olduğu, public olarak mint edilmiş toplam token sayısına göre otomatik belirlenir.

---

## Envanter (Refunded Token) Mantığı

Protokolde iade edilen NFT'ler **yakılmaz**. Bunun yerine:

- NFT, sözleşmenin adresine transfer edilir
- `refundedTokens` listesine eklenir
- Daha sonraki satın alma işlemlerinde:
  - Önce bu envanterdeki NFT'ler satılır
  - Envanter yetmezse yeni NFT mint edilir

Envanter satışları **LIFO (Last In – First Out)** mantığıyla yapılır.

> Önemli: Envanterden yapılan satışlar public mint sayacını artırmaz.  
> Tranche ilerlemesi yalnızca **yeni mint** ile olur.

---

## Satın Alma Akışları

### Web3 (On-chain) Satın Alma

- Kullanıcı `purchase` fonksiyonunu çağırır
- Ödeme ERC20 (ör. USDC) ile on-chain yapılır
- Token fiyatı ve ödeme bilgisi sözleşmede kaydedilir
- Event'lerde işlem `ONCHAIN` olarak işaretlenir

### Web2 (Off-chain) Satın Alma

- Ödeme zincir dışında alınır
- OPERATOR_ROLE sahibi, kullanıcı adına mint/satış işlemini başlatır (`purchaseForWeb2User`)
- Ödeme on-chain yapılmaz
- Tokenın satış fiyatı yine sözleşmede kaydedilir
- Event'lerde işlem `OFFCHAIN` olarak işaretlenir

Bu yapı sayesinde Web2 ve Web3 satışlar aynı muhasebe ve iade kurallarına tabi olur.

---

## Refund (İade) Mekanizması

### Refund Süresi

Refund işlemleri yalnızca `dueDate` zamanına kadar mümkündür.  
`dueDate` sonrasında:

- Satış kapanır
- Refund kapanır
- Proceeds dönemi başlar

### Refund Koşulları

Bir NFT'nin iade edilebilir olması için:

- Token daha önce satılmış olmalıdır
- Token için kayıtlı bir `salePrice` bulunmalıdır
- Token daha önce refund edilmemiş olmalıdır

OPERATOR_ROLE sahibi tarafından mint edilen (reserve) tokenlar otomatik olarak refund kapsamı dışındadır.

### Refund İşleyişi

- Kullanıcı tokenını sözleşmeye iade eder
- İade bedeli, tokenın son satış fiyatına göre hesaplanır
- `refundFeeBps` oranında kesinti uygulanır
- Kalan tutar kullanıcıya ödenir (on-chain veya off-chain)
- Token envantere eklenir

---

## Transfer Kısıtları

Protokol tasarımı gereği:

- Kullanıcılar arası serbest NFT transferi hedeflenmez
- Kullanıcıların token transfer edebildiği tek senaryo refund akışıdır
- Refund dışında kullanıcı transferleri engellenir
- Proceeds işlenmiş tokenlar transfer edilemez

Bu kurallar, sözleşme içi transfer kontrolleri ile enforce edilir.

---

## Proceeds (Nihai Ödeme) Mekanizması

`dueDate` sonrasında OPERATOR_ROLE sahibi:

- Token başına sabit bir nihai ödeme tutarı (`auctionProceedsPerToken`) belirlenir (DEFAULT_ADMIN_ROLE)
- Her token için proceeds işlemi başlatabilir (`payProceeds`)

Proceeds iki şekilde işlenebilir:

- **On-chain**: ERC20 ile doğrudan ödeme yapılır
- **Off-chain**: Ödeme zincir dışında yapılır, sözleşmede işaretlenir

Bir token için proceeds yalnızca **bir kez** işlenebilir.

Proceeds işlenen tokenların metadata URI'ı otomatik olarak **final URI**'a yönlendirilir.

---

## Ödeme Tokenı

- Protokol ERC20 tabanlı bir ödeme tokenı kullanır
- Tokenın 6 decimal olması beklenir (USDC / USDT uyumlu)
- DEFAULT_ADMIN_ROLE sahibi, ödeme tokenını değiştirebilir (`setPaymentToken`)
- Decimal kontrolü sözleşme seviyesinde yapılır

---

## Yönetim Yetkileri

### DEFAULT_ADMIN_ROLE

- `withdraw`, `deposit`
- `setPaymentToken`, `setDueDate`, `setAuctionProceeds`
- `unpause`

### OPERATOR_ROLE

- Satış açma / kapama (`setSaleEnabled`)
- Reserve mint (`ownerMint`)
- Fiyat ve tranche ayarları (`setSalePrices`, `setSaleQuantities`)
- Refund parametreleri (`setRefundParams`)
- `maxPerWallet`, wallet limit exclusion
- `setTokenURIs`, `setBaseContractURI`
- `pause`
- `purchaseForWeb2User`, `refundForWeb2User`, `payProceeds`

> **withdraw**: Zaman kısıtı yoktur; DEFAULT_ADMIN_ROLE sahibi her an çekim yapabilir. Refund döneminde bakiye çekilirse refund talepleri yetersiz bakiye nedeniyle başarısız olabilir; bu risk yönetim sorumluluğundadır.

---

## Metadata Yönetimi

- `baseTokenURI` ve `finalTokenURI` InitParams ile deploy anında set edilir; `setTokenURIs` ile güncellenebilir
- `contractURI` InitParams ile deploy anında set edilir; `setBaseContractURI` ile güncellenebilir
- Proceeds sonrası tokenlar final URI'a geçer
- Metadata URI güncellemeleri `TokenURIsUpdated` ve `ContractURIUpdated` event'leri ile bildirilir

---

## View Helpers

- **`getTokenDetails(tokenId)`**: Tek çağrıda `salePrice`, `proceedStatus`, `tokenURI`, `owner` döndürür. Frontend ve indexer için önerilen sorgu yöntemidir.
- **`tokenURI(tokenId)`**: ERC721 standardına uygun metadata URI döndürür.
- Token state bilgisi (`tokenInfo` mapping) private'dır; dış erişim için `getTokenDetails` kullanılır.

---

## Hedef Kitle

Bu protokol:

- NFT projeleri
- Sanat ve koleksiyon platformları
- Web2 + Web3 hibrit satış yapan ekipler
- Refund opsiyonu sunmak isteyen projeler

için tasarlanmıştır.

---

## Sonuç

ArtSenseV3, klasik NFT satış sözleşmelerinin ötesine geçerek:

- Rol tabanlı access control (DEFAULT_ADMIN_ROLE / OPERATOR_ROLE)
- Kullanıcı dostu iade mekanizması
- Verimli arz ve envanter yönetimi
- On-chain ve off-chain satış uyumu
- Net zaman bazlı süreçler
- Factory ve InitParams ile modüler deploy

sunan, modüler ve genişletilebilir bir satış protokolüdür.

---

## 🔐 Security, Disclosure & Contact Information

### Security Contact

If you discover a security vulnerability, unexpected behavior, or potential exploit in the ArtSenseV3 protocol, **please report it responsibly**.

**Security Contact Email:**  
📧 `security@artsense.xyz`

- This address is actively monitored by the ArtSense core team.
- Please **do not disclose vulnerabilities publicly** before contacting us.
- We aim to acknowledge security reports within **48 hours**.
- This contact address also serves as the official channel for **bug bounty–related communications**.

---

### 🐞 Bug Bounty & Responsible Disclosure

ArtSenseV3 welcomes responsible disclosure from security researchers and auditors.

Please report issues related to (but not limited to):

- Smart contract vulnerabilities
- Economic or incentive exploits
- Access control or authorization flaws
- Refund, inventory, or proceeds manipulation
- Denial-of-service or griefing vectors

When submitting a report, please include:
- A clear description of the issue
- Affected contract(s) and function(s)
- Steps to reproduce (proof-of-concept if available)
- Potential impact assessment

> Bug bounty rewards (if applicable) are evaluated on a **case-by-case basis**, depending on severity, impact, and reproducibility.

---

### 📬 General Contact

For non-security-related inquiries (integrations, partnerships, documentation questions):

📧 `contact@artsense.xyz`

---

### 🚀 Deployed Contracts

Below are the official deployment addresses of the ArtSenseV3 protocol.

> ⚠️ Always verify contract addresses from this repository before interacting.

#### Mainnet
| Contract            | Address |
| ------------------- | ------- |
| ArtSenseV3          | `0x...` |
| ArtSenseFactory     | `0x...` |

#### Testnets
| Network | Contract            | Address |
| ------- | ------------------- | ------- |
| Sepolia | ArtSenseV3          | `0x...` |
| Sepolia | ArtSenseFactory     | `0x...` |

Additional deployments will be added as the protocol expands to new networks.

---
