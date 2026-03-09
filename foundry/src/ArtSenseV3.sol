// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/**
 * @title ArtSenseV3
 * @author Yavuz Selim Tunçer from Dashone Tech
 * @notice
 * ArtSenseV3; iki kademeli fiyatlandırma (preSale / openSale) ile NFT satışını yöneten, belirli bir tarihe kadar iade (refund)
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
 * - dueDate sonrasında OPERATOR_ROLE sahibi, token başına sabit bir nihai ödeme tutarı belirleyebilir.
 * - Bu ödeme ister sözleşme üzerinden on-chain yapılır, ister off-chain ödendi olarak işaretlenir.
 * - Proceeds işlenen tokenlar için metadata URI’ı “final” URI’a yönlendirilir.
 *
 * @notice Access Control
 * - DEFAULT_ADMIN_ROLE: Kritik fonksiyonlar (withdraw, deposit, setPaymentToken, setDueDate, setAuctionProceeds, unpause)
 * - OPERATOR_ROLE: Operasyonel fonksiyonlar (ownerMint, purchaseForWeb2User, refundForWeb2User, payProceeds, setSaleEnabled, vb.)
 * - Role yönetimi: AccessControl'ün grantRole() ve revokeRole() fonksiyonları DEFAULT_ADMIN_ROLE sahibi tarafından kullanılabilir.
 *
 * @notice Önemli notlar
 * - OPERATOR_ROLE sahibi tarafından mint edilen (rezerv) tokenlar satış/refund kapsamına otomatik olarak girmez (satış fiyatı kaydı oluşmadığı için iade edilemez).
 * - Sözleşme durdurulabilir (pause) ve satış/refund gibi kullanıcı işlemleri geçici olarak kapatılabilir.
 */

