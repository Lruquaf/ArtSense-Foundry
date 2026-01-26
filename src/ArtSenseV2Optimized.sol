// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/**
 * @title ArtSenseV2
 * @author Yavuz Selim Tunçer from Dashone Tech
 * @notice
 * ArtSenseV2; iki kademeli fiyatlandırma (preSale / openSale) ile NFT satışını yöneten, belirli bir tarihe kadar iade (refund)
 * imkanı sunan ve iade edilen NFT’leri sözleşme envanterinde tutup daha sonra yeniden satabilen bir ERC721A sözleşmesidir.
 *
 * @notice Genel işleyiş
 * - Satış aktif edildiğinde kullanıcılar NFT satın alabilir.
 * - Satış süresince (dueDate’e kadar) satın alınan NFT’ler iade edilebilir.
 * - İade edilen NFT’ler yakılmaz; sözleşmenin elinde “envanter” olarak tutulur.
 * - Daha sonraki alımlar sırasında, sistem önce bu envanterdeki iade NFT’leri satar; envanter yetmezse yeni NFT mint eder.
 *
 * @notice Fiyatlandırma (2 kademe)
 * - Satış iki kademeden oluşur:
 *   1) preSale: belirli bir adede kadar daha düşük (veya farklı) fiyat
 *   2) openSale: kalan arz için ikinci fiyat
 * - Hangi kademe fiyatının geçerli olduğu, public satışta mint edilen toplam adet ilerledikçe otomatik belirlenir.
 * - Envanterdeki iade NFT’ler de satıldıkları anda geçerli olan kademe fiyatından satılır.
 *
 * @notice Refund (iade) mantığı
 * - dueDate’e kadar kullanıcı, sahip olduğu tokenı sözleşmeye iade ederek ücretinin (kesinti sonrası) bir kısmını geri alabilir.
 * - İade bedeli, tokenın en son satış fiyatı üzerinden hesaplanır ve `refundFeeBps` oranında kesinti uygulanır.
 * - İade edilen token, tekrar iade edilebilir sayılmaz ve sözleşme envanterine eklenir.
 *
 * @notice Web3 ve Web2 satış/ödeme ayrımı
 * - ONCHAIN (Web3): Ödeme sözleşmeye `paymentToken` ile yapılır.
 * - OFFCHAIN (Web2): Ödeme zincir dışında alınır; buna rağmen tokenın satış fiyatı sözleşmede kayıt altına alınır.
 * - Olaylar (event) üzerinden her işlemin ONCHAIN/OFFCHAIN olarak hangi kanaldan ilerlediği izlenebilir.
 *
 * @notice Proceeds (nihai ödeme) akışı
 * - dueDate sonrasında owner, token başına sabit bir nihai ödeme tutarı belirleyebilir.
 * - Bu ödeme ister sözleşme üzerinden on-chain yapılır, ister off-chain ödendi olarak işaretlenir.
 * - Proceeds işlenen tokenlar için metadata URI’ı “final” URI’a yönlendirilir.
 *
 * @notice Önemli notlar
 * - Owner mint (rezerv) ile basılan tokenlar satış/refund kapsamına otomatik olarak girmez (satış fiyatı kaydı oluşmadığı için iade edilemez).
 * - Sözleşme durdurulabilir (pause) ve satış/refund gibi kullanıcı işlemleri geçici olarak kapatılabilir.
 */

import {ERC721A} from "erc721a/contracts/ERC721A.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

interface IERC20Decimals {
    function decimals() external view returns (uint8);
}

/// @title EIP-721 Metadata Update Extension
interface IERC4906 {
    /// @dev This event emits when the metadata of a token is changed.
    event MetadataUpdate(uint256 _tokenId);

    /// @dev This event emits when the metadata of a range of tokens is changed.
    event BatchMetadataUpdate(uint256 _fromTokenId, uint256 _toTokenId);
}

/**
 * @title FragmentedArt721A
 * Tranche bazlı mint, refund ve kontratta tutulan iade edilmiş NFT'lerin satışı için tasarlanmış ERC721A kontratı
 * @dev ERC721A'nin transferFrom mantığı kullanılır; refund akışı için kontrata transfer gereklidir.
 */
