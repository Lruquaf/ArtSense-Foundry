// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ERC721A} from "erc721a/contracts/ERC721A.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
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
contract ArtSenseV2 is ERC721A, Ownable, ReentrancyGuard, Pausable, IERC4906 {
    using SafeERC20 for IERC20;

    // --- Custom Errors ---
    error ZeroAddress();
    error InvalidPaymentTokenDecimals();
    error MaxSupplyZero();
    error SupplyMismatch();
    error DueDateInPast();
    error RefundFeeTooHigh();
    error TierQuantityMismatch();
    error ZeroQuantity();
    error ReserveExceeded();
    error SaleOff();
    error WalletLimitExceeded();
    error PublicSoldOut();
    error RefundEnded();
    error NotOwner();
    error NotRefundable();
    error InsufficientBalance();
    error RefundOngoing();
    error ProceedsNotAvailableYet();
    error ProceedsNotSet();
    error ProceedsAlreadyPaid();
    error OnlyTransferToContract();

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
    // NOTE: tier bilgilerini Tier isimli bir struct arrayinde tutarak ileride kullanılacak contract factory için parameterize edebiliriz.
    // 1. tranche (tier) limiti
    uint256 public tier1quantity;
    // 2. tranche (tier) limiti
    uint256 public tier2quantity;

    // --- Her tranche için fiyatlar (payment token cinsinden) ---
    uint256 public priceTier1;
    uint256 public priceTier2;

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

    // --- Token başına ödenen fiyat kaydı ---
    // Her tokenId için kullanıcı tarafından ödenen fiyat (refund için kullanılır)
    mapping(uint256 => uint256) public pricePaid;

    // --- Cüzdan başına limit ---
    uint256 public maxPerWallet;

    // --- İade edilmiş (kontrata aktarılan) token takibi ---
    // Kontrata aktarılmış (refunded) tokenId'lerin listesi
    uint256[] public refundedTokens;

    // --- Metadata URI'ları ---
    // Kontrat seviyesi metadata URI'ı (OpenSea vb. için)
    string private _baseContractURI;
    // Tüm tokenlar için ortak metadata URI'ı
    string private _baseTokenURI;

    /// @dev Müzayede sonrası her bir token için ödenecek varsayılan nihai ödeme (paymentToken cinsinden, tüm tokenlar için ortak)
    uint256 public auctionProceedsPerToken;

    /// @dev Bir token için nihai ödemenin hangi şekilde yapıldığını gösterir
    enum ProceedsStatus {
        None, // henüz hiç ödeme yapılmadı
        Onchain, // ödeme kontrat üzerinden paymentToken ile on-chain yapıldı
        Offchain // ödeme kontrat dışı (off-chain) yapıldı, sadece kayıt tutulur
    }

    /// @dev Her tokenId için nihai ödeme durumunu tutan yapı
    struct TokenProceeds {
        ProceedsStatus status; // ilgili tokenId için ödeme durumu
    }

    /// @dev Her tokenId'nin nihai ödeme durumunu (on-chain / off-chain / ödenmedi) takip eden mapping
    mapping(uint256 => TokenProceeds) public tokenProceeds;

    // --- EVENTS ---
    event Minted(address indexed buyer, uint256 quantity, uint256 totalPaidUSDC, uint256 publicMintedAfter);
    event Refunded(address indexed owner, uint256 tokenId, uint256 usdcAmount);
    event BoughtRefunded(address indexed buyer, uint256 tokenId, uint256 paid);
    event OwnerMinted(address indexed to, uint256 quantity);
    event Withdraw(address indexed to, uint256 usdcAmount);
    event Deposit(address indexed from, uint256 amount);
    event ContractURIUpdated(string newURI);
    event AuctionProceedsSet(uint256 amount);
    event ProceedsPaid(address indexed user, uint256 indexed tokenId, uint256 amount, ProceedsStatus status);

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
        uint256 tier1qty_,
        uint256 tier2qty_,
        uint256 priceTier1_,
        uint256 priceTier2_
    ) ERC721A(name_, symbol_) Ownable(msg.sender) {
        if (paymentToken_ == address(0)) revert ZeroAddress();
        paymentToken = IERC20(paymentToken_);
        paymentTokenDecimals = IERC20Decimals(paymentToken_).decimals();
        if (paymentTokenDecimals != 6) revert InvalidPaymentTokenDecimals();

        if (maxSupply_ == 0) revert MaxSupplyZero();
        if (reserveSupply_ + publicSupply_ != maxSupply_) revert SupplyMismatch();
        MAX_SUPPLY = maxSupply_;
        RESERVE_SUPPLY = reserveSupply_;
        PUBLIC_SUPPLY = publicSupply_;

        if (dueDate_ <= block.timestamp) revert DueDateInPast();
        dueDate = dueDate_;

        if (refundFeeBps_ >= BPS_DENOM) revert RefundFeeTooHigh();
        refundFeeBps = refundFeeBps_;
        maxPerWallet = maxPerWallet_;

        if (tier1qty_ + tier2qty_ != publicSupply_) revert TierQuantityMismatch();
        tier1quantity = tier1qty_;
        tier2quantity = tier2qty_;
        priceTier1 = priceTier1_;
        priceTier2 = priceTier2_;
    }

    /**
     * @dev Satış (public mint) açık/kapalı yapılır
     * @param enabled true ise satış aktif, false ise pasif
     */
    function setSaleEnabled(bool enabled) external onlyOwner {
        saleEnabled = enabled;
    }

    /**
     * @dev Cüzdan başına mint sınırını ayarlar
     * @param newLimit Yeni limit
     */
    function setMaxPerWallet(uint256 newLimit) external onlyOwner {
        maxPerWallet = newLimit;
    }

    /**
     * @dev Ödeme tokenini değiştirir (ör. farklı USDC adresi)
     * @param newToken Yeni ödeme token adresi
     */
    function setPaymentToken(address newToken) external onlyOwner {
        if (newToken == address(0)) revert ZeroAddress();
        paymentToken = IERC20(newToken);
        paymentTokenDecimals = IERC20Decimals(newToken).decimals();
        if (paymentTokenDecimals != 6) revert InvalidPaymentTokenDecimals();
    }

    /**
     * @dev Tranche miktarlarını günceller
     * @param t1 t1 miktarı
     * @param t2 t2 miktarı
     */
    function setTierQuantities(uint256 t1, uint256 t2) external onlyOwner {
        if (t1 + t2 != PUBLIC_SUPPLY) revert TierQuantityMismatch();
        tier1quantity = t1;
        tier2quantity = t2;
    }

    /**
     * @dev Tranche fiyatlarını günceller
     * @param t1 1. tranche fiyatı
     * @param t2 2. tranche fiyatı
     */
    function setTranchePrices(uint256 t1, uint256 t2) external onlyOwner {
        priceTier1 = t1;
        priceTier2 = t2;
    }

    /**
     * @dev İade (refund) parametrelerini günceller
     * @param refundFeeBps_ İade işleminden alınacak fee (basis points)
     */
    function setRefundParams(uint96 refundFeeBps_) external onlyOwner {
        if (refundFeeBps_ >= BPS_DENOM) revert RefundFeeTooHigh();
        refundFeeBps = refundFeeBps_;
    }

    /**
     * @dev Son işlem tarihini günceller
     * @param dueDate_ Yeni son işlem tarihi (timestamp)
     */
    function setDueDate(uint256 dueDate_) external onlyOwner {
        if (dueDate_ <= block.timestamp) revert DueDateInPast();
        dueDate = dueDate_;
    }

    /**
     * @dev Müzayede sonrası her bir token için ödenecek varsayılan nihai ödeme tutarını ayarlar
     * @param amount Her token için ödenecek paymentToken miktarı (örn: USDC, 6 decimals)
     */
    function setAuctionProceeds(uint256 amount) external onlyOwner {
        if (amount == 0) revert ZeroQuantity();
        auctionProceedsPerToken = amount;

        emit AuctionProceedsSet(amount);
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
    function setBaseTokenURI(string calldata newBaseTokenURI) external onlyOwner {
        _baseTokenURI = newBaseTokenURI;
        // EIP-4906: Tüm tokenların metadata'sının güncellendiğini bildir
        uint256 totalSupply_ = totalSupply();
        if (totalSupply_ > 0) {
            emit BatchMetadataUpdate(0, totalSupply_ - 1);
        }
    }

    /**
     * @dev Owner için rezervden mint yapar
     * @param to Hedef adres
     * @param quantity Mint edilecek adet
     */
    function ownerMint(address to, uint256 quantity) external onlyOwner {
        if (quantity == 0) revert ZeroQuantity();
        if (reservedMinted + quantity > RESERVE_SUPPLY) revert ReserveExceeded();
        reservedMinted += quantity;
        _mint(to, quantity);
        emit OwnerMinted(to, quantity);
    }

    /**
     * @dev Eğer refunded token varsa satın alır, yoksa normal mint yapar
     * @param quantity İstenen adet
     */
    function purchase(uint256 quantity) external nonReentrant whenNotPaused {
        if (!(saleEnabled && block.timestamp < dueDate)) revert SaleOff();
        if (quantity == 0) revert ZeroQuantity();
        if (balanceOf(_msgSender()) + quantity > maxPerWallet) revert WalletLimitExceeded();

        uint256 refundedCount = refundedTokens.length;
        uint256 fromRefunded = refundedCount < quantity ? refundedCount : quantity;
        uint256 fromMint = quantity - fromRefunded;

        // Sadece yeni mint edilecek miktarı kontrol et
        if (publicMinted + fromMint > PUBLIC_SUPPLY) revert PublicSoldOut();

        uint256 totalCost = 0;

        // 1. Önce refunded tokenları satın al
        if (fromRefunded > 0) {
            (uint256 pricePerToken,) = _currentTrancheInfo(publicMinted, 1);
            totalCost += pricePerToken * fromRefunded;

            // Refunded tokenları transfer et
            for (uint256 i = 0; i < fromRefunded; i++) {
                uint256 tokenId = refundedTokens[refundedTokens.length - 1];
                pricePaid[tokenId] = pricePerToken;
                refundedTokens.pop();
                _approve(_msgSender(), tokenId);
                transferFrom(address(this), _msgSender(), tokenId);
                emit BoughtRefunded(_msgSender(), tokenId, pricePerToken);
            }
        }

        // 2. Gerekirse normal mint yap
        if (fromMint > 0) {
            uint256 mintCost = computeTotalPrice(publicMinted, fromMint);
            totalCost += mintCost;

            uint256 startTokenId = _nextTokenId();
            _mint(_msgSender(), fromMint);

            // Her mint edilen token için fiyat kaydet
            uint256 remaining = fromMint;
            uint256 cursorPublic = publicMinted;
            uint256 tokenId = startTokenId;

            while (remaining > 0) {
                (uint256 tranchePrice, uint256 canTake) = _currentTrancheInfo(cursorPublic, remaining);
                for (uint256 i = 0; i < canTake; i++) {
                    pricePaid[tokenId] = tranchePrice;
                    tokenId++;
                }
                cursorPublic += canTake;
                remaining -= canTake;
            }

            publicMinted += fromMint;
            emit Minted(_msgSender(), fromMint, mintCost, publicMinted);
        }

        // Toplam ödemeyi kullanıcıdan çek
        paymentToken.safeTransferFrom(_msgSender(), address(this), totalCost);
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
        if (nextIndex <= tier1quantity) {
            price = priceTier1;
            uint256 left = tier1quantity - mintedPublicSoFar;
            canTake = left < want ? left : want;
        } else {
            price = priceTier2;
            uint256 left = PUBLIC_SUPPLY - mintedPublicSoFar;
            canTake = left < want ? left : want;
        }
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
     * @dev Web2 üzerinden alım yapan kullanıcılar için owner'ın mint yapmasını sağlar
     * @param to NFT alacak kullanıcının adresi
     * @param quantity Mint edilecek adet
     */
    function mintForWeb2User(address to, uint256 quantity) external onlyOwner {
        if (to == address(0)) revert ZeroAddress();
        if (quantity == 0) revert ZeroQuantity();
        if (!(saleEnabled && block.timestamp < dueDate)) revert SaleOff();
        if (balanceOf(to) + quantity > maxPerWallet) revert WalletLimitExceeded();

        uint256 refundedCount = refundedTokens.length;
        uint256 fromRefunded = refundedCount < quantity ? refundedCount : quantity;
        uint256 fromMint = quantity - fromRefunded;

        // Sadece yeni mint edilecek miktarı kontrol et
        if (publicMinted + fromMint > PUBLIC_SUPPLY) revert PublicSoldOut();

        // 1. Önce refunded tokenları transfer et (+ pricePaid kaydı)
        if (fromRefunded > 0) {
            // purchase() ile aynı fiyat yaklaşımı: o anki tranche fiyatını kullan
            (uint256 pricePerToken,) = _currentTrancheInfo(publicMinted, 1);

            for (uint256 i = 0; i < fromRefunded; i++) {
                uint256 tokenId = refundedTokens[refundedTokens.length - 1];
                refundedTokens.pop();

                pricePaid[tokenId] = pricePerToken;

                _approve(_msgSender(), tokenId);
                transferFrom(address(this), to, tokenId);

                emit BoughtRefunded(to, tokenId, 0);
            }
        }

        // 2. Gerekirse normal mint yap (+ pricePaid kaydı)
        if (fromMint > 0) {
            // Web2’de ücret offchain tahsil ediliyor olabilir; yine de token bazlı fiyatı zincire yazıyoruz
            uint256 startTokenId = _nextTokenId();
            _mint(to, fromMint);

            uint256 remaining = fromMint;
            uint256 cursorPublic = publicMinted;
            uint256 tokenId = startTokenId;

            while (remaining > 0) {
                (uint256 tranchePrice, uint256 canTake) = _currentTrancheInfo(cursorPublic, remaining);
                for (uint256 i = 0; i < canTake; i++) {
                    pricePaid[tokenId] = tranchePrice;
                    tokenId++;
                }
                cursorPublic += canTake;
                remaining -= canTake;
            }

            publicMinted += fromMint;
        }

        // Toplam maliyeti emit etmek istersen computeTotalPrice(publicMinted_before, fromMint) ile hesaplayabiliriz.
        emit Minted(to, quantity, 0, publicMinted);
    }

    /**
     * @dev Web2 üzerinden refund yapmak isteyen kullanıcının NFT'sini kontrata geri gönderir
     * @param tokenId İade edilecek tokenId
     */

    function refundForWeb2User(uint256 tokenId, bool refundWithPaymentToken) external onlyOwner {
        if (block.timestamp > dueDate) revert RefundEnded();
        uint256 paid = pricePaid[tokenId];
        if (paid == 0) revert NotRefundable();

        address user = ownerOf(tokenId);

        // Owner olarak transferi başlat (kullanıcının approve etmesine gerek yok)
        _approve(msg.sender, tokenId);
        transferFrom(user, address(this), tokenId);
        pricePaid[tokenId] = 0;
        refundedTokens.push(tokenId);

        if (refundWithPaymentToken) {
            // Kesinti hesapla
            uint256 fee = (paid * refundFeeBps) / BPS_DENOM;
            uint256 refundAmount = paid - fee;

            paymentToken.safeTransfer(user, refundAmount);
            emit Refunded(user, tokenId, refundAmount);
        } else {
            emit Refunded(user, tokenId, 0);
        }
    }

    /**
     * @dev Kullanıcının tokenını kontrata iade etmesini sağlar
     * @dev Kullanıcı öncelikle kontratı token için approve etmelidir veya kendisi transfer başlatmalıdır
     * @param tokenId İade edilecek tokenId
     */
    function refund(uint256 tokenId) external whenNotPaused {
        if (block.timestamp > dueDate) revert RefundEnded();
        uint256 paid = pricePaid[tokenId];
        if (paid == 0) revert NotRefundable();

        // Kesinti hesapla
        uint256 fee = (paid * refundFeeBps) / BPS_DENOM;
        uint256 refundAmount = paid - fee;

        // transferFrom kullanılıyor; kullanıcı ya approve etmeli ya da transferi kendisi başlatmalıdır
        transferFrom(_msgSender(), address(this), tokenId);
        pricePaid[tokenId] = 0; // ödendi kaydını temizle
        refundedTokens.push(tokenId); // refunded listesine ekle

        paymentToken.safeTransfer(_msgSender(), refundAmount);
        emit Refunded(_msgSender(), tokenId, refundAmount);
    }

    /**
     * @dev Kontrattaki ödeme tokenlerini owner'a çeker (refund dönemi bittikten sonra)
     * @param to Hangi adrese çekileceği
     * @param amount Çekilecek miktar
     */
    // NOTE: withdraw işlemi için zaman kısıtına gerek var mı? artık istediğimiz zaman usdc deposit yapabiliriz çünkü.
    function withdraw(address to, uint256 amount) external onlyOwner {
        if (to == address(0)) revert ZeroAddress();
        uint256 bal = paymentToken.balanceOf(address(this));
        if (bal < amount) revert InsufficientBalance();
        if (block.timestamp <= dueDate) revert RefundOngoing();
        paymentToken.safeTransfer(to, amount);
        emit Withdraw(to, amount);
    }

    /**
     * @dev Owner'ın kontrata ödeme tokeni deposit etmesini sağlar (örn: USDC)
     * @param amount Deposit edilecek miktar
     */
    function deposit(uint256 amount) external onlyOwner {
        if (amount == 0) revert ZeroQuantity();

        // owner önce kontrata approve vermeli:
        paymentToken.safeTransferFrom(_msgSender(), address(this), amount);

        emit Deposit(_msgSender(), amount);
    }

    // NOTE: pull payment pattern yapılabilir uzun vade için.
    /**
     * @dev dueDate sonrasında, ilgili token için nihai ödemeyi on-chain olarak kullanıcıya yapar ve NFT'yi yakar
     * @notice Bu fonksiyon sadece owner tarafından çağrılır; ödeme kontrat bakiyesi üzerinden yapılır
     * @param tokenId Nihai ödemesi yapılacak ve yakılacak tokenId
     */
    function payProceedsOnchainAndBurn(uint256 tokenId) external nonReentrant onlyOwner {
        if (block.timestamp <= dueDate) revert ProceedsNotAvailableYet();
        if (auctionProceedsPerToken == 0) revert ProceedsNotSet();
        // NOTE: proceedsStatus, pricePaid, soldStatus gibi verileri onchain üzerinde tokenId'ye bağlı bir struct olarak tutmak mantıklı olacaktır.
        TokenProceeds storage info = tokenProceeds[tokenId];
        if (info.status != ProceedsStatus.None) revert ProceedsAlreadyPaid();

        address user = ownerOf(tokenId);
        uint256 amount = auctionProceedsPerToken;

        // Kontratta yeterli USDC var mı?
        uint256 bal = paymentToken.balanceOf(address(this));
        if (bal < amount) revert InsufficientBalance();

        // Önce durum güncelle
        info.status = ProceedsStatus.Onchain;

        // NFT'yi yak
        _burn(tokenId);

        // Kullanıcıya ödeme yap
        paymentToken.safeTransfer(user, amount);

        emit ProceedsPaid(user, tokenId, amount, ProceedsStatus.Onchain);
    }

    /**
     * @dev dueDate sonrasında, ilgili token için nihai ödemenin off-chain yapıldığını işaretler ve NFT'yi yakar
     * @notice Bu fonksiyon, ödeme kontrat dışı (ör. banka/havale) yapıldıktan sonra sadece on-chain kayıt ve burn için kullanılır
     * @param tokenId Off-chain ödemesi tamamlanmış ve yakılacak tokenId
     */
    function markProceedsPaidOffchainAndBurn(uint256 tokenId) external onlyOwner {
        if (block.timestamp <= dueDate) revert ProceedsNotAvailableYet();
        if (auctionProceedsPerToken == 0) revert ProceedsNotSet();

        TokenProceeds storage info = tokenProceeds[tokenId];
        if (info.status != ProceedsStatus.None) revert ProceedsAlreadyPaid();

        address user = ownerOf(tokenId);
        uint256 amount = auctionProceedsPerToken;

        // Durum güncelle
        info.status = ProceedsStatus.Offchain;

        // NFT'yi yak
        _burn(tokenId);

        // On-chain ödeme yok, sadece event + durum
        emit ProceedsPaid(user, tokenId, amount, ProceedsStatus.Offchain);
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
        return _baseTokenURI;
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

    /**
     * @dev override edilmiş transferFrom: kullanıcıların kendi tokenlarını sözleşmeye transferi(geri ödemeler için) dışında,
     * yalnızca owner veya kontratın kendisi transfer başlatabilir
     * @param from Gönderen adres
     * @param to Alıcı adres
     * @param tokenId Transfer edilecek tokenId
     */
    function transferFrom(address from, address to, uint256 tokenId) public payable override whenNotPaused {
        // Normal kullanıcıların kendi tokenlarını sözleşmeye (geri ödemeler için) transfer etmelerine izin ver,
        // aksi takdirde kısıtlamayı koru (yalnızca sözleşme sahibi veya sözleşme transferi başlatabilir).
        if (!(from == owner() || from == address(this))) {
            if (to != address(this)) revert OnlyTransferToContract();
        }
        super.transferFrom(from, to, tokenId);
    }

    /**
     * @dev override edilmiş safeTransferFrom: kullanıcıların kendi tokenlarını sözleşmeye transferi(geri ödemeler için) dışında,
     * yalnızca owner veya kontratın kendisi transfer başlatabilir
     * @param from Gönderen adres
     * @param to Alıcı adres
     * @param tokenId Transfer edilecek tokenId
     */
    function safeTransferFrom(address from, address to, uint256 tokenId) public payable override whenNotPaused {
        // Normal kullanıcıların kendi tokenlarını sözleşmeye (geri ödemeler için) transfer etmelerine izin ver,
        // aksi takdirde kısıtlamayı koru (yalnızca sözleşme sahibi veya sözleşme transferi başlatabilir).
        if (!(from == owner() || from == address(this))) {
            if (to != address(this)) revert OnlyTransferToContract();
        }
        if (ownerOf(tokenId) != from) revert NotOwner();
        super.safeTransferFrom(from, to, tokenId);
    }

    /**
     * @dev override edilmiş safeTransferFrom: kullanıcıların kendi tokenlarını sözleşmeye transferi(geri ödemeler için) dışında,
     * yalnızca owner veya kontratın kendisi transfer başlatabilir
     * @param from Gönderen adres
     * @param to Alıcı adres
     * @param tokenId Transfer edilecek tokenId
     */
    function safeTransferFrom(
        address from,
        address to,
        uint256 tokenId,
        bytes memory /* data */
    )
        public
        payable
        override
        whenNotPaused
    {
        // Normal kullanıcıların kendi tokenlarını sözleşmeye (geri ödemeler için) transfer etmelerine izin ver,
        // aksi takdirde kısıtlamayı koru (yalnızca sözleşme sahibi veya sözleşme transferi başlatabilir).
        if (!(from == owner() || from == address(this))) {
            if (to != address(this)) revert OnlyTransferToContract();
        }
        if (ownerOf(tokenId) != from) revert NotOwner();
        super.safeTransferFrom(from, to, tokenId, "");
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
     * @dev Interface destek bilgisini döner
     * @param interfaceId Sorgulanan interface id
     * @return true ise destekleniyor
     */
    function supportsInterface(bytes4 interfaceId) public view override(ERC721A) returns (bool) {
        // EIP-4906 interface ID: 0x49064906
        return interfaceId == bytes4(0x49064906) || super.supportsInterface(interfaceId);
    }
}