import {ERC721A} from "erc721a/contracts/ERC721A.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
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
contract ArtSenseV3 is ERC721A, AccessControl, Pausable, IERC4906 {
    using SafeERC20 for IERC20;

    /*//////////////////////////////////////////////////////////////
                                EVENTS
    //////////////////////////////////////////////////////////////*/
    event OwnerMinted(address indexed to, uint256 quantity);
    event Purchased(address indexed buyer, uint256 quantity, uint256 totalPaid, bool isOnchainPayment);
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
    error ArtSenseV3__ZeroAddress();
    error ArtSenseV3__InvalidPaymentTokenDecimals();
    error ArtSenseV3__MaxSupplyZero();
    error ArtSenseV3__SupplyMismatch();
    error ArtSenseV3__DueDateInPast();
    error ArtSenseV3__RefundFeeTooHigh();
    error ArtSenseV3__TierQuantityMismatch();
    error ArtSenseV3__ZeroQuantity();
    error ArtSenseV3__ReserveExceeded();
    error ArtSenseV3__SaleOff();
    error ArtSenseV3__WalletLimitExceeded();
    error ArtSenseV3__AlreadyExcluded();
    error ArtSenseV3__NotExcluded();
    error ArtSenseV3__PublicSoldOut();
    error ArtSenseV3__RefundEnded();
    error ArtSenseV3__NotRefundable();
    error ArtSenseV3__InsufficientBalance();
    error ArtSenseV3__RefundOngoing();
    error ArtSenseV3__ProceedsNotAvailableYet();
    error ArtSenseV3__ProceedsNotSet();
    error ArtSenseV3__ProceedsAlreadyPaid();
    error ArtSenseV3__RefundTransferOnly();
    error ArtSenseV3__UntransferrableToken();

    /*//////////////////////////////////////////////////////////////
                            GLOBAL VARIABLES
    //////////////////////////////////////////////////////////////*/

    bytes32 public constant OPERATOR_ROLE = keccak256("OPERATOR_ROLE");

    /// @notice ArtSenseV3 kurulum (constructor) parametrelerini tek pakette taşır.
    /// @dev Büyük constructor arg listelerini önleyerek stack-too-deep riskini azaltır.
    /// Parametrelerin çoğu deploy sırasında invariant kontrollerinden geçirilir.
    struct InitParams {
        /*//////////////////////////////////////////////////////////////
                                    METADATA
        //////////////////////////////////////////////////////////////*/

        /// @notice ERC721 koleksiyon adı.
        string name;

        /// @notice ERC721 koleksiyon sembolü.
        string symbol;

        /// @notice Proceeds yapılmamış tokenlar için başlangıç base token URI.
        string baseTokenURI;

        /// @notice Proceeds yapılmış tokenlar için başlangıç final token URI.
        string finalTokenURI;

        /*//////////////////////////////////////////////////////////////
                                    ROLES
        //////////////////////////////////////////////////////////////*/

        /// @notice DEFAULT_ADMIN_ROLE sahibi multisig adresi. Sıfır adres olamaz.
        address multisigAdmin;

        /// @notice OPERATOR_ROLE verilecek operator adresleri. Her biri sıfır adres olamaz.
        /// @dev Bu listeye giren adresler; satış yönetimi, ownerMint, refund/proceeds operasyonları gibi
        /// yönetimsel fonksiyonları çağırabilir (kontrat içindeki role kısıtlarına göre).
        address[] operators;

        /*//////////////////////////////////////////////////////////////
                                    PAYMENT
        //////////////////////////////////////////////////////////////*/

        /// @notice Satış/refund/proceeds süreçlerinde kullanılan ERC20 ödeme token adresi (örn. USDC).
        /// @dev `decimals()` değeri `TOKEN_DECIMALS` ile birebir aynı olmalıdır.
        address paymentToken;

        /*//////////////////////////////////////////////////////////////
                                    SUPPLY
        //////////////////////////////////////////////////////////////*/

        /// @notice Koleksiyon toplam arz üst sınırı (reserve + public). Sıfır olamaz.
        uint256 maxSupply;

        /// @notice OPERATOR_ROLE sahibi tarafından mint için ayrılmış rezerv arz.
        uint256 reserveSupply;

        /// @notice Public satış (kullanıcı alımı) için ayrılmış arz.
        uint256 publicSupply;

        /*//////////////////////////////////////////////////////////////
                                REFUND / TIMING
        //////////////////////////////////////////////////////////////*/

        /// @notice Satış ve refund için son zaman damgası; proceeds işlemleri için başlangıç eşiği (timestamp).
        /// @dev Deploy anında `block.timestamp`’ten büyük olmalıdır.
        uint256 dueDate;

        /// @notice Refund kesintisi (basis points). `BPS_DENOM=10_000` ise 100 = %1.
        /// @dev `refundFeeBps < BPS_DENOM` olmak zorundadır.
        uint96 refundFeeBps;

        /*//////////////////////////////////////////////////////////////
                                    LIMITS
        //////////////////////////////////////////////////////////////*/

        /// @notice Cüzdan başına maksimum sahip olunabilecek token adedi (muaf adresler hariç).
        uint256 maxPerWallet;

        /*//////////////////////////////////////////////////////////////
                                    TRANCHES
        //////////////////////////////////////////////////////////////*/

        /// @notice Pre-sale tranche’i için ayrılan public miktar.
        uint256 preSaleQty;

        /// @notice Open-sale tranche’i için ayrılan public miktar.
        uint256 openSaleQty;

        /// @notice Pre-sale tranche fiyatı (paymentToken cinsinden).
        uint256 preSalePrice;

        /// @notice Open-sale tranche fiyatı (paymentToken cinsinden).
        uint256 openSalePrice;
    }

    // --- Koleksiyon sayıları ---

    /// @notice Koleksiyonun toplam arz üst sınırı (reserve + public).
    uint256 public immutable MAX_SUPPLY;

    /// @notice OPERATOR_ROLE sahibi tarafından mint için ayrılmış rezerv arz.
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

    /// @notice OPERATOR_ROLE sahibi tarafından reserve’den mint edilen toplam adet.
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
    address[] public walletLimitExcludedAddresses;

    // --- Refunded envanter ---

    /// @notice Refund ile sözleşmeye dönen tokenId listesi (LIFO: son giren önce çıkar).
    uint256[] public refundedTokens;

    /// @dev Refund akışı sırasında transfer kısıtını gevşetmek için kullanılan iç bayrak.
    bool private refundInProgress;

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
    struct TokenInfo {
        /// @notice Tokenın son satış fiyatı; 0 ise token refund kapsamı dışıdır veya refund edilmiştir.
        uint256 salePrice;
        /// @notice Token için proceeds işlenip işlenmediği.
        bool proceedStatus;
    }

    /// @notice TokenId → TokenInfo eşlemesi (sadece dahili kullanım).
    /// @dev Dışarıya okuma için `getTokenDetails` yardımcı fonksiyonu kullanılır.
    mapping(uint256 tokenId => TokenInfo info) private tokenInfo;

    /*//////////////////////////////////////////////////////////////
                                CONSTRUCTOR
    //////////////////////////////////////////////////////////////*/

    /// @notice ArtSenseV3 sözleşmesini kurar ve ilk yapılandırmayı `InitParams` üzerinden yapar.
    /// @dev Deploy sırasında aşağıdaki invariant’lar zorlanır:
    /// - `p.multisigAdmin != address(0)`
    /// - `p.operators[i] != address(0)` (tüm operatorlar)
    /// - `p.paymentToken != address(0)` ve `decimals() == TOKEN_DECIMALS`
    /// - `p.maxSupply != 0`
    /// - `p.reserveSupply + p.publicSupply == p.maxSupply`
    /// - `p.dueDate > block.timestamp`
    /// - `p.refundFeeBps < BPS_DENOM`
    /// - `p.preSaleQty + p.openSaleQty == p.publicSupply`
    ///
    /// Tranche mantığı:
    /// - `preSaleQuantity` ve `openSaleQuantity` toplamı `PUBLIC_SUPPLY`’yi oluşturur.
    /// - Fiyatlar `preSalePrice` ve `openSalePrice` olarak kaydedilir; ödeme birimi `paymentToken`’dır.
    ///
    /// Roles:
    /// - `DEFAULT_ADMIN_ROLE` → `p.multisigAdmin`
    /// - `OPERATOR_ROLE` → `p.operators` içindeki tüm adresler
    ///
    /// @param p Kurulum parametreleri (struct).
    constructor(InitParams memory p) ERC721A(p.name, p.symbol) {
        if (p.multisigAdmin == address(0)) revert ArtSenseV3__ZeroAddress();

        _grantRole(DEFAULT_ADMIN_ROLE, p.multisigAdmin);

        uint256 opsLen = p.operators.length;
        for (uint256 i = 0; i < opsLen; i++) {
            if (p.operators[i] == address(0)) revert ArtSenseV3__ZeroAddress();
            _grantRole(OPERATOR_ROLE, p.operators[i]);
        }

        if (p.paymentToken == address(0)) revert ArtSenseV3__ZeroAddress();
        paymentToken = IERC20(p.paymentToken);
        uint8 paymentTokenDecimals = IERC20Decimals(p.paymentToken).decimals();
        if (paymentTokenDecimals != TOKEN_DECIMALS) revert ArtSenseV3__InvalidPaymentTokenDecimals();

        if (p.maxSupply == 0) revert ArtSenseV3__MaxSupplyZero();
        if (p.reserveSupply + p.publicSupply != p.maxSupply) revert ArtSenseV3__SupplyMismatch();
        MAX_SUPPLY = p.maxSupply;
        RESERVE_SUPPLY = p.reserveSupply;
        PUBLIC_SUPPLY = p.publicSupply;

        if (p.dueDate <= block.timestamp) revert ArtSenseV3__DueDateInPast();
        dueDate = p.dueDate;

        if (p.refundFeeBps >= BPS_DENOM) revert ArtSenseV3__RefundFeeTooHigh();
        refundFeeBps = p.refundFeeBps;

        maxPerWallet = p.maxPerWallet;

        if (p.preSaleQty + p.openSaleQty != p.publicSupply) revert ArtSenseV3__TierQuantityMismatch();
        preSaleQuantity = p.preSaleQty;
        openSaleQuantity = p.openSaleQty;
        preSalePrice = p.preSalePrice;
        openSalePrice = p.openSalePrice;
        _baseTokenURI = p.baseTokenURI;
        _finalTokenURI = p.finalTokenURI;
    }

    /// @notice OPERATOR_ROLE sahibinin rezerv arzdan (reserve supply) toplu mint yapmasını sağlar.
    /// @dev
    /// - Bu fonksiyon yalnızca `OPERATOR_ROLE` sahibi tarafından çağrılabilir.
    /// - Mint edilen tokenlar, public satış muhasebesine dahil edilmez (`publicMinted` artmaz).
    /// - Rezerv mint tokenlarının “refund kapsamına girmemesi” hedefleniyorsa,
    ///   bu tokenlar için `tokenInfo[tokenId].salePrice` kaydı tutulmamalıdır (default 0 kalır).
    /// - `reservedMinted + quantity` toplamı `RESERVE_SUPPLY`’yi aşamaz.
    ///
    /// @param to Mint edilen NFT’lerin gönderileceği alıcı adres.
    /// @param quantity Mint edilecek adet.
    function ownerMint(address to, uint256 quantity) external onlyRole(OPERATOR_ROLE) {
        if (quantity == 0) revert ArtSenseV3__ZeroQuantity();
        if (reservedMinted + quantity > RESERVE_SUPPLY) revert ArtSenseV3__ReserveExceeded();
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
        if (!saleEnabled) revert ArtSenseV3__SaleOff();
        _purchasePrechecks(_msgSender(), quantity);

        uint256 totalCost = _fulfillPurchase(_msgSender(), quantity, true);

        // ödeme sadece web3 akışında
        paymentToken.safeTransferFrom(_msgSender(), address(this), totalCost);
    }

    /// @notice Web2 (off-chain ödeme) kullanıcıları için satın alma kaydı oluşturur.
    /// @dev
    /// - Yalnızca `OPERATOR_ROLE` sahibi tarafından çağrılabilir.
    /// - On-chain ödeme yapılmaz; ödeme zincir dışı varsayılır.
    /// - `_fulfillPurchase` çağrılırken `charge = false` kullanılır.
    /// - Mint edilen veya refund envanterinden verilen tokenlar için yine `tokenInfo.salePrice` kaydı tutulur.
    /// - Bu fonksiyon, backend / admin panel entegrasyonları için tasarlanmıştır.
    ///
    /// @param to NFT’lerin gönderileceği kullanıcı adresi.
    /// @param quantity Satın alınmak istenen toplam NFT adedi.
    function purchaseForWeb2User(address to, uint256 quantity) external onlyRole(OPERATOR_ROLE) {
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
        if (to == address(0)) revert ArtSenseV3__ZeroAddress();
        if (quantity == 0) revert ArtSenseV3__ZeroQuantity();
        if (!(block.timestamp < dueDate)) revert ArtSenseV3__SaleOff();
        if (!isWalletLimitExcluded(to)) {
            if (balanceOf(to) + quantity > maxPerWallet) revert ArtSenseV3__WalletLimitExceeded();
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
        if (publicMinted + fromMint > PUBLIC_SUPPLY) revert ArtSenseV3__PublicSoldOut();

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
    /// - Yalnızca `OPERATOR_ROLE` sahibi tarafından çağrılabilir.
    /// - Bu akışta ödeme zincir dışı yapılmış veya yapılacak varsayılır.
    /// - Token, kullanıcıdan sözleşmeye transfer edilir ancak on-chain ödeme yapılmaz.
    /// - Refund işlemi zincir üzerinde yalnızca muhasebe ve envanter güncellemesi olarak kaydedilir.
    ///
    /// @param tokenId İade edilecek NFT’nin tokenId değeri.
    function refundForWeb2User(uint256 tokenId) external onlyRole(OPERATOR_ROLE) {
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
    ///     OPERATOR_ROLE sahibi tarafından mint edilmiş veya daha önce refund edilmiş bir token olmadığını garanti eder.
    ///
    /// @param tokenId Refund uygunluğu kontrol edilecek tokenId.
    function _refundPrechecks(uint256 tokenId) internal view {
        if (block.timestamp > dueDate) revert ArtSenseV3__RefundEnded();
        if (tokenInfo[tokenId].salePrice == 0) revert ArtSenseV3__NotRefundable();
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

        // Web2 akışı: OPERATOR_ROLE sahibi, kullanıcı adına transfer başlatacağı için on-chain approve gerekir.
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
    /// Bu fonksiyon yalnızca `OPERATOR_ROLE` sahibi tarafından çağrılabilir ve iki amaçla kullanılır:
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

    function payProceeds(uint256 tokenId, bool isOnchain) external onlyRole(OPERATOR_ROLE) {
        if (block.timestamp <= dueDate) revert ArtSenseV3__ProceedsNotAvailableYet();
        if (auctionProceedsPerToken == 0) revert ArtSenseV3__ProceedsNotSet();

        if (tokenInfo[tokenId].proceedStatus) revert ArtSenseV3__ProceedsAlreadyPaid();

        address user = ownerOf(tokenId);
        uint256 amount = auctionProceedsPerToken;

        // Önce durum güncelle (reentrancy açısından daha güvenli)
        tokenInfo[tokenId].proceedStatus = true;

        // On-chain ödeme yapılacaksa kontratta yeterli bakiye olmalı
        if (isOnchain) {
            uint256 bal = paymentToken.balanceOf(address(this));
            if (bal < amount) revert ArtSenseV3__InsufficientBalance();
            paymentToken.safeTransfer(user, amount);
        }

        emit ProceedsPaid(user, tokenId, amount, isOnchain);
    }

    /*//////////////////////////////////////////////////////////////
                        ADMIN FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /// @notice Sözleşmedeki `paymentToken` bakiyesini çeker.
    /// @dev
    /// - Yalnızca `DEFAULT_ADMIN_ROLE` sahibi çağırabilir.
    /// - Sözleşme bakiyesi `amount` kadar değilse revert edilir.
    /// - Zaman kısıtı yoktur; yönetim operasyonel esneklik (örn. ödeme tokeni değişimi) için
    ///   her an çekim yapabilir. Refund döneminde bakiye çekilirse refund talepleri
    ///   yetersiz bakiye nedeniyle başarısız olabilir; bu risk yönetim sorumluluğundadır.
    /// - Ödeme tokeni değişim akışı örneği: USDC çek → setPaymentToken(USDT) → USDT deposit et.
    ///
    /// @param to Çekim yapılacak alıcı adres.
    /// @param amount Çekilecek `paymentToken` miktarı.
    function withdraw(address to, uint256 amount) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (to == address(0)) revert ArtSenseV3__ZeroAddress();
        uint256 bal = paymentToken.balanceOf(address(this));
        if (bal < amount) revert ArtSenseV3__InsufficientBalance();
        paymentToken.safeTransfer(to, amount);
        emit Withdraw(to, amount);
    }

    /// @notice DEFAULT_ADMIN_ROLE sahibinin sözleşmeye `paymentToken` yatırmasını (deposit) sağlar.
    /// @dev
    /// - Yalnızca `DEFAULT_ADMIN_ROLE` sahibi çağırabilir.
    /// - Caller, bu fonksiyonu çağırmadan önce `paymentToken` üzerinde sözleşmeye `approve` vermiş olmalıdır.
    /// - Deposit; refund/proceeds gibi ödemeleri finanse etmek veya operasyonel bakiye sağlamak için kullanılabilir.
    ///
    /// @param amount Yatırılacak `paymentToken` miktarı.
    function deposit(uint256 amount) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (amount == 0) revert ArtSenseV3__ZeroQuantity();

        // caller önce kontrata approve vermeli:
        paymentToken.safeTransferFrom(_msgSender(), address(this), amount);

        emit Deposit(_msgSender(), amount);
    }

    /*//////////////////////////////////////////////////////////////
                        ADMIN / CONFIGURATION
    //////////////////////////////////////////////////////////////*/

    /// @notice Public satış (mint) durumunu açar veya kapatır.
    /// @dev
    /// - Yalnızca `OPERATOR_ROLE` sahibi tarafından çağrılabilir.
    /// - `true` olarak ayarlandığında public satış fonksiyonları (`purchase`) aktif hale gelir.
    /// - `false` iken public satış başlatılamaz; ancak refund ve admin fonksiyonları çalışmaya devam edebilir.
    /// - Satış süresinin ayrıca `dueDate` ile sınırlı olduğu unutulmamalıdır.
    /// - Başarılı güncellemede `SaleEnabledUpdated(isEnabled)` event’i yayınlanır.
    ///
    /// @param isEnabled `true` ise satış aktif, `false` ise pasif.
    function setSaleEnabled(bool isEnabled) external onlyRole(OPERATOR_ROLE) {
        saleEnabled = isEnabled;
        emit SaleEnabledUpdated(isEnabled);
    }

    /// @notice Cüzdan başına maksimum sahip olunabilecek NFT sayısını ayarlar.
    /// @dev
    /// - Yalnızca `OPERATOR_ROLE` sahibi tarafından çağrılabilir.
    /// - Bu limit yalnızca satın alma/mint işlemleri sırasında kontrol edilir.
    /// - Halihazırda bu limiti aşmış adresler için geriye dönük bir yaptırım uygulanmaz.
    /// - `walletLimitExcludedAddresses` ile muaf tutulan adresler bu kısıttan etkilenmez.
    /// - Başarılı güncellemede `MaxPerWalletUpdated(newLimit)` event’i yayınlanır.
    ///
    /// @param newLimit Yeni cüzdan başına maksimum NFT adedi.
    function setMaxPerWallet(uint256 newLimit) external onlyRole(OPERATOR_ROLE) {
        maxPerWallet = newLimit;
        emit MaxPerWalletUpdated(newLimit);
    }

    /// @notice Belirli bir adresi cüzdan başına mint limitinden (maxPerWallet) muaf listeye ekler.
    /// @dev
    /// - Yalnızca `OPERATOR_ROLE` sahibi tarafından çağrılabilir.
    /// - Muaf adresler için `maxPerWallet` kontrolü uygulanmaz.
    /// - Duplicate (tekrar) eklemeyi engeller.
    /// - Başarılı güncellemede `WalletLimitExclusionUpdated(wallet, true)` event’i yayınlanır.
    ///
    /// @param wallet Muaf tutulacak adres.
    function addWalletLimitExcludedWallet(address wallet) external onlyRole(OPERATOR_ROLE) {
        if (wallet == address(0)) revert ArtSenseV3__ZeroAddress();
        if (isWalletLimitExcluded(wallet)) revert ArtSenseV3__AlreadyExcluded();

        walletLimitExcludedAddresses.push(wallet);
        emit WalletLimitExclusionUpdated(wallet, true);
    }

    /// @notice Belirli bir adresi cüzdan başına mint limitinden muaf listesinden çıkarır.
    /// @dev
    /// - Yalnızca `OPERATOR_ROLE` sahibi tarafından çağrılabilir.
    /// - Liste içinde `wallet` aranır; bulunursa **swap & pop** yöntemiyle O(1) kaldırılır (arama O(n)).
    /// - Swap & pop dizideki sıralamayı korumaz (order is not preserved).
    /// - Başarılı güncellemede `WalletLimitExclusionUpdated(wallet, false)` event’i yayınlanır.
    ///
    /// @param wallet Muafiyeti kaldırılacak adres.
    function removeWalletLimitExcludedWallet(address wallet) external onlyRole(OPERATOR_ROLE) {
        if (wallet == address(0)) revert ArtSenseV3__ZeroAddress();

        uint256 len = walletLimitExcludedAddresses.length;
        for (uint256 i = 0; i < len; i++) {
            if (walletLimitExcludedAddresses[i] == wallet) {
                // swap & pop
                uint256 lastIndex = len - 1;
                if (i != lastIndex) {
                    walletLimitExcludedAddresses[i] = walletLimitExcludedAddresses[lastIndex];
                }
                walletLimitExcludedAddresses.pop();

                emit WalletLimitExclusionUpdated(wallet, false);
                return;
            }
        }

        revert ArtSenseV3__NotExcluded();
    }

    /// @notice Satış, refund ve proceeds işlemlerinde kullanılan ödeme tokenini günceller.
    /// @dev
    /// - Yalnızca `DEFAULT_ADMIN_ROLE` sahibi tarafından çağrılabilir.
    /// - Yeni token adresi sıfır olamaz.
    /// - Tokenın `decimals()` değeri `TOKEN_DECIMALS` ile birebir eşleşmelidir.
    /// - Bu fonksiyon, sözleşmenin ödeme tokenine dair tüm varsayımlarını değiştirdiği için
    ///   yalnızca güvenilir ve davranışı bilinen ERC20 tokenlar kullanılmalıdır.
    /// - Başarılı güncellemede `PaymentTokenUpdated(previousToken, newToken)` event’i yayınlanır.
    ///
    /// @param newToken Yeni ödeme tokeni adresi.
    function setPaymentToken(address newToken) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (newToken == address(0)) revert ArtSenseV3__ZeroAddress();

        address previousToken = address(paymentToken);

        paymentToken = IERC20(newToken);
        uint8 paymentTokenDecimals = IERC20Decimals(newToken).decimals();
        if (paymentTokenDecimals != TOKEN_DECIMALS) revert ArtSenseV3__InvalidPaymentTokenDecimals();

        emit PaymentTokenUpdated(previousToken, newToken);
    }

    /// @notice Public satış için tranche (kademe) miktarlarını günceller.
    /// @dev
    /// - Yalnızca `OPERATOR_ROLE` sahibi tarafından çağrılabilir.
    /// - `q1 + q2 == PUBLIC_SUPPLY` olmalıdır.
    /// - Bu fonksiyon yalnızca miktarları günceller; mevcut `publicMinted` değeriyle uyumlu olacak
    ///   şekilde dikkatli kullanılmalıdır (özellikle satış devam ederken).
    /// - Başarılı güncellemede `SaleQuantitiesUpdated(q1, q2)` event’i yayınlanır.
    ///
    /// @param q1 Pre-sale tranche miktarı.
    /// @param q2 Open-sale tranche miktarı.
    function setSaleQuantities(uint256 q1, uint256 q2) external onlyRole(OPERATOR_ROLE) {
        if (q1 + q2 != PUBLIC_SUPPLY) revert ArtSenseV3__TierQuantityMismatch();
        preSaleQuantity = q1;
        openSaleQuantity = q2;
        emit SaleQuantitiesUpdated(q1, q2);
    }

    /// @notice Public satış tranche fiyatlarını günceller.
    /// @dev
    /// - Yalnızca `OPERATOR_ROLE` sahibi tarafından çağrılabilir.
    /// - Fiyatlar yalnızca ileriye dönük olarak etkilidir.
    /// - Daha önce satılmış veya refund edilmiş tokenların `salePrice` kayıtları değişmez.
    /// - Başarılı güncellemede `SalePricesUpdated(p1, p2)` event’i yayınlanır.
    ///
    /// @param p1 Pre-sale tranche fiyatı (paymentToken cinsinden).
    /// @param p2 Open-sale tranche fiyatı (paymentToken cinsinden).
    function setSalePrices(uint256 p1, uint256 p2) external onlyRole(OPERATOR_ROLE) {
        preSalePrice = p1;
        openSalePrice = p2;
        emit SalePricesUpdated(p1, p2);
    }

    /// @notice Refund kesinti oranını günceller.
    /// @dev
    /// - Yalnızca `OPERATOR_ROLE` sahibi tarafından çağrılabilir.
    /// - `refundFeeBps < BPS_DENOM` olmak zorundadır.
    /// - Yeni oran yalnızca bundan sonraki refund işlemleri için geçerlidir.
    /// - Daha önce yapılmış refund işlemlerini etkilemez.
    /// - Başarılı güncellemede `RefundParamsUpdated(refundFeeBps_)` event’i yayınlanır.
    ///
    /// @param refundFeeBps_ Refund kesintisi (basis points).
    function setRefundParams(uint96 refundFeeBps_) external onlyRole(OPERATOR_ROLE) {
        if (refundFeeBps_ >= BPS_DENOM) revert ArtSenseV3__RefundFeeTooHigh();
        refundFeeBps = refundFeeBps_;
        emit RefundParamsUpdated(refundFeeBps_);
    }

    /// @notice Satış ve refund için geçerli olan son tarihi (`dueDate`) günceller.
    /// @dev
    /// - Yalnızca `DEFAULT_ADMIN_ROLE` sahibi tarafından çağrılabilir.
    /// - `dueDate_` geçmişte veya şu anki blok zamanına eşit olamaz.
    /// - `dueDate`, şu süreçler için kritik eşiktir:
    ///   - Satış ve refund işlemleri bu tarihten sonra yapılamaz.
    ///   - Proceeds işlemleri bu tarihten sonra yapılabilir.
    /// - Satış veya refund devam ederken değiştirilmesi, operasyonel dikkat gerektirir.
    /// - Başarılı güncellemede `DueDateUpdated(previousDueDate, dueDate_)` event’i yayınlanır.
    ///
    /// @param dueDate_ Yeni son işlem zamanı (timestamp).
    function setDueDate(uint256 dueDate_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (dueDate_ <= block.timestamp) revert ArtSenseV3__DueDateInPast();

        uint256 previousDueDate = dueDate;

        dueDate = dueDate_;
        emit DueDateUpdated(previousDueDate, dueDate_);
    }

    /// @notice Müzayede veya nihai satış sonrası, her bir token için ödenecek proceeds tutarını ayarlar.
    /// @dev
    /// - Yalnızca `DEFAULT_ADMIN_ROLE` sahibi tarafından çağrılabilir.
    /// - Bu değer sıfır olamaz.
    /// - Proceeds işlemleri (`payProceeds`) bu değer set edilmeden çalışmaz.
    /// - Tüm tokenlar için ortak ve sabit bir tutar uygulanır.
    /// - Başarılı güncellemede `AuctionProceedsPerTokenUpdated(previousAmount, amount)` event’i yayınlanır.
    ///
    /// @param amount Her token için ödenecek `paymentToken` miktarı.
    function setAuctionProceeds(uint256 amount) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (amount == 0) revert ArtSenseV3__ZeroQuantity();

        uint256 previousAmount = auctionProceedsPerToken;

        auctionProceedsPerToken = amount;
        emit AuctionProceedsPerTokenUpdated(previousAmount, amount);
    }

    /// @notice Kontrat seviyesinde kullanılan metadata URI’ını günceller (OpenSea vb. için).
    /// @dev
    /// - Yalnızca `OPERATOR_ROLE` sahibi tarafından çağrılabilir.
    /// - Bu URI genellikle koleksiyon bilgileri (royalty, açıklama vb.) için kullanılır.
    /// - Güncelleme sonrası `ContractURIUpdated` event’i yayılır.
    ///
    /// @param newContractURI Yeni kontrat metadata URI’ı.
    function setBaseContractURI(string calldata newContractURI) external onlyRole(OPERATOR_ROLE) {
        _baseContractURI = newContractURI;
        emit ContractURIUpdated(newContractURI);
    }

    /// @notice Tüm tokenlar için kullanılan base ve final metadata URI’larını günceller.
    /// @dev
    /// - Yalnızca `OPERATOR_ROLE` sahibi tarafından çağrılabilir.
    /// - `baseTokenURI`: Proceeds yapılmamış tokenlar için.
    /// - `finalTokenURI`: Proceeds yapılmış tokenlar için (`proceedStatus == true`).
    /// - EIP-4906 standardına uygun olarak, tüm tokenların metadata’sının güncellendiği
    ///   `BatchMetadataUpdate` event’i emit edilir.
    ///
    /// @param newBaseTokenURI Güncel base token URI.
    /// @param newFinalTokenURI Proceeds sonrası kullanılacak final token URI.
    function setTokenURIs(string calldata newBaseTokenURI, string calldata newFinalTokenURI)
        external
        onlyRole(OPERATOR_ROLE)
    {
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
    /// - Yalnızca `OPERATOR_ROLE` sahibi tarafından çağrılabilir.
    /// - `whenNotPaused` modifier’ı olan fonksiyonlar bu çağrıdan sonra çalışmaz.
    /// - Refund ve admin fonksiyonlarının durumu tasarıma göre ayrıca değerlendirilmelidir.
    ///
    /// @custom:security Acil durum müdahalesi için kullanılır.
    function pause() external onlyRole(OPERATOR_ROLE) {
        _pause();
    }

    /// @notice Pause edilmiş sözleşmeyi tekrar aktif hale getirir.
    /// @dev
    /// - Yalnızca `DEFAULT_ADMIN_ROLE` sahibi tarafından çağrılabilir.
    /// - `pause` sonrası durdurulan kullanıcı işlemleri tekrar çalışır.
    ///
    /// @custom:security Pause sonrası kontrollü yeniden açma için kullanılır.
    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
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

    /// @notice Verilen adresin cüzdan başına mint limitinden muaf olup olmadığını döndürür.
    /// @dev Array üzerinden lineer arama yapar: O(n).
    /// @param wallet Sorgulanacak adres.
    /// @return excluded Adres muaf ise true, değilse false.
    function isWalletLimitExcluded(address wallet) public view returns (bool excluded) {
        uint256 len = walletLimitExcludedAddresses.length;
        for (uint256 i = 0; i < len; i++) {
            if (walletLimitExcludedAddresses[i] == wallet) return true;
        }
        return false;
    }

    /// @notice Cüzdan başına mint limitinden muaf tüm adres listesini döndürür.
    /// @dev Dışarıya kopya array döner (memory). Büyük listelerde gas maliyeti artar.
    /// @return wallets Muaf adresler dizisi.
    function getWalletLimitExcludedAddresses() external view returns (address[] memory wallets) {
        return walletLimitExcludedAddresses;
    }

    /// @notice Kontrat seviyesinde kullanılan metadata URI’ını döndürür.
    /// @dev
    /// - Yalnızca `OPERATOR_ROLE` sahibi tarafından çağrılabilir.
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

    /// @notice Belirli bir token için temel durum ve metadata bilgilerini tek çağrıda döndürür.
    /// @dev
    /// - `salePrice` ve `proceedStatus` bilgileri `TokenInfo` üzerinden okunur.
    /// - `uri` alanı mevcut `tokenURI(tokenId)` mantığını yeniden kullanır.
    /// - `owner` bilgisi `ownerOf(tokenId)` üzerinden alınır.
    /// - Token mevcut değilse `URIQueryForNonexistentToken` hatası ile revert eder.
    ///
    /// Bu fonksiyon; frontend, admin panel veya indexer tarafında
    /// tek bir `eth_call` ile token durumu ve metadata’sını almak için tasarlanmıştır.
    ///
    /// @param tokenId Bilgisi sorgulanacak tokenId.
    /// @return salePrice Tokenın son satış fiyatı.
    /// @return proceedStatus Token için proceeds işlenip işlenmediği.
    /// @return uri Token metadata URI’ı.
    /// @return owner Tokenın mevcut sahibi.
    function getTokenDetails(uint256 tokenId)
        external
        view
        returns (uint256 salePrice, bool proceedStatus, string memory uri, address owner)
    {
        if (!_exists(tokenId)) revert URIQueryForNonexistentToken();

        TokenInfo memory info = tokenInfo[tokenId];
        salePrice = info.salePrice;
        proceedStatus = info.proceedStatus;
        uri = tokenInfo[tokenId].proceedStatus ? _finalTokenURI : _baseTokenURI;
        owner = ownerOf(tokenId);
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
    /// - `hasRole(DEFAULT_ADMIN_ROLE, from) || hasRole(OPERATOR_ROLE, from)` → Admin/Operator yönetimsel transferler yapabilir.
    /// - `from == address(this)` → Sözleşme, refund edilmiş tokenları yeniden satabilir.
    /// - Kullanıcı transferleri **yalnızca refund akışı sırasında** mümkündür.
    ///
    /// Refund dışındaki tüm kullanıcı transferleri revert edilir.
    ///
    /// @param from Tokenı gönderen adres.
    /// @param to Tokenın gönderileceği adres.
    /// @param tokenId Transfer edilecek tokenId.
    function transferFrom(address from, address to, uint256 tokenId) public payable override whenNotPaused {
        _transferPrechecks(from, tokenId);
        super.transferFrom(from, to, tokenId);
    }

    function safeTransferFrom(address from, address to, uint256 tokenId) public payable override whenNotPaused {
        _transferPrechecks(from, tokenId);
        super.safeTransferFrom(from, to, tokenId);
    }

    function safeTransferFrom(address from, address to, uint256 tokenId, bytes memory data)
        public
        payable
        override
        whenNotPaused
    {
        _transferPrechecks(from, tokenId);
        super.safeTransferFrom(from, to, tokenId, data);
    }

    /// @notice Transfer işlemleri için merkezi güvenlik kontrolü.
    /// @dev
    /// Bu fonksiyon, sözleşmenin **transfer güvenlik modelinin temelini** oluşturur.
    ///
    /// Kurallar:
    /// - `hasRole(DEFAULT_ADMIN_ROLE, from) || hasRole(OPERATOR_ROLE, from)` → Serbest transfer (admin operasyonları).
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
    // NOTE: OPERATOR_ROLE ve DEFAULT_ADMIN_ROLE sahiplerinin tokenları da proceeds olduktan sonra untransferrable olmalı mı? yoksa bir serbestlik olmalı mı?
    function _transferPrechecks(address from, uint256 tokenId) internal view {
        if (!(hasRole(DEFAULT_ADMIN_ROLE, from) || hasRole(OPERATOR_ROLE, from) || from == address(this))) {
            // Kullanıcı -> kontrat transferi sadece refund() akışı sırasında serbest
            if (!refundInProgress) revert ArtSenseV3__RefundTransferOnly();
        }
        if (tokenInfo[tokenId].proceedStatus) revert ArtSenseV3__UntransferrableToken();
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
    function supportsInterface(bytes4 interfaceId) public view override(ERC721A, AccessControl) returns (bool) {
        // EIP-4906 interface ID: 0x49064906
        return interfaceId == bytes4(0x49064906) || super.supportsInterface(interfaceId);
    }
}