contract ArtSenseV2 is ERC721A, Ownable, Pausable, IERC4906 {
    using SafeERC20 for IERC20;

    /*//////////////////////////////////////////////////////////////
                                EVENTS
    //////////////////////////////////////////////////////////////*/
    // NOTE: isOnchainPayment true ise işlem onchain kanalından yapılmıştır. false ise offchain kanalından yapılmıştır.
    event OwnerMinted(address indexed to, uint256 quantity);
    event Purchased(address indexed buyer, uint256 amount, uint256 totalPaid, bool isOnchainPayment);
    event BoughtRefunded(address indexed buyer, uint256 amount, uint256 pricePerToken);
    event Minted(address indexed buyer, uint256 quantity, uint256 totalPaid);
    event Refunded(address indexed owner, uint256 tokenId, uint256 paidAmount, bool isOnchainPayment);
    event ProceedsPaid(address indexed user, uint256 indexed tokenId, uint256 amount, bool isOnchainPayment);
    event Withdraw(address indexed to, uint256 amount);
    event Deposit(address indexed from, uint256 amount);
    event SaleEnabledUpdated(bool indexed isEnabled);
    event MaxPerWalletUpdated(uint256 indexed newLimit);
    event WalletLimitExclusionUpdated(address indexed wallet, bool indexed isExcluded);
    event PaymentTokenUpdated(address indexed previousToken, address indexed newToken);
    event SaleQuantitiesUpdated(uint256 q1, uint256 q2);
    event SalePricesUpdated(uint256 p1, uint256 p2);
    event RefundParamsUpdated(uint96 indexed refundFeeBps);
    event DueDateUpdated(uint256 indexed previousDueDate, uint256 indexed newDueDate);
    event AuctionProceedsPerTokenUpdated(uint256 indexed previousAmount, uint256 indexed newAmount);
    event ContractURIUpdated(string newURI);

    /*//////////////////////////////////////////////////////////////
                        CUSTOM ERRORS
    //////////////////////////////////////////////////////////////*/
    error ArtSenseV2__ZeroAddress();
    error ArtSenseV2__InvalidPaymentTokenDecimals();
    error ArtSenseV2__MaxSupplyZero();
    error ArtSenseV2__SupplyMismatch();
    error ArtSenseV2__DueDateInPast();
    error ArtSenseV2__RefundFeeTooHigh();
    error ArtSenseV2__TierQuantityMismatch();
    error ArtSenseV2__ZeroQuantity();
    error ArtSenseV2__ReserveExceeded();
    error ArtSenseV2__SaleOff();
    error ArtSenseV2__WalletLimitExceeded();
    error ArtSenseV2__PublicSoldOut();
    error ArtSenseV2__RefundEnded();
    error ArtSenseV2__NotRefundable();
    error ArtSenseV2__InsufficientBalance();
    error ArtSenseV2__RefundOngoing();
    error ArtSenseV2__ProceedsNotAvailableYet();
    error ArtSenseV2__ProceedsNotSet();
    error ArtSenseV2__ProceedsAlreadyPaid();
    error ArtSenseV2__RefundTransferOnly();
    error ArtSenseV2__UntransferrableToken();

    /*//////////////////////////////////////////////////////////////
                        GLOBAL VARIABLES
    //////////////////////////////////////////////////////////////*/
    // --- Koleksiyon sayıları ---

    /// @notice Koleksiyonun toplam arz üst sınırı (reserve + public).
    uint256 public immutable MAX_SUPPLY;

    /// @notice Owner mint için ayrılmış rezerv arz.
    uint256 public immutable RESERVE_SUPPLY;

    /// @notice Public satış (kullanıcı alımı) için ayrılmış arz.
    uint256 public immutable PUBLIC_SUPPLY;

    /// @notice Basis points paydası (10_000 = %100).
    uint96 public constant BPS_DENOM = 10_000;

    // --- Ödeme tokeni (USDC gibi) ---

    /// @notice Satış/refund/proceeds ödemelerinde kullanılan ERC20 tokenı.
    IERC20 public paymentToken;

    /// @notice Ödeme tokenının decimals değeri.
    uint8 public constant TOKEN_DECIMALS = 6;

    // --- Tranche miktarları ---

    /// @notice İlk kademe (preSale) için ayrılan public miktar eşiği.
    uint256 public preSaleQuantity;

    /// @notice İkinci kademe (openSale) için ayrılan public miktar (preSale sonrası).
    uint256 public openSaleQuantity;

    // --- Tranche fiyatları ---

    /// @notice preSale kademe fiyatı (paymentToken cinsinden).
    uint256 public preSalePrice;

    /// @notice openSale kademe fiyatı (paymentToken cinsinden).
    uint256 public openSalePrice;

    // --- Satış durumu sayaçları ---

    /// @notice Satışın aktif olup olmadığını belirtir.
    bool public saleEnabled;

    /// @notice Public satış kapsamında “yeni mint edilen” toplam token adedi (refunded resale bu sayacı arttırmaz).
    uint256 public publicMinted;

    /// @notice Owner tarafından reserve’den mint edilen toplam adet.
    uint256 public reservedMinted;

    // --- Refund parametreleri ---

    /// @notice Satış ve refund için son zaman damgası; proceeds işlemleri için başlangıç eşiği.
    uint256 public dueDate;

    /// @notice Refund kesintisi (basis points).
    uint96 public refundFeeBps;

    // --- Cüzdan başına limit ---

    /// @notice Cüzdan başına maksimum sahip olunabilecek token sayısı.
    uint256 public maxPerWallet;

    /// @notice Cüzdan başına limitten muaf adresler.
    mapping(address wallet => bool isExcluded) public walletLimitExcludedAddresses;

    // --- Refunded envanter ---

    /// @notice Refund ile sözleşmeye dönen tokenId listesi (LIFO: son giren önce çıkar).
    uint256[] public refundedTokens;

    /// @dev Refund akışı sırasında transfer kısıtını gevşetmek için kullanılan iç bayrak.
    bool private refundInProgress;

    /// @notice Ödeme kanalını belirtir: NONE, ONCHAIN, OFFCHAIN.
    enum Channel {
        NONE,
        ONCHAIN,
        OFFCHAIN
    }

    // --- Metadata URI'ları ---

    /// @notice Contract-level metadata URI (OpenSea contractURI standardı için).
    string private _baseContractURI;

    /// @notice Proceeds işlenmemiş tokenlar için temel tokenURI.
    string private _baseTokenURI;

    /// @notice Proceeds işlenmiş tokenlar için nihai tokenURI.
    string private _finalTokenURI;

    /// @notice Token başına proceeds tutarı (paymentToken cinsinden).
    uint256 public auctionProceedsPerToken;

    /// @notice Token bazlı muhasebe ve durum bilgisi.
    /// @dev
    /// - `salePrice`: tokenın son satış fiyatı; 0 ise token refund kapsamı dışıdır veya refund edilmiştir.
    /// - `proceedStatus`: token için proceeds işlenip işlenmediği.
    struct TokenInfo {
        uint256 salePrice;
        bool proceedStatus;
    }

    /// @notice TokenId → TokenInfo eşlemesi.
    mapping(uint256 tokenId => TokenInfo info) public tokenInfo;

    /*//////////////////////////////////////////////////////////////
                            CONSTRUCTOR
    //////////////////////////////////////////////////////////////*/

    /// @notice ArtSenseV2 sözleşmesini kurar ve ilk yapılandırma parametrelerini set eder.
    /// @dev
    /// Bu kurulum sırasında aşağıdaki invariant’lar garanti altına alınır:
    /// - `paymentToken_` sıfır adres olamaz ve `decimals()` değeri `TOKEN_DECIMALS` (örn. 6) olmalıdır.
    /// - `maxSupply_` sıfır olamaz.
    /// - `reserveSupply_ + publicSupply_ == maxSupply_` olmalıdır.
    /// - `dueDate_` geçmişte (veya şimdi) olamaz; `dueDate` satış/refund bitişi ve proceeds başlangıç eşiğidir.
    /// - `refundFeeBps_ < BPS_DENOM` olmalıdır (>= %100 olamaz).
    /// - `preSaleQty_ + openSaleQty_ == publicSupply_` olmalıdır (public arz tranche’lara eksiksiz dağılmalıdır).
    ///
    /// Tranche mantığı:
    /// - `preSaleQuantity` ve `openSaleQuantity` toplamı `PUBLIC_SUPPLY`’yi oluşturur.
    /// - Fiyatlar `preSalePrice` ve `openSalePrice` olarak kaydedilir; ödeme birimi `paymentToken`’dır.
    ///
    /// @param name_ ERC721 koleksiyon adı.
    /// @param symbol_ ERC721 koleksiyon sembolü.
    /// @param paymentToken_ Satış/refund/proceeds süreçlerinde kullanılan ERC20 ödeme token adresi (örn. USDC).
    /// @param maxSupply_ Koleksiyon toplam arz üst sınırı (reserve + public).
    /// @param reserveSupply_ Sadece ownerMint için ayrılmış rezerv arz.
    /// @param publicSupply_ Kullanıcı satışları (purchase / purchaseForWeb2User) için ayrılmış arz.
    /// @param dueDate_ Satış ve refund için son zaman; proceeds işlemleri için başlangıç eşiği (timestamp).
    /// @param refundFeeBps_ Refund kesintisi (basis points). `BPS_DENOM=10_000` ise 100 = %1.
    /// @param maxPerWallet_ Cüzdan başına maksimum sahip olunabilecek token adedi (muaf adresler hariç).
    /// @param preSaleQty_ Pre-sale tranche’i için ayrılan public miktar.
    /// @param openSaleQty_ Open-sale tranche’i için ayrılan public miktar.
    /// @param preSalePrice_ Pre-sale tranche fiyatı (paymentToken cinsinden).
    /// @param openSalePrice_ Open-sale tranche fiyatı (paymentToken cinsinden).
    constructor(
        string memory name_,
        string memory symbol_,
        address paymentToken_,
        uint256 maxSupply_,
        uint256 reserveSupply_,
        uint256 publicSupply_,
        uint256 dueDate_,
        uint96 refundFeeBps_,
        uint256 maxPerWallet_,
        uint256 preSaleQty_,
        uint256 openSaleQty_,
        uint256 preSalePrice_,
        uint256 openSalePrice_
    ) ERC721A(name_, symbol_) Ownable(msg.sender) {
        if (paymentToken_ == address(0)) revert ArtSenseV2__ZeroAddress();
        paymentToken = IERC20(paymentToken_);
        uint8 paymentTokenDecimals = IERC20Decimals(paymentToken_).decimals();
        if (paymentTokenDecimals != TOKEN_DECIMALS) revert ArtSenseV2__InvalidPaymentTokenDecimals();

        if (maxSupply_ == 0) revert ArtSenseV2__MaxSupplyZero();
        if (reserveSupply_ + publicSupply_ != maxSupply_) revert ArtSenseV2__SupplyMismatch();
        MAX_SUPPLY = maxSupply_;
        RESERVE_SUPPLY = reserveSupply_;
        PUBLIC_SUPPLY = publicSupply_;

        if (dueDate_ <= block.timestamp) revert ArtSenseV2__DueDateInPast();
        dueDate = dueDate_;

        if (refundFeeBps_ >= BPS_DENOM) revert ArtSenseV2__RefundFeeTooHigh();
        refundFeeBps = refundFeeBps_;
        maxPerWallet = maxPerWallet_;

        if (preSaleQty_ + openSaleQty_ != publicSupply_) revert ArtSenseV2__TierQuantityMismatch();
        preSaleQuantity = preSaleQty_;
        openSaleQuantity = openSaleQty_;
        preSalePrice = preSalePrice_;
        openSalePrice = openSalePrice_;
    }

    /// @notice Owner’ın rezerv arzdan (reserve supply) toplu mint yapmasını sağlar.
    /// @dev
    /// - Bu fonksiyon yalnızca `onlyOwner` ile çağrılabilir.
    /// - Mint edilen tokenlar, public satış muhasebesine dahil edilmez (`publicMinted` artmaz).
    /// - Rezerv mint tokenlarının “refund kapsamına girmemesi” hedefleniyorsa,
    ///   bu tokenlar için `tokenInfo[tokenId].salePrice` kaydı tutulmamalıdır (default 0 kalır).
    /// - `reservedMinted + quantity` toplamı `RESERVE_SUPPLY`’yi aşamaz.
    ///
    /// @param to Mint edilen NFT’lerin gönderileceği alıcı adres.
    /// @param quantity Mint edilecek adet.
    function ownerMint(address to, uint256 quantity) external onlyOwner {
        if (quantity == 0) revert ArtSenseV2__ZeroQuantity();
        if (reservedMinted + quantity > RESERVE_SUPPLY) revert ArtSenseV2__ReserveExceeded();
        reservedMinted += quantity;
        _mint(to, quantity);
        emit OwnerMinted(to, quantity);
    }

    /*//////////////////////////////////////////////////////////////
                            PURCHASE FLOWS
    //////////////////////////////////////////////////////////////*/

    /// @notice Web3 kullanıcılarının on-chain ödeme ile NFT satın almasını sağlar.
    /// @dev
    /// Bu fonksiyon yalnızca `saleEnabled == true` ve `block.timestamp < dueDate` koşulları sağlanıyorsa çalışır.
    /// Akış şu şekildedir:
    /// 1. `_purchasePrechecks` ile temel geçerlilik kontrolleri yapılır.
    /// 2. `_fulfillPurchase` çağrılır ve:
    ///    - Önce sözleşme envanterindeki refund edilmiş tokenlar (LIFO) satılır.
    ///    - Gerekirse kalan miktar kadar yeni token mint edilir.
    ///    - Toplam ödenmesi gereken tutar hesaplanır.
    /// 3. Hesaplanan `totalCost`, `paymentToken` kullanılarak kullanıcıdan sözleşmeye transfer edilir.
    ///
    /// @param quantity Satın alınmak istenen toplam NFT adedi (refund + yeni mint toplamı).
    function purchase(uint256 quantity) external whenNotPaused {
        if (!saleEnabled) revert ArtSenseV2__SaleOff();
        _purchasePrechecks(_msgSender(), quantity);

        uint256 totalCost = _fulfillPurchase(_msgSender(), quantity, true);

        // ödeme sadece web3 akışında
        paymentToken.safeTransferFrom(_msgSender(), address(this), totalCost);
    }

    /// @notice Web2 (off-chain ödeme) kullanıcıları için satın alma kaydı oluşturur.
    /// @dev
    /// - Yalnızca `onlyOwner` tarafından çağrılabilir.
    /// - On-chain ödeme yapılmaz; ödeme zincir dışı varsayılır.
    /// - `_fulfillPurchase` çağrılırken `charge = false` kullanılır.
    /// - Mint edilen veya refund envanterinden verilen tokenlar için yine `tokenInfo.salePrice` kaydı tutulur.
    /// - Bu fonksiyon, backend / admin panel entegrasyonları için tasarlanmıştır.
    ///
    /// @param to NFT’lerin gönderileceği kullanıcı adresi.
    /// @param quantity Satın alınmak istenen toplam NFT adedi.
    function purchaseForWeb2User(address to, uint256 quantity) external onlyOwner {
        _purchasePrechecks(to, quantity);

        // charge = false → ödeme yok, sadece kayıt
        _fulfillPurchase(to, quantity, false);
    }

    /// @dev Satın alma işlemleri için ortak ön kontrolleri uygular.
    /// @notice Bu fonksiyon hem Web3 hem Web2 satın alma akışları tarafından kullanılır.
    ///
    /// Kontroller:
    /// - `to` adresi sıfır olamaz.
    /// - `quantity` sıfır olamaz.
    /// - `block.timestamp < dueDate` olmalıdır (satış süresi dolmamış olmalıdır).
    /// - `walletLimitExcludedAddresses[to] == false` ise,
    ///   `balanceOf(to) + quantity <= maxPerWallet` olmalıdır.
    ///
    /// @param to NFT’lerin gönderileceği adres.
    /// @param quantity Talep edilen NFT adedi.
    function _purchasePrechecks(address to, uint256 quantity) internal view {
        if (to == address(0)) revert ArtSenseV2__ZeroAddress();
        if (quantity == 0) revert ArtSenseV2__ZeroQuantity();
        if (!(block.timestamp < dueDate)) revert ArtSenseV2__SaleOff();
        if (!walletLimitExcludedAddresses[to]) {
            if (balanceOf(to) + quantity > maxPerWallet) revert ArtSenseV2__WalletLimitExceeded();
        }
    }

    /// @notice Satın alma işleminin çekirdeğini oluşturan fonksiyon.
    /// @dev
    /// Bu fonksiyon hem Web3 (on-chain) hem Web2 (off-chain) satın alma akışlarında kullanılır.
    ///
    /// Satın alma iki aşamada gerçekleşir:
    /// 1. **Refunded Token Satışı**
    ///    - Sözleşmenin elinde refund edilmiş token varsa, öncelikle bunlar satılır.
    ///    - LIFO (Last-In-First-Out) mantığı uygulanır.
    ///    - Fiyat, satış anındaki geçerli tranche fiyatıdır.
    /// 2. **Yeni Mint**
    ///    - Gerekirse kalan miktar kadar yeni token mint edilir.
    ///    - Mint edilen tokenlar tranche ilerlemesine göre fiyatlandırılır.
    ///    - `publicMinted` yalnızca yeni mint edilen miktar kadar artırılır.
    ///
    /// `charge` parametresi:
    /// - `true`  → Toplam maliyet hesaplanır ve döndürülür (Web3 akışı).
    /// - `false` → Ödeme yapılmaz; ancak fiyat ve satış bilgileri zincir üzerinde kaydedilir (Web2 akışı).
    ///
    /// @param to NFT’lerin gönderileceği adres.
    /// @param quantity Talep edilen toplam NFT adedi.
    /// @param charge On-chain ödeme yapılıp yapılmayacağını belirler.
    /// @return totalCost Hesaplanan toplam maliyet (paymentToken cinsinden).
    function _fulfillPurchase(address to, uint256 quantity, bool charge) internal returns (uint256 totalCost) {
        uint256 refundedCount = refundedTokens.length;
        uint256 fromRefunded = refundedCount < quantity ? refundedCount : quantity;
        uint256 fromMint = quantity - fromRefunded;

        // Sadece yeni mint için supply kontrolü
        if (publicMinted + fromMint > PUBLIC_SUPPLY) revert ArtSenseV2__PublicSoldOut();

        /* ---------------------------------------------------------- */
        /* 1. REFUNDED TOKEN SATIŞI                                    */
        /* ---------------------------------------------------------- */
        if (fromRefunded > 0) {
            // purchase() ile birebir aynı mantık:
            // refunded tokenlar, o anki tranche fiyatından satılır
            (uint256 pricePerToken,) = _currentTrancheInfo(publicMinted, 1);

            totalCost += pricePerToken * fromRefunded;

            for (uint256 i = 0; i < fromRefunded; i++) {
                uint256 tokenId = refundedTokens[refundedTokens.length - 1];
                refundedTokens.pop();

                // refund / future proceeds için fiyat kaydı
                tokenInfo[tokenId].salePrice = pricePerToken;

                _approve(_msgSender(), tokenId);
                transferFrom(address(this), to, tokenId);
            }
            emit BoughtRefunded(to, fromRefunded, pricePerToken);
        }

        /* ---------------------------------------------------------- */
        /* 2. NORMAL MINT                                             */
        /* ---------------------------------------------------------- */
        if (fromMint > 0) {
            uint256 mintCost = computeTotalPrice(publicMinted, fromMint);

            totalCost += mintCost;

            uint256 startTokenId = _nextTokenId();
            _mint(to, fromMint);

            // tranche tranche ilerleyerek her tokenId için fiyat yaz
            uint256 remaining = fromMint;
            uint256 cursorPublic = publicMinted;
            uint256 tokenId = startTokenId;

            while (remaining > 0) {
                (uint256 tranchePrice, uint256 canTake) = _currentTrancheInfo(cursorPublic, remaining);

                for (uint256 i = 0; i < canTake; i++) {
                    tokenInfo[tokenId].salePrice = tranchePrice;
                    tokenId++;
                }

                cursorPublic += canTake;
                remaining -= canTake;
            }

            publicMinted += fromMint;

            emit Minted(to, fromMint, mintCost);
        }

        emit Purchased(to, quantity, totalCost, charge);

        return totalCost;
    }

    /// @notice Belirli bir başlangıç mint durumuna göre toplam fiyatı hesaplar.
    /// @dev
    /// Tranche (kademe) mantığı uygulanır:
    /// - İlk olarak preSale tranche’i doldurulur.
    /// - Sonrasında openSale tranche fiyatı uygulanır.
    /// Bu fonksiyon state değiştirmez; yalnızca hesaplama amaçlıdır.
    ///
    /// @param currentPublicMinted Şu ana kadar public olarak mint edilmiş token sayısı.
    /// @param quantity Hesaplanacak NFT adedi.
    /// @return total Hesaplanan toplam fiyat (paymentToken cinsinden).
    function computeTotalPrice(uint256 currentPublicMinted, uint256 quantity) public view returns (uint256 total) {
        uint256 remaining = quantity;
        uint256 cursor = currentPublicMinted;
        while (remaining > 0) {
            (uint256 price, uint256 canTake) = _currentTrancheInfo(cursor, remaining);
            total += price * canTake;
            cursor += canTake;
            remaining -= canTake;
        }
    }

    /// @notice Verilen mint durumuna göre uygulanacak tranche fiyatını ve alınabilecek maksimum miktarı döndürür.
    /// @dev
    /// - `mintedPublicSoFar + 1` indeksi preSale sınırı içindeyse preSale fiyatı uygulanır.
    /// - Aksi halde openSale fiyatı uygulanır.
    /// - `canTake`, ilgili tranche’te kalan miktar ile `want` arasındaki minimum değerdir.
    ///
    /// @param mintedPublicSoFar Şu ana kadar mint edilmiş public token sayısı.
    /// @param want Talep edilen NFT adedi.
    /// @return price Uygulanacak tranche fiyatı.
    /// @return canTake Bu tranche’ten alınabilecek maksimum adet.
    function _currentTrancheInfo(uint256 mintedPublicSoFar, uint256 want)
        internal
        view
        returns (uint256 price, uint256 canTake)
    {
        uint256 nextIndex = mintedPublicSoFar + 1;
        if (nextIndex <= preSaleQuantity) {
            price = preSalePrice;
            uint256 left = preSaleQuantity - mintedPublicSoFar;
            canTake = left < want ? left : want;
        } else {
            price = openSalePrice;
            uint256 left = PUBLIC_SUPPLY - mintedPublicSoFar;
            canTake = left < want ? left : want;
        }
    }

    /*//////////////////////////////////////////////////////////////
                            REFUND FLOWS
    //////////////////////////////////////////////////////////////*/

    /// @notice Web3 kullanıcılarının sahip oldukları tokenı iade (refund) etmelerini sağlar.
    /// @dev
    /// Bu fonksiyon yalnızca `block.timestamp <= dueDate` olduğu sürece çalışır.
    /// Refund akışı şu şekildedir:
    /// 1. `_refundPrechecks` ile tokenın refund edilebilirliği doğrulanır.
    /// 2. `_processRefund` çağrılır ve:
    ///    - Token, kullanıcıdan sözleşmeye transfer edilir.
    ///    - Refund kesintisi (refundFeeBps) uygulanır.
    ///    - Token sözleşme envanterine (refundedTokens) eklenir.
    /// 3. Hesaplanan `refundAmount`, `paymentToken` kullanılarak kullanıcıya on-chain transfer edilir.
    ///
    /// @dev Kullanıcı, bu fonksiyonu çağırmadan önce ilgili `tokenId` için sözleşmeye `approve` vermiş olmalıdır.
    /// @param tokenId İade edilmek istenen NFT’nin tokenId değeri.
    function refund(uint256 tokenId) external whenNotPaused {
        // Kullanıcı kendi tokenını iade ediyor
        _refundPrechecks(tokenId);
        uint256 refundAmount = _processRefund(tokenId, _msgSender(), true);
        paymentToken.safeTransfer(_msgSender(), refundAmount);
    }

    /// @notice Web2 (off-chain ödeme) kullanıcıları için refund işlemini başlatır.
    /// @dev
    /// - Yalnızca `onlyOwner` tarafından çağrılabilir.
    /// - Bu akışta ödeme zincir dışı yapılmış veya yapılacak varsayılır.
    /// - Token, kullanıcıdan sözleşmeye transfer edilir ancak on-chain ödeme yapılmaz.
    /// - Refund işlemi zincir üzerinde yalnızca muhasebe ve envanter güncellemesi olarak kaydedilir.
    ///
    /// @param tokenId İade edilecek NFT’nin tokenId değeri.
    function refundForWeb2User(uint256 tokenId) external onlyOwner {
        address user = ownerOf(tokenId);
        _refundPrechecks(tokenId);
        _processRefund(tokenId, user, false);
    }

    /// @notice Bir tokenın refund edilebilir olup olmadığını kontrol eder.
    /// @dev Bu fonksiyon refund akışlarının tamamı için ortak ön koşulları uygular.
    ///
    /// Kontroller:
    /// - `block.timestamp <= dueDate` olmalıdır (refund süresi dolmamış olmalıdır).
    /// - `tokenInfo[tokenId].salePrice != 0` olmalıdır:
    ///   - Bu koşul, tokenın daha önce satılmış olduğunu ve
    ///     owner mint veya daha önce refund edilmiş bir token olmadığını garanti eder.
    ///
    /// @param tokenId Refund uygunluğu kontrol edilecek tokenId.
    function _refundPrechecks(uint256 tokenId) internal view {
        if (block.timestamp > dueDate) revert ArtSenseV2__RefundEnded();
        if (tokenInfo[tokenId].salePrice == 0) revert ArtSenseV2__NotRefundable();
    }

    /// @notice Refund işleminin çekirdeğini oluşturan ortak fonksiyon (Web2 + Web3).
    /// @dev
    /// Bu fonksiyon, refund akışının kritik mantığını içerir:
    /// - Refund kesintisi (`refundFeeBps`) uygulanır.
    /// - Token, kullanıcıdan sözleşmeye transfer edilir.
    /// - Token, sözleşme envanterine (refundedTokens) eklenir.
    /// - Token için `salePrice` sıfırlanır; böylece tekrar refund edilmesi engellenir.
    ///
    /// Transfer güvenliği:
    /// - Refund sırasında `refundInProgress` bayrağı geçici olarak `true` yapılır.
    /// - Bu bayrak, transfer kısıtlarını gevşetmek için kullanılır ve
    ///   yalnızca refund akışı süresince aktif kalır.
    ///
    /// Web2 / Web3 farkı:
    /// - `isOnchainRefund == true` ise, ödeme on-chain yapılır (üst fonksiyonda).
    /// - `isOnchainRefund == false` ise, ödeme off-chain varsayılır ve yalnızca kayıt tutulur.
    ///
    /// @param tokenId İade edilecek NFT’nin tokenId değeri.
    /// @param user Tokenın mevcut sahibi (refund alacak adres).
    /// @param isOnchainRefund On-chain ödeme yapılıp yapılmayacağını belirtir.
    /// @return refundAmount Kesinti sonrası kullanıcıya iade edilmesi gereken net tutar.
    function _processRefund(uint256 tokenId, address user, bool isOnchainRefund)
        internal
        returns (uint256 refundAmount)
    {
        // Kesinti hesapla (event için ve gerekiyorsa ödeme için)
        uint256 paidAmount = tokenInfo[tokenId].salePrice;
        uint256 fee = (paidAmount * refundFeeBps) / BPS_DENOM;
        refundAmount = paidAmount - fee;

        // Web2 akışı: owner, kullanıcı adına transfer başlatacağı için on-chain approve gerekir.
        // ERC721A normalde msg.sender approved değilse transferFrom'u reddeder.
        if (!isOnchainRefund) {
            _approve(_msgSender(), tokenId);
        }
        // Token kontrata gelir (refund listesine girer)
        refundInProgress = true;
        transferFrom(user, address(this), tokenId);
        refundInProgress = false;

        tokenInfo[tokenId].salePrice = 0;
        refundedTokens.push(tokenId);

        emit Refunded(user, tokenId, refundAmount, isOnchainRefund);
    }

    /*//////////////////////////////////////////////////////////////
                        PROCEEDS / FINALIZATION
    //////////////////////////////////////////////////////////////*/

    /// @notice `dueDate` sonrasında ilgili token için “nihai ödeme (proceeds)” işlemini tamamlar.
    /// @dev
    /// Bu fonksiyon yalnızca `onlyOwner` tarafından çağrılabilir ve iki amaçla kullanılır:
    /// - **ONCHAIN**: Sözleşme bakiyesinden token sahibine `paymentToken` transferi yaparak proceeds ödemesini tamamlamak.
    /// - **OFFCHAIN**: Ödemenin zincir dışında yapıldığını varsayarak yalnızca zincir üzerinde durum işaretlemek.
    ///
    /// Çalışma koşulları:
    /// - `block.timestamp > dueDate` olmalıdır (proceeds dönemi başlamış olmalıdır).
    /// - `auctionProceedsPerToken != 0` olmalıdır (proceeds tutarı set edilmelidir).
    /// - `tokenInfo[tokenId].proceedStatus == false` olmalıdır (aynı token için bir kez işlenebilir).
    ///
    /// Durum güncelleme sırası (CEI yaklaşımı):
    /// - `proceedStatus` transferden önce `true` yapılır. Böylece olası reentrancy senaryolarında (özellikle ödeme tokenı değiştirilebilir olduğu için)
    ///   aynı token için tekrarlı ödeme ihtimali azaltılır.
    ///
    /// Ödeme:
    /// - `isOnchain == true` ise sözleşme bakiyesi kontrol edilir ve yeterli değilse revert edilir.
    /// - `isOnchain == false` ise ödeme yapılmaz; yalnızca event ile kayıt bırakılır.
    ///
    /// @param tokenId Proceeds uygulanacak tokenId.
    /// @param isOnchain `true` ise on-chain ödeme yapılır, `false` ise off-chain ödendiği varsayılır.
    /// @custom:security Proceeds ödemesi için kullanılan `paymentToken` harici çağrı yaptığı için (ERC20 transfer),
    /// reentrancy riskini azaltmak adına durum önce güncellenir. Token değiştirilebilir olduğundan, yalnızca güvenilir ödeme tokenları kullanılmalıdır.

    function payProceeds(uint256 tokenId, bool isOnchain) external onlyOwner {
        if (block.timestamp <= dueDate) revert ArtSenseV2__ProceedsNotAvailableYet();
        if (auctionProceedsPerToken == 0) revert ArtSenseV2__ProceedsNotSet();

        if (tokenInfo[tokenId].proceedStatus) revert ArtSenseV2__ProceedsAlreadyPaid();

        address user = ownerOf(tokenId);
        uint256 amount = auctionProceedsPerToken;

        // Önce durum güncelle (reentrancy açısından daha güvenli)
        tokenInfo[tokenId].proceedStatus = true;

        // On-chain ödeme yapılacaksa kontratta yeterli bakiye olmalı
        if (isOnchain) {
            uint256 bal = paymentToken.balanceOf(address(this));
            if (bal < amount) revert ArtSenseV2__InsufficientBalance();
            paymentToken.safeTransfer(user, amount);
        }

        emit ProceedsPaid(user, tokenId, amount, isOnchain);
    }

    /*//////////////////////////////////////////////////////////////
                        OWNER-ONLY FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /// @notice Refund dönemi bittikten sonra sözleşmedeki `paymentToken` bakiyesini owner tarafından çekmeyi sağlar.
    /// @dev
    /// - Yalnızca `onlyOwner` çağırabilir.
    /// - `block.timestamp > dueDate` koşulu aranır; böylece refund dönemi devam ederken sözleşme bakiyesi boşaltılamaz.
    /// - Sözleşme bakiyesi `amount` kadar değilse revert edilir.
    ///
    /// @param to Çekim yapılacak alıcı adres.
    /// @param amount Çekilecek `paymentToken` miktarı.
    /// @custom:security Withdraw, refund ödemelerinin güvenliği için dueDate sonrası kısıtlanmıştır.

    function withdraw(address to, uint256 amount) external onlyOwner {
        if (to == address(0)) revert ArtSenseV2__ZeroAddress();
        uint256 bal = paymentToken.balanceOf(address(this));
        if (bal < amount) revert ArtSenseV2__InsufficientBalance();
        if (block.timestamp <= dueDate) revert ArtSenseV2__RefundOngoing();
        paymentToken.safeTransfer(to, amount);
        emit Withdraw(to, amount);
    }

    /// @notice Owner’ın sözleşmeye `paymentToken` yatırmasını (deposit) sağlar.
    /// @dev
    /// - Yalnızca `onlyOwner` çağırabilir.
    /// - Owner, bu fonksiyonu çağırmadan önce `paymentToken` üzerinde sözleşmeye `approve` vermiş olmalıdır.
    /// - Deposit; refund/proceeds gibi ödemeleri finanse etmek veya operasyonel bakiye sağlamak için kullanılabilir.
    ///
    /// @param amount Yatırılacak `paymentToken` miktarı.
    function deposit(uint256 amount) external onlyOwner {
        if (amount == 0) revert ArtSenseV2__ZeroQuantity();

        // owner önce kontrata approve vermeli:
        paymentToken.safeTransferFrom(_msgSender(), address(this), amount);

        emit Deposit(_msgSender(), amount);
    }

    /*//////////////////////////////////////////////////////////////
                        ADMIN / CONFIGURATION
    //////////////////////////////////////////////////////////////*/

    /// @notice Public satış (mint) durumunu açar veya kapatır.
    /// @dev
    /// - `true` olarak ayarlandığında public satış fonksiyonları (`purchase`, `purchaseForWeb2User`) aktif hale gelir.
    /// - `false` iken public satış başlatılamaz; ancak refund ve admin fonksiyonları çalışmaya devam edebilir.
    /// - Satış süresinin ayrıca `dueDate` ile sınırlı olduğu unutulmamalıdır.
    /// - Başarılı güncellemede `SaleEnabledUpdated(isEnabled)` event’i yayınlanır.
    ///
    /// @param isEnabled `true` ise satış aktif, `false` ise pasif.
    function setSaleEnabled(bool isEnabled) external onlyOwner {
        saleEnabled = isEnabled;
        emit SaleEnabledUpdated(isEnabled);
    }

    /// @notice Cüzdan başına maksimum sahip olunabilecek NFT sayısını ayarlar.
    /// @dev
    /// - Bu limit yalnızca satın alma/mint işlemleri sırasında kontrol edilir.
    /// - Halihazırda bu limiti aşmış adresler için geriye dönük bir yaptırım uygulanmaz.
    /// - `walletLimitExcludedAddresses` ile muaf tutulan adresler bu kısıttan etkilenmez.
    /// - Başarılı güncellemede `MaxPerWalletUpdated(newLimit)` event’i yayınlanır.
    ///
    /// @param newLimit Yeni cüzdan başına maksimum NFT adedi.
    function setMaxPerWallet(uint256 newLimit) external onlyOwner {
        maxPerWallet = newLimit;
        emit MaxPerWalletUpdated(newLimit);
    }

    /// @notice Belirli bir adresi cüzdan başına mint limitinden muaf tutar veya muafiyeti kaldırır.
    /// @dev
    /// - Muaf adresler için `maxPerWallet` kontrolü uygulanmaz.
    /// - Genellikle admin, treasury veya backend cüzdanları için kullanılır.
    /// - Başarılı güncellemede `WalletLimitExclusionUpdated(wallet, isExcluded)` event’i yayınlanır.
    ///
    /// @param wallet İşlem yapılacak adres.
    /// @param isExcluded `true` ise muaf, `false` ise limite tabi.
    function setWalletLimitExcludedWallet(address wallet, bool isExcluded) external onlyOwner {
        walletLimitExcludedAddresses[wallet] = isExcluded;
        emit WalletLimitExclusionUpdated(wallet, isExcluded);
    }

    /// @notice Satış, refund ve proceeds işlemlerinde kullanılan ödeme tokenini günceller.
    /// @dev
    /// - Yeni token adresi sıfır olamaz.
    /// - Tokenın `decimals()` değeri `TOKEN_DECIMALS` ile birebir eşleşmelidir.
    /// - Bu fonksiyon, sözleşmenin ödeme tokenine dair tüm varsayımlarını değiştirdiği için
    ///   yalnızca güvenilir ve davranışı bilinen ERC20 tokenlar kullanılmalıdır.
    /// - Başarılı güncellemede `PaymentTokenUpdated(previousToken, newToken)` event’i yayınlanır.
    ///
    /// @param newToken Yeni ödeme tokeni adresi.
    function setPaymentToken(address newToken) external onlyOwner {
        if (newToken == address(0)) revert ArtSenseV2__ZeroAddress();

        address previousToken = address(paymentToken);

        paymentToken = IERC20(newToken);
        uint8 paymentTokenDecimals = IERC20Decimals(newToken).decimals();
        if (paymentTokenDecimals != TOKEN_DECIMALS) revert ArtSenseV2__InvalidPaymentTokenDecimals();

        emit PaymentTokenUpdated(previousToken, newToken);
    }

    /// @notice Public satış için tranche (kademe) miktarlarını günceller.
    /// @dev
    /// - `q1 + q2 == PUBLIC_SUPPLY` olmalıdır.
    /// - Bu fonksiyon yalnızca miktarları günceller; mevcut `publicMinted` değeriyle uyumlu olacak
    ///   şekilde dikkatli kullanılmalıdır (özellikle satış devam ederken).
    /// - Başarılı güncellemede `SaleQuantitiesUpdated(q1, q2)` event’i yayınlanır.
    ///
    /// @param q1 Pre-sale tranche miktarı.
    /// @param q2 Open-sale tranche miktarı.
    function setSaleQuantities(uint256 q1, uint256 q2) external onlyOwner {
        if (q1 + q2 != PUBLIC_SUPPLY) revert ArtSenseV2__TierQuantityMismatch();
        preSaleQuantity = q1;
        openSaleQuantity = q2;
        emit SaleQuantitiesUpdated(q1, q2);
    }

    /// @notice Public satış tranche fiyatlarını günceller.
    /// @dev
    /// - Fiyatlar yalnızca ileriye dönük olarak etkilidir.
    /// - Daha önce satılmış veya refund edilmiş tokenların `salePrice` kayıtları değişmez.
    /// - Başarılı güncellemede `SalePricesUpdated(p1, p2)` event’i yayınlanır.
    ///
    /// @param p1 Pre-sale tranche fiyatı (paymentToken cinsinden).
    /// @param p2 Open-sale tranche fiyatı (paymentToken cinsinden).
    function setSalePrices(uint256 p1, uint256 p2) external onlyOwner {
        preSalePrice = p1;
        openSalePrice = p2;
        emit SalePricesUpdated(p1, p2);
    }

    /// @notice Refund kesinti oranını günceller.
    /// @dev
    /// - `refundFeeBps < BPS_DENOM` olmak zorundadır.
    /// - Yeni oran yalnızca bundan sonraki refund işlemleri için geçerlidir.
    /// - Daha önce yapılmış refund işlemlerini etkilemez.
    /// - Başarılı güncellemede `RefundParamsUpdated(refundFeeBps_)` event’i yayınlanır.
    ///
    /// @param refundFeeBps_ Refund kesintisi (basis points).
    function setRefundParams(uint96 refundFeeBps_) external onlyOwner {
        if (refundFeeBps_ >= BPS_DENOM) revert ArtSenseV2__RefundFeeTooHigh();
        refundFeeBps = refundFeeBps_;
        emit RefundParamsUpdated(refundFeeBps_);
    }

    /// @notice Satış ve refund için geçerli olan son tarihi (`dueDate`) günceller.
    /// @dev
    /// - `dueDate_` geçmişte veya şu anki blok zamanına eşit olamaz.
    /// - `dueDate`, şu süreçler için kritik eşiktir:
    ///   - Satış ve refund işlemleri bu tarihten sonra yapılamaz.
    ///   - Proceeds işlemleri bu tarihten sonra yapılabilir.
    /// - Satış veya refund devam ederken değiştirilmesi, operasyonel dikkat gerektirir.
    /// - Başarılı güncellemede `DueDateUpdated(previousDueDate, dueDate_)` event’i yayınlanır.
    ///
    /// @param dueDate_ Yeni son işlem zamanı (timestamp).
    function setDueDate(uint256 dueDate_) external onlyOwner {
        if (dueDate_ <= block.timestamp) revert ArtSenseV2__DueDateInPast();

        uint256 previousDueDate = dueDate;

        dueDate = dueDate_;
        emit DueDateUpdated(previousDueDate, dueDate_);
    }

    /// @notice Müzayede veya nihai satış sonrası, her bir token için ödenecek proceeds tutarını ayarlar.
    /// @dev
    /// - Bu değer sıfır olamaz.
    /// - Proceeds işlemleri (`payProceeds`) bu değer set edilmeden çalışmaz.
    /// - Tüm tokenlar için ortak ve sabit bir tutar uygulanır.
    /// - Başarılı güncellemede `AuctionProceedsPerTokenUpdated(previousAmount, amount)` event’i yayınlanır.
    ///
    /// @param amount Her token için ödenecek `paymentToken` miktarı.
    function setAuctionProceeds(uint256 amount) external onlyOwner {
        if (amount == 0) revert ArtSenseV2__ZeroQuantity();

        uint256 previousAmount = auctionProceedsPerToken;

        auctionProceedsPerToken = amount;
        emit AuctionProceedsPerTokenUpdated(previousAmount, amount);
    }

    /// @notice Kontrat seviyesinde kullanılan metadata URI’ını günceller (OpenSea vb. için).
    /// @dev
    /// - Bu URI genellikle koleksiyon bilgileri (royalty, açıklama vb.) için kullanılır.
    /// - Güncelleme sonrası `ContractURIUpdated` event’i yayılır.
    ///
    /// @param newContractURI Yeni kontrat metadata URI’ı.
    function setBaseContractURI(string calldata newContractURI) external onlyOwner {
        _baseContractURI = newContractURI;
        emit ContractURIUpdated(newContractURI);
    }

    /// @notice Tüm tokenlar için kullanılan base ve final metadata URI’larını günceller.
    /// @dev
    /// - `baseTokenURI`: Proceeds yapılmamış tokenlar için.
    /// - `finalTokenURI`: Proceeds yapılmış tokenlar için (`proceedStatus == true`).
    /// - EIP-4906 standardına uygun olarak, tüm tokenların metadata’sının güncellendiği
    ///   `BatchMetadataUpdate` event’i emit edilir.
    ///
    /// @param newBaseTokenURI Güncel base token URI.
    /// @param newFinalTokenURI Proceeds sonrası kullanılacak final token URI.
    function setTokenURIs(string calldata newBaseTokenURI, string calldata newFinalTokenURI) external onlyOwner {
        _baseTokenURI = newBaseTokenURI;
        _finalTokenURI = newFinalTokenURI;
        // EIP-4906: Tüm tokenların metadata'sının güncellendiğini bildir
        uint256 totalSupply_ = totalSupply();
        if (totalSupply_ > 0) {
            emit BatchMetadataUpdate(0, totalSupply_ - 1);
        }
    }

    /// @notice Sözleşmeyi acil durumlarda durdurur (pause).
    /// @dev
    /// - `whenNotPaused` modifier’ı olan fonksiyonlar bu çağrıdan sonra çalışmaz.
    /// - Refund ve admin fonksiyonlarının durumu tasarıma göre ayrıca değerlendirilmelidir.
    ///
    /// @custom:security Acil durum müdahalesi için kullanılır.
    function pause() external onlyOwner {
        _pause();
    }

    /// @notice Pause edilmiş sözleşmeyi tekrar aktif hale getirir.
    /// @dev
    /// - `pause` sonrası durdurulan kullanıcı işlemleri tekrar çalışır.
    ///
    /// @custom:security Pause sonrası kontrollü yeniden açma için kullanılır.
    function unpause() external onlyOwner {
        _unpause();
    }

    /*//////////////////////////////////////////////////////////////
                        METADATA & VIEW HELPERS
    //////////////////////////////////////////////////////////////*/

    /// @notice Public satış için şu anda uygulanacak tekil NFT fiyatını döndürür.
    /// @dev
    /// - Bu fonksiyon yalnızca bilgilendirme amaçlıdır; state değiştirmez.
    /// - Fiyat, `publicMinted` değerine göre geçerli tranche (pre-sale veya open-sale) üzerinden hesaplanır.
    /// - Refund edilmiş tokenların satışında da aynı tranche fiyatı uygulanır.
    ///
    /// @return price Anlık geçerli tranche fiyatı (paymentToken cinsinden).
    function currentPrice() external view returns (uint256) {
        (uint256 price,) = _currentTrancheInfo(publicMinted, 1);
        return price;
    }

    /// @notice Kontrat seviyesinde kullanılan metadata URI’ını döndürür.
    /// @dev
    /// - Bu URI genellikle OpenSea gibi platformlarda koleksiyon bilgileri (royalty, açıklama vb.) için kullanılır.
    /// - `setBaseContractURI` fonksiyonu ile güncellenebilir.
    ///
    /// @return Kontrat metadata URI’ı.
    function contractURI() external view returns (string memory) {
        return _baseContractURI;
    }

    /// @notice Belirli bir tokenId için metadata URI’ını döndürür.
    /// @dev
    /// Metadata seçimi token durumuna bağlıdır:
    /// - `tokenInfo[tokenId].proceedStatus == false` → `_baseTokenURI`
    /// - `tokenInfo[tokenId].proceedStatus == true`  → `_finalTokenURI`
    ///
    /// Bu yapı, tokenın nihai sürecinin (proceeds) tamamlanıp tamamlanmadığını
    /// metadata seviyesinde ayırt etmeyi sağlar.
    ///
    /// @param tokenId Metadata URI’ı sorgulanacak tokenId.
    /// @return Token metadata URI’ı.
    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        if (!_exists(tokenId)) revert URIQueryForNonexistentToken();
        return tokenInfo[tokenId].proceedStatus ? _finalTokenURI : _baseTokenURI;
    }

    /// @notice Sözleşme envanterinde bulunan (refund edilmiş) tüm tokenId’leri döndürür.
    /// @dev
    /// - Bu liste, LIFO (Last-In-First-Out) mantığı ile satışa sunulan refund edilmiş tokenları temsil eder.
    /// - Liste yalnızca bilgilendirme amaçlıdır; indeks sırası satış önceliğini yansıtır.
    ///
    /// @return refundedTokens Kontratta bulunan refund edilmiş tokenId dizisi.
    function getRefundedTokens() external view returns (uint256[] memory) {
        return refundedTokens;
    }

    /// @notice Belirli bir adresin sahip olduğu tüm tokenId’leri döndürür.
    /// @dev
    /// - Bu fonksiyon zincir üzerinde iterasyon yaptığı için **gas açısından pahalıdır**.
    /// - Genellikle off-chain çağrılar (RPC / indexer) için tasarlanmıştır.
    /// - `ERC721A`’nin optimize edilmiş yapısına rağmen, büyük koleksiyonlarda
    ///   doğrudan on-chain kullanımı önerilmez.
    ///
    /// @param owner_ Tokenları listelenecek adres.
    /// @return tokenIds İlgili adresin sahip olduğu tokenId dizisi.
    function tokensOfOwner(address owner_) external view returns (uint256[] memory) {
        uint256 balance = balanceOf(owner_);
        if (balance == 0) {
            return new uint256[](0);
        }

        uint256[] memory tokenIds = new uint256[](balance);
        uint256 index = 0;
        uint256 totalSupply = totalSupply();

        for (uint256 tokenId = 0; tokenId < totalSupply && index < balance; tokenId++) {
            if (_exists(tokenId) && ownerOf(tokenId) == owner_) {
                tokenIds[index] = tokenId;
                index++;
            }
        }

        return tokenIds;
    }

    /// @notice Mint edilmiş tüm tokenların mevcut owner adreslerini döndürür.
    /// @dev
    /// - Dizi indeksi, `tokenId` ile birebir eşleşir.
    /// - Yakılmış veya mevcut olmayan tokenlar için `address(0)` döndürülür.
    /// - Bu fonksiyon yüksek gas maliyetine sahiptir ve yalnızca off-chain analiz amaçlı kullanılmalıdır.
    ///
    /// @return owners TokenId sırasına göre owner adresleri.
    function getAllOwners() external view returns (address[] memory) {
        uint256 totalSupply = totalSupply();
        address[] memory owners = new address[](totalSupply);

        for (uint256 i = 0; i < totalSupply; i++) {
            if (_exists(i)) {
                owners[i] = ownerOf(i);
            } else {
                owners[i] = address(0); // Yakılmış veya mevcut olmayan tokenlar için
            }
        }

        return owners;
    }

    /*//////////////////////////////////////////////////////////////
                    TRANSFER RESTRICTIONS & OVERRIDES
    //////////////////////////////////////////////////////////////*/

    /// @notice ERC721 `transferFrom` fonksiyonunun kısıtlı versiyonu.
    /// @dev
    /// Bu sözleşmede NFT transferleri **varsayılan olarak kapalıdır**.
    /// Transfer yalnızca aşağıdaki durumlarda mümkündür:
    /// - `from == owner()` → Owner yönetimsel transferler yapabilir.
    /// - `from == address(this)` → Sözleşme, refund edilmiş tokenları yeniden satabilir.
    /// - Kullanıcı transferleri **yalnızca refund akışı sırasında** mümkündür.
    ///
    /// Refund dışındaki tüm kullanıcı transferleri revert edilir.
    ///
    /// @param from Tokenı gönderen adres.
    /// @param to Tokenın gönderileceği adres.
    /// @param tokenId Transfer edilecek tokenId.
    function transferFrom(address from, address to, uint256 tokenId) public payable override {
        _transferPrechecks(from, tokenId);
        super.transferFrom(from, to, tokenId);
    }

    function safeTransferFrom(address from, address to, uint256 tokenId) public payable override {
        _transferPrechecks(from, tokenId);
        super.safeTransferFrom(from, to, tokenId);
    }

    function safeTransferFrom(address from, address to, uint256 tokenId, bytes memory data) public payable override {
        _transferPrechecks(from, tokenId);
        super.safeTransferFrom(from, to, tokenId, data);
    }

    /// @notice Transfer işlemleri için merkezi güvenlik kontrolü.
    /// @dev
    /// Bu fonksiyon, sözleşmenin **transfer güvenlik modelinin temelini** oluşturur.
    ///
    /// Kurallar:
    /// - `from == owner()` → Serbest transfer (admin operasyonları).
    /// - `from == address(this)` → Refund edilmiş tokenların yeniden satışı.
    /// - Diğer tüm adresler (kullanıcılar):
    ///     - Yalnızca `refundInProgress == true` iken transfer yapabilir.
    ///     - Bu durumda transferin hedefi zorunlu olarak `address(this)` olur
    ///       (refund fonksiyonu içinde hardcode edilmiştir).
    /// - `proceedStatus == true` olan tokenlar **hiçbir koşulda transfer edilemez**.
    ///
    /// Güvenlik Varsayımı:
    /// - `refundInProgress` flag’i **yalnızca refund fonksiyonu içinde**
    ///   kısa süreli olarak `true` yapılır.
    /// - Kullanıcılar, refund dışında herhangi bir şekilde transfer başlatamaz.
    ///
    /// @param from Tokenı gönderen adres.
    /// @param tokenId Kontrol edilecek tokenId.
    /// @custom:security Bu tasarım, NFT’lerin serbest dolaşımını engeller ve
    /// sözleşmenin finansal mantığı (refund, resale, proceeds) dışına çıkılmasını önler.
    function _transferPrechecks(address from, uint256 tokenId) internal view {
        if (!(from == owner() || from == address(this))) {
            // Kullanıcı -> kontrat transferi sadece refund() akışı sırasında serbest
            if (!refundInProgress) revert ArtSenseV2__RefundTransferOnly();
        }
        if (tokenInfo[tokenId].proceedStatus) revert ArtSenseV2__UntransferrableToken();
    }

    /*//////////////////////////////////////////////////////////////
                        INTERFACE SUPPORT
    //////////////////////////////////////////////////////////////*/

    /// @notice Sözleşmenin desteklediği ERC standartlarını bildirir.
    /// @dev
    /// - ERC721A standart interface’leri desteklenir.
    /// - EIP-4906 (`MetadataUpdate`, `BatchMetadataUpdate`) desteklenir.
    ///   Bu sayede metadata güncellemeleri marketplace’lere doğru şekilde bildirilir.
    ///
    /// @param interfaceId Sorgulanan interface kimliği.
    /// @return true Eğer interface destekleniyorsa.
    function supportsInterface(bytes4 interfaceId) public view override(ERC721A) returns (bool) {
        // EIP-4906 interface ID: 0x49064906
        return interfaceId == bytes4(0x49064906) || super.supportsInterface(interfaceId);
    }
}
