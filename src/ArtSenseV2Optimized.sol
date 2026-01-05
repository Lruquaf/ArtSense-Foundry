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

    // --- EVENTS ---
    event OwnerMinted(address indexed to, uint256 quantity);
    event Purchased(address indexed buyer, uint256 amount, uint256 totalPaid, Channel paymentChannel);
    event BoughtRefunded(address indexed buyer, uint256 amount, uint256 pricePerToken);
    event Minted(address indexed buyer, uint256 quantity, uint256 totalPaid);
    event Refunded(address indexed owner, uint256 tokenId, uint256 paidAmount, Channel paymentChannel);
    event ProceedsPaid(address indexed user, uint256 indexed tokenId, uint256 amount, Channel paymentChannel);
    event Withdraw(address indexed to, uint256 amount);
    event Deposit(address indexed from, uint256 amount);
    event ContractURIUpdated(string newURI);

    // --- Custom Errors ---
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

    // --- Koleksiyon sayıları ---
    // Toplam koleksiyon limiti
    uint256 public MAX_SUPPLY;
    // Rezerv olarak ayrılan token sayısı (owner mint için)
    uint256 public RESERVE_SUPPLY;
    // Public mint için ayrılan arz
    uint256 public PUBLIC_SUPPLY;
    // Basis puanların paydası (10000 = %100)
    uint96 public constant BPS_DENOM = 10_000;

    // --- Ödeme tokeni (USDC gibi) ---
    // Ödeme için kullanılacak ERC20 tokenı (6 ondalık beklenir)
    IERC20 public paymentToken;
    // Ödeme tokeninin desimal sayısı (doğrulama için)
    uint8 public paymentTokenDecimals;

    // --- Tranche / tier miktarları ---
    // 1. tranche (tier) limiti
    uint256 public preSaleQuantity;
    // 2. tranche (tier) limiti
    uint256 public openSaleQuantity;

    // --- Her tranche için fiyatlar (payment token cinsinden) ---
    uint256 public preSalePrice;
    uint256 public openSalePrice;

    // --- Mint / sale durumu ---
    // Public sale açık mı
    bool public saleEnabled;
    // Public olarak şimdiye kadar mint edilen miktar
    uint256 public publicMinted;
    // Owner tarafından reserve'den mint edilen miktar
    uint256 public reservedMinted;

    // --- Refund parametreleri ---
    // Alım veya iade yapılabilecek son zaman (timestamp)
    uint256 public dueDate;
    // İade işleminden alınacak kesinti (basis points)
    uint96 public refundFeeBps;

    // --- Cüzdan başına limit ---
    uint256 public maxPerWallet;
    // --- Cüzdan başına limitten muaf olan adresler ---
    mapping(address wallet => bool isExcluded) public walletLimitExcludedAddresses;

    // --- İade edilmiş (kontrata aktarılan) token takibi ---
    // Kontrata aktarılmış (refunded) tokenId'lerin listesi
    uint256[] public refundedTokens;

    bool private refundInProgress;

    enum Channel {
        NONE,
        ONCHAIN,
        OFFCHAIN
    }

    // --- Metadata URI'ları ---
    // Kontrat seviyesi metadata URI'ı (OpenSea vb. için)
    string private _baseContractURI;
    // Tüm tokenlar için ortak metadata URI'ı
    string private _baseTokenURI;
    string private _finalTokenURI;

    /// @dev Müzayede sonrası her bir token için ödenecek varsayılan nihai ödeme (paymentToken cinsinden, tüm tokenlar için ortak)
    uint256 public auctionProceedsPerToken;

    struct TokenInfo {
        uint256 salePrice;
        bool proceedStatus;
    }

    mapping(uint256 tokenId => TokenInfo info) public tokenInfo;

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
        paymentTokenDecimals = IERC20Decimals(paymentToken_).decimals();
        if (paymentTokenDecimals != 6) revert ArtSenseV2__InvalidPaymentTokenDecimals();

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

    /**
     * @dev Owner için rezervden mint yapar
     * @param to Hedef adres
     * @param quantity Mint edilecek adet
     */
    function ownerMint(address to, uint256 quantity) external onlyOwner {
        if (quantity == 0) revert ArtSenseV2__ZeroQuantity();
        if (reservedMinted + quantity > RESERVE_SUPPLY) revert ArtSenseV2__ReserveExceeded();
        reservedMinted += quantity;
        _mint(to, quantity);
        emit OwnerMinted(to, quantity);
    }

    /**
     * @dev Web3 kullanıcılarının satın alma / mint fonksiyonu
     */
    function purchase(uint256 quantity) external whenNotPaused {
        if (!saleEnabled) revert ArtSenseV2__SaleOff();
        _purchasePrechecks(_msgSender(), quantity);

        uint256 totalCost = _fulfillPurchase(_msgSender(), quantity, true);

        // ödeme sadece web3 akışında
        paymentToken.safeTransferFrom(_msgSender(), address(this), totalCost);
    }

    /**
     * @dev Web2 üzerinden alım yapan kullanıcılar için owner mint
     */
    function purchaseForWeb2User(address to, uint256 quantity) external onlyOwner {
        _purchasePrechecks(to, quantity);

        // charge = false → ödeme yok, sadece kayıt
        _fulfillPurchase(to, quantity, false);
    }

    function _purchasePrechecks(address to, uint256 quantity) internal view {
        if (to == address(0)) revert ArtSenseV2__ZeroAddress();
        if (quantity == 0) revert ArtSenseV2__ZeroQuantity();
        if (!(block.timestamp < dueDate)) revert ArtSenseV2__SaleOff();
        if (!walletLimitExcludedAddresses[to]) {
            if (balanceOf(to) + quantity > maxPerWallet) revert ArtSenseV2__WalletLimitExceeded();
        }
    }

    /**
     * @dev Mint + refunded satış çekirdeği
     * @param to NFT'lerin gideceği adres
     * @param quantity Toplam istenen adet
     * @param charge Eğer true ise totalCost hesaplanır ve döndürülür (web3)
     * @return totalCost Ödenmesi gereken toplam tutar
     */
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

        Channel channel = charge ? Channel.ONCHAIN : Channel.OFFCHAIN;

        emit Purchased(to, quantity, totalCost, channel);

        return totalCost;
    }

    /**
     * @dev Verilen başlangıç public mint sayısına göre, istenen miktar için toplam fiyatı hesaplar
     * @param currentPublicMinted Şu ana kadar public olarak mint edilen miktar
     * @param quantity Hesaplanacak adet
     * @return total Toplam ücret (payment token cinsinden)
     */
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

    /**
     * @dev Verilen public mint sayısına göre bir sonraki token için hangi tranche fiyatının uygulanacağını ve maksimum alınabilecek miktarı döner
     * @param mintedPublicSoFar Şu ana kadar public mint edilmiş miktar
     * @param want Kaç adet almak istendiği
     * @return price Uygulanacak tranche fiyatı
     * @return canTake Bu çağrıda alınabilecek maksimum adet (want ile sınırlı)
     */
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

    /**
     * @dev Kullanıcının tokenını kontrata iade etmesini sağlar
     * @dev Kullanıcı öncelikle kontratı token için approve etmelidir (web3 akışı)
     * @param tokenId İade edilecek tokenId
     */
    function refund(uint256 tokenId) external whenNotPaused {
        // Kullanıcı kendi tokenını iade ediyor
        _refundPrechecks(tokenId);
        uint256 refundAmount = _processRefund(tokenId, _msgSender(), true);
        paymentToken.safeTransfer(_msgSender(), refundAmount);
    }

    /**
     * @dev Web2 üzerinden refund yapmak isteyen kullanıcının NFT'sini kontrata geri gönderir
     * @param tokenId İade edilecek tokenId
     */
    function refundForWeb2User(uint256 tokenId) external onlyOwner {
        address user = ownerOf(tokenId);
        _refundPrechecks(tokenId);
        _processRefund(tokenId, user, false);
    }

    function _refundPrechecks(uint256 tokenId) internal view {
        if (block.timestamp > dueDate) revert ArtSenseV2__RefundEnded();
        if (tokenInfo[tokenId].salePrice == 0) revert ArtSenseV2__NotRefundable();
    }

    /**
     * @dev Refund çekirdeği (web2 + web3 ortak)
     * @param tokenId İade edilecek tokenId
     * @param user Token sahibi (iade alacak kişi)
     * @param isOnchainRefund true ise paymentToken ile refund ödemesi yapılır
     */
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

        Channel channel = isOnchainRefund ? Channel.ONCHAIN : Channel.OFFCHAIN;

        emit Refunded(user, tokenId, refundAmount, channel);
    }

    /**
     * @dev dueDate sonrasında, ilgili token için nihai ödemeyi on-chain olarak kullanıcıya yapar ve NFT'yi yakar
     * @notice Sadece owner çağırır; ödeme kontrat bakiyesinden yapılır
     * @param tokenId Nihai ödemesi yapılacak ve yakılacak tokenId
     */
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

        Channel channel = isOnchain ? Channel.ONCHAIN : Channel.OFFCHAIN;

        emit ProceedsPaid(user, tokenId, amount, channel);
    }

    /**
     * @dev Kontrattaki ödeme tokenlerini owner'a çeker (refund dönemi bittikten sonra)
     * @param to Hangi adrese çekileceği
     * @param amount Çekilecek miktar
     */
    function withdraw(address to, uint256 amount) external onlyOwner {
        if (to == address(0)) revert ArtSenseV2__ZeroAddress();
        uint256 bal = paymentToken.balanceOf(address(this));
        if (bal < amount) revert ArtSenseV2__InsufficientBalance();
        if (block.timestamp <= dueDate) revert ArtSenseV2__RefundOngoing();
        paymentToken.safeTransfer(to, amount);
        emit Withdraw(to, amount);
    }

    /**
     * @dev Owner'ın kontrata ödeme tokeni deposit etmesini sağlar (örn: USDC)
     * @param amount Deposit edilecek miktar
     */
    function deposit(uint256 amount) external onlyOwner {
        if (amount == 0) revert ArtSenseV2__ZeroQuantity();

        // owner önce kontrata approve vermeli:
        paymentToken.safeTransferFrom(_msgSender(), address(this), amount);

        emit Deposit(_msgSender(), amount);
    }

    /**
     * @dev Satış (public mint) açık/kapalı yapılır
     * @param isEnabled true ise satış aktif, false ise pasif
     */
    function setSaleEnabled(bool isEnabled) external onlyOwner {
        saleEnabled = isEnabled;
    }

    /**
     * @dev Cüzdan başına mint sınırını ayarlar
     * @param newLimit Yeni limit
     */
    function setMaxPerWallet(uint256 newLimit) external onlyOwner {
        maxPerWallet = newLimit;
    }

    function setWalletLimitExcludedWallet(address wallet, bool isExcluded) external onlyOwner {
        walletLimitExcludedAddresses[wallet] = isExcluded;
    }

    /**
     * @dev Ödeme tokenini değiştirir (ör. farklı USDC adresi)
     * @param newToken Yeni ödeme token adresi
     */
    function setPaymentToken(address newToken) external onlyOwner {
        if (newToken == address(0)) revert ArtSenseV2__ZeroAddress();
        paymentToken = IERC20(newToken);
        paymentTokenDecimals = IERC20Decimals(newToken).decimals();
        if (paymentTokenDecimals != 6) revert ArtSenseV2__InvalidPaymentTokenDecimals();
    }

    /**
     * @dev Tranche miktarlarını günceller
     * @param q1 t1 miktarı
     * @param q2 t2 miktarı
     */
    function setSaleQuantities(uint256 q1, uint256 q2) external onlyOwner {
        if (q1 + q2 != PUBLIC_SUPPLY) revert ArtSenseV2__TierQuantityMismatch();
        preSaleQuantity = q1;
        openSaleQuantity = q2;
    }

    /**
     * @dev Tranche fiyatlarını günceller
     * @param p1 1. tranche fiyatı
     * @param p2 2. tranche fiyatı
     */
    function setSalePrices(uint256 p1, uint256 p2) external onlyOwner {
        preSalePrice = p1;
        openSalePrice = p2;
    }

    /**
     * @dev İade (refund) parametrelerini günceller
     * @param refundFeeBps_ İade işleminden alınacak fee (basis points)
     */
    function setRefundParams(uint96 refundFeeBps_) external onlyOwner {
        if (refundFeeBps_ >= BPS_DENOM) revert ArtSenseV2__RefundFeeTooHigh();
        refundFeeBps = refundFeeBps_;
    }

    /**
     * @dev Son işlem tarihini günceller
     * @param dueDate_ Yeni son işlem tarihi (timestamp)
     */
    function setDueDate(uint256 dueDate_) external onlyOwner {
        if (dueDate_ <= block.timestamp) revert ArtSenseV2__DueDateInPast();
        dueDate = dueDate_;
    }

    /**
     * @dev Müzayede sonrası her bir token için ödenecek varsayılan nihai ödeme tutarını ayarlar
     * @param amount Her token için ödenecek paymentToken miktarı (örn: USDC, 6 decimals)
     */
    function setAuctionProceeds(uint256 amount) external onlyOwner {
        if (amount == 0) revert ArtSenseV2__ZeroQuantity();
        auctionProceedsPerToken = amount;
    }

    /**
     * @dev Kontrat seviyesi metadata URI'ını ayarlar (OpenSea vb. için)
     * @param newContractURI Yeni kontrat URI'ı
     */
    function setBaseContractURI(string calldata newContractURI) external onlyOwner {
        _baseContractURI = newContractURI;
        emit ContractURIUpdated(newContractURI);
    }

    /**
     * @dev Tüm tokenlar için ortak metadata URI'ını ayarlar
     * @param newBaseTokenURI Yeni token URI'ı
     */
    function setBaseTokenURIs(string calldata newBaseTokenURI, string calldata newFinalTokenURI) external onlyOwner {
        _baseTokenURI = newBaseTokenURI;
        _finalTokenURI = newFinalTokenURI;
        // EIP-4906: Tüm tokenların metadata'sının güncellendiğini bildir
        uint256 totalSupply_ = totalSupply();
        if (totalSupply_ > 0) {
            emit BatchMetadataUpdate(0, totalSupply_ - 1);
        }
    }

    /**
     * @dev Sözleşmeyi durdurur (pause) — yalnızca owner
     */
    function pause() external onlyOwner {
        _pause();
    }

    /**
     * @dev Sözleşmeyi tekrar aktif eder (unpause) — yalnızca owner
     */
    function unpause() external onlyOwner {
        _unpause();
    }

    /**
     * @dev Şu an public mint için uygulanacak tek bir tokenın fiyatı
     * @return price Anlık tranche fiyatı
     */
    function currentPrice() external view returns (uint256) {
        (uint256 price,) = _currentTrancheInfo(publicMinted, 1);
        return price;
    }

    /**
     * @dev Kontrat seviyesi metadata URI'ını döner (OpenSea vb. için)
     * @return Kontrat metadata URI'ı
     */
    function contractURI() external view returns (string memory) {
        return _baseContractURI;
    }

    /**
     * @dev Belirtilen tokenId için metadata URI'ını döner
     * @param tokenId Sorgulanacak tokenId
     * @return Token metadata URI'ı
     */
    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        if (!_exists(tokenId)) revert URIQueryForNonexistentToken();
        return tokenInfo[tokenId].proceedStatus ? _finalTokenURI : _baseTokenURI;
    }

    /**
     * @dev İade edilmiş (kontratta bulunan) tokenId listesini döner
     * @return Array içinde tokenId'ler
     */
    function getRefundedTokens() external view returns (uint256[] memory) {
        return refundedTokens;
    }

    /**
     * @dev Belirli bir adresin sahip olduğu tüm tokenId'leri döner
     * @param owner_ Sorgulanacak adres
     * @return tokenIds Sahip olunan tokenId dizisi
     */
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

    /**
     * @dev Mint edilmiş tüm tokenların owner bilgilerini döner
     * @return owners TokenId sırasına göre owner adresleri
     */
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

    // // NOTE: bu fonksiyon mint sürecinde de kullanıldığı için kendi internal check fonksiyonumuzu yazıp transferFromları override ederek içine koymalıyız.
    // function _beforeTokenTransfers(address from, address to, uint256 startTokenId, uint256 quantity) internal override {
    //     if (!(from == owner() || from == address(this))) {
    //         // Kullanıcı -> kontrat transferi sadece refund() akışı sırasında serbest
    //         if (!refundInProgress) revert ArtSenseV2__RefundTransferOnly();
    //         if (tokenInfo[startTokenId].proceedStatus) revert ArtSenseV2__UntransferrableToken();
    //     }

    //     super._beforeTokenTransfers(from, to, startTokenId, quantity);
    // }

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

    function _transferPrechecks(address from, uint256 tokenId) internal view {
        if (!(from == owner() || from == address(this))) {
            // Kullanıcı -> kontrat transferi sadece refund() akışı sırasında serbest
            if (!refundInProgress) revert ArtSenseV2__RefundTransferOnly();
            if (tokenInfo[tokenId].proceedStatus) revert ArtSenseV2__UntransferrableToken();
        }
    }

    /**
     * @dev Interface destek bilgisini döner
     * @param interfaceId Sorgulanan interface id
     * @return true ise destekleniyor
     */
    function supportsInterface(bytes4 interfaceId) public view override(ERC721A) returns (bool) {
        // EIP-4906 interface ID: 0x49064906
        return interfaceId == bytes4(0x49064906) || super.supportsInterface(interfaceId);
    }
}
