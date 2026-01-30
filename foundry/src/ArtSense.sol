// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import "erc721a/contracts/ERC721A.sol";
import "@openzeppelin/contracts/access/Ownable2Step.sol";

/**
 * @title ArtSense
 * @author Dashone Tech
 * @notice Web2 üzerinden yönetilen alım/iade süreçleri için tasarlanmış, owner kontrollü ERC721A koleksiyonu.
 * @dev
 * - Mint ve refund işlemleri yalnızca kontrat sahibi (owner) tarafından tetiklenir; ödeme/iade işlemleri off-chain yürütülür.
 * - Refunded token’lar kontrat üzerinde tutulur ve yeni web2 satışlarında öncelikle bu token’lar yeniden dağıtılır.
 * - Müzayede (auction) sonrası ödemeler peyderpey yapılabilir; süreç tamamen bittiğinde owner global bir bayrak ile
 *   “tüm tokenlar ödendi / süreç tamamlandı” durumuna geçer.
 * - Global bayrak değiştiğinde EIP-4906 uyumlu `BatchMetadataUpdate` olayı yayınlanır; marketplace’lerin metadata’yı
 *   yeniden çekmesi hedeflenir.
 */

contract ArtSense is ERC721A, Ownable2Step {
    // -------------------- GLOBAL VARIABLES --------------------

    /// Koleksiyonun maksimum toplam arzı (reserve + public toplamına eşittir).
    uint256 public MAX_SUPPLY;
    /// Owner için ayrılmış (reserve) arz.
    uint256 public RESERVE_SUPPLY;
    /// Web2 kullanıcıları için ayrılmış public arz.
    uint256 public PUBLIC_SUPPLY;

    /// Public tarafta bugüne kadar mint edilen token adedi.
    uint256 public publicMinted;
    /// Reserve tarafta bugüne kadar mint edilen token adedi.
    uint256 public reservedMinted;

    /// Bir cüzdanın sahip olabileceği maksimum token adedi.
    uint256 public maxPerWallet;

    /// Müzayede süreci tamamlanmadan önce kullanılacak base token URI.
    string public baseTokenURIUnsettled;
    /// Müzayede süreci tamamen tamamlandıktan sonra kullanılacak base token URI.
    string public baseTokenURISettled;

    /// Koleksiyon seviyesinde metadata için kontrat URI (örn. OpenSea contract metadata).
    string public baseContractURI;

    /// Refund edilip kontrata geri alınmış tokenId’lerin LIFO (stack) mantığıyla tutulduğu liste.
    uint256[] public refundedTokens;

    /// Cüzdan bazlı “ödemesi yapılmış token sayısı” kaydı.
    mapping(address => uint256) public auctionPaymentCount;

    /// Müzayede sonrası tüm ödeme süreçlerinin tamamlandığını belirten global bayrak.
    bool public auctionFullySettled;

    // -------------------- EVENTS --------------------

    event OwnerMinted(address indexed to, uint256 quantity, uint256 totalReservedMinted);
    event Web2UserMinted(address indexed to, uint256 quantity, uint256 fromRefunded, uint256 fromMint);
    event Web2UserRefunded(address indexed user, uint256 indexed tokenId);

    event AuctionPaymentStatusUpdated(address indexed tokenOwner, uint256 paymentCount);

    event AuctionFullySettledUpdated(bool oldValue, bool newValue);

    event BatchMetadataUpdate(uint256 _fromTokenId, uint256 _toTokenId);

    event MaxPerWalletUpdated(uint256 oldLimit, uint256 newLimit);
    event ContractURIUpdated(string oldContractURI, string newContractURI);

    event TokenURIsUpdated(string oldUnsettled, string newUnsettled, string oldSettled, string newSettled);

    /**
     * @notice Kontratı oluşturur ve arz/URI parametrelerini ayarlar.
     * @dev `reserveSupply + publicSupply == maxSupply` olmalıdır.
     * @param name_ Koleksiyon adı.
     * @param symbol_ Koleksiyon sembolü.
     * @param maxSupply_ Maksimum arz.
     * @param reserveSupply_ Owner için ayrılan arz.
     * @param publicSupply_ Web2 kullanıcıları için ayrılan arz.
     * @param maxPerWallet_ Cüzdan başına maksimum sahiplik limiti.
     * @param baseTokenURIUnsettled_ Settlement öncesi base token URI.
     * @param baseTokenURISettled_ Settlement sonrası base token URI.
     * @param baseContractURI_ Kontrat seviyesi metadata URI.
     */

    constructor(
        string memory name_,
        string memory symbol_,
        uint256 maxSupply_,
        uint256 reserveSupply_,
        uint256 publicSupply_,
        uint256 maxPerWallet_,
        string memory baseTokenURIUnsettled_,
        string memory baseTokenURISettled_,
        string memory baseContractURI_
    ) ERC721A(name_, symbol_) Ownable(msg.sender) {
        require(maxSupply_ > 0, "maxSupply=0");
        require(reserveSupply_ + publicSupply_ == maxSupply_, "supply mismatch");

        MAX_SUPPLY = maxSupply_;
        RESERVE_SUPPLY = reserveSupply_;
        PUBLIC_SUPPLY = publicSupply_;

        maxPerWallet = maxPerWallet_;
        baseTokenURIUnsettled = baseTokenURIUnsettled_;
        baseTokenURISettled = baseTokenURISettled_;
        baseContractURI = baseContractURI_;

        auctionFullySettled = false;
    }

    // -------------------- ADMIN SETTERS --------------------

    /**
     * @notice Cüzdan başına maksimum token limitini günceller.
     * @dev Sadece owner çağırabilir.
     * @param newLimit Yeni limit değeri.
     */
    function setMaxPerWallet(uint256 newLimit) external onlyOwner {
        uint256 oldLimit = maxPerWallet;
        maxPerWallet = newLimit;
        emit MaxPerWalletUpdated(oldLimit, newLimit);
    }

    /**
     * @notice Settlement öncesi/sonrası base token URI değerlerini günceller.
     * @dev Sadece owner çağırabilir. Marketplace’lerin yeniden çekmesi için `BatchMetadataUpdate` yayınlanır.
     * @param newUnsettled Yeni unsettled base token URI.
     * @param newSettled Yeni settled base token URI.
     */
    function setTokenURIs(string memory newUnsettled, string memory newSettled) external onlyOwner {
        string memory oldU = baseTokenURIUnsettled;
        string memory oldS = baseTokenURISettled;

        baseTokenURIUnsettled = newUnsettled;
        baseTokenURISettled = newSettled;

        emit TokenURIsUpdated(oldU, newUnsettled, oldS, newSettled);
        emit BatchMetadataUpdate(0, type(uint256).max);
    }

    /**
     * @notice Contract-level metadata URI değerini günceller.
     * @dev Sadece owner çağırabilir.
     * @param newContractURI Yeni contract URI.
     */
    function setContractURI(string memory newContractURI) external onlyOwner {
        string memory oldContractURI = baseContractURI;
        baseContractURI = newContractURI;
        emit ContractURIUpdated(oldContractURI, newContractURI);
    }

    /**
     * @notice Müzayede/ödeme sürecinin tamamen tamamlandığını belirten global bayrağı günceller.
     * @dev
     * - Sadece owner çağırabilir.
     * - Değer değiştiğinde `BatchMetadataUpdate` yayınlanır; tüm tokenların metadata’sının yenilenmesi hedeflenir.
     * @param newValue Yeni settlement değeri.
     */
    function setAuctionFullySettled(bool newValue) external onlyOwner {
        bool oldValue = auctionFullySettled;
        require(oldValue != newValue, "no change");

        auctionFullySettled = newValue;

        emit AuctionFullySettledUpdated(oldValue, newValue);
        emit BatchMetadataUpdate(0, type(uint256).max);
    }

    // -------------------- METADATA --------------------

    /**
     * @notice Verilen tokenId için token URI döndürür.
     * @dev
     * - `auctionFullySettled == false` ise `baseTokenURIUnsettled` döner.
     * - `auctionFullySettled == true` ise `baseTokenURISettled` döner.
     * @param tokenId URI’si istenen tokenId.
     * @return Token metadata URI’si.
     */
    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        require(_exists(tokenId), "token not exist");
        return auctionFullySettled ? baseTokenURISettled : baseTokenURIUnsettled;
    }

    /**
     * @notice Contract-level metadata URI döndürür.
     * @return Kontrat metadata URI’si.
     */
    function contractURI() public view returns (string memory) {
        return baseContractURI;
    }

    // -------------------- MINTING --------------------

    /**
     * @notice Reserve arzdan belirtilen adrese mint eder.
     * @dev Sadece owner çağırabilir; `reservedMinted + quantity <= RESERVE_SUPPLY` olmalıdır.
     * @param to Mint edilecek alıcı adres.
     * @param quantity Mint adedi.
     */
    function ownerMint(address to, uint256 quantity) external onlyOwner {
        require(quantity > 0, "qty=0");
        require(reservedMinted + quantity <= RESERVE_SUPPLY, "reserve exceeded");

        reservedMinted += quantity;
        _mint(to, quantity);

        emit OwnerMinted(to, quantity, reservedMinted);
    }

    /**
     * @notice Web2 alımı doğrulanmış kullanıcıya token dağıtımı/minti yapar.
     * @dev
     * - Sadece owner çağırabilir.
     * - Öncelik: kontratta tutulan refunded tokenlar (LIFO).
     * - Refunded token yetmezse kalan miktar yeni mint ile karşılanır (public arzdan düşer).
     * - Ödeme tamamen off-chain yönetilir.
     * @param to Alıcı adres.
     * @param quantity Verilecek toplam token adedi.
     */
    function mintForWeb2User(address to, uint256 quantity) external onlyOwner {
        require(to != address(0), "zero addr");
        require(quantity > 0, "qty=0");
        require(balanceOf(to) + quantity <= maxPerWallet, "wallet limit");

        uint256 refundedCount = refundedTokens.length;
        uint256 fromRefunded = refundedCount < quantity ? refundedCount : quantity;
        uint256 fromMint = quantity - fromRefunded;

        require(publicMinted + fromMint <= PUBLIC_SUPPLY, "public sold out");

        // 1) refunded tokenları transfer et
        if (fromRefunded > 0) {
            for (uint256 i = 0; i < fromRefunded; i++) {
                uint256 tokenId = refundedTokens[refundedTokens.length - 1];
                refundedTokens.pop();

                _approve(_msgSender(), tokenId);
                transferFrom(address(this), to, tokenId);
            }
        }

        // 2) gerekirse mint yap
        if (fromMint > 0) {
            _mint(to, fromMint);
            publicMinted += fromMint;
        }

        emit Web2UserMinted(to, quantity, fromRefunded, fromMint);
    }

    // -------------------- REFUND --------------------

    /**
     * @notice Web2 refund akışında kullanıcıdan tokenı kontrata geri alır.
     * @dev
     * - Sadece owner çağırabilir.
     * - İade ödemesi off-chain yapılır; kontrat yalnızca tokenı custody olarak tutar.
     * @param user Tokenı iade eden kullanıcı adresi.
     * @param tokenId Kontrata alınacak tokenId.
     */
    function refundForWeb2User(address user, uint256 tokenId) external onlyOwner {
        require(user != address(0), "zero addr");
        require(ownerOf(tokenId) == user, "not owner");

        _approve(owner(), tokenId);
        transferFrom(user, address(this), tokenId);

        refundedTokens.push(tokenId);
        emit Web2UserRefunded(user, tokenId);
    }

    /**
     * @notice Kontratın elinde tutulan refunded tokenId listesini döndürür.
     * @return refundedTokens Refunded tokenId dizisi.
     */
    function getRefundedTokens() external view returns (uint256[] memory) {
        return refundedTokens;
    }

    // -------------------- AUCTION PAYMENT COUNT --------------------

    /**
     * @notice Cüzdan bazlı “ödemesi yapılmış token sayısı” bilgisini günceller.
     * @dev
     * - Sadece owner çağırabilir.
     * - TokenId bazlı ödeme takibi yapılmaz; bu fonksiyon bir snapshot değeri yazar.
     * @param tokenOwner Ödeme kaydı güncellenecek cüzdan.
     */
    function setAuctionPaymentStatus(address tokenOwner) external onlyOwner {
        uint256 balance = balanceOf(tokenOwner);
        require(balance > 0, "no tokens owned");

        auctionPaymentCount[tokenOwner] = balance;

        emit AuctionPaymentStatusUpdated(tokenOwner, balance);
    }

    /**
     * @notice Belirtilen cüzdan için kaydedilmiş ödeme sayısını döndürür.
     * @param tokenOwner Sorgulanacak cüzdan adresi.
     * @return paymentCount Kaydedilmiş ödeme sayısı.
     */
    function getAuctionPaymentStatus(address tokenOwner) external view returns (uint256) {
        return auctionPaymentCount[tokenOwner];
    }

    // -------------------- ENUM HELPERS --------------------

    /**
     * @notice Belirtilen adresin sahip olduğu tokenId’leri listeler.
     * @dev
     * - Burn olmadığı varsayımıyla yazılmıştır; yine de `_exists` kontrolü yapılır.
     * @param owner_ Sorgulanacak adres.
     * @return tokenIds Adrese ait tokenId dizisi.
     */
    function tokensOfOwner(address owner_) public view returns (uint256[] memory) {
        uint256 balance = balanceOf(owner_);
        if (balance == 0) return new uint256[](0);

        uint256[] memory tokenIds = new uint256[](balance);
        uint256 index = 0;
        uint256 currentSupply = _nextTokenId();

        for (uint256 tokenId = 0; tokenId < currentSupply && index < balance; tokenId++) {
            if (_exists(tokenId) && ownerOf(tokenId) == owner_) {
                tokenIds[index] = tokenId;
                index++;
            }
        }
        return tokenIds;
    }

    /**
     * @notice Mevcut tüm tokenların sahiplerini token sırasına göre döndürür.
     * @dev
     * - Aynı adres birden fazla token’a sahipse listede birden fazla kez yer alır.
     * @return owners Token sahipleri dizisi.
     */
    function getAllOwners() external view returns (address[] memory) {
        uint256 supply = totalSupply();
        uint256 currentSupply = _nextTokenId();

        address[] memory owners = new address[](supply);
        uint256 index = 0;

        for (uint256 i = 0; i < currentSupply && index < supply; i++) {
            if (_exists(i)) {
                owners[index] = ownerOf(i);
                index++;
            }
        }
        return owners;
    }

    // -------------------- TRANSFER KISITLARI --------------------

    function transferFrom(address from, address to, uint256 tokenId) public payable override onlyOwner {
        super.transferFrom(from, to, tokenId);
    }

    function safeTransferFrom(address from, address to, uint256 tokenId) public payable override onlyOwner {
        super.safeTransferFrom(from, to, tokenId);
    }

    function safeTransferFrom(address from, address to, uint256 tokenId, bytes memory data)
        public
        payable
        override
        onlyOwner
    {
        super.safeTransferFrom(from, to, tokenId, data);
    }

    /**
     * @notice Kontratın desteklediği arayüzleri bildirir.
     * @dev EIP-4906 (0x49064906) desteği dahil edilmiştir.
     * @param interfaceId Sorgulanacak interface id.
     * @return supported Destekleniyorsa true.
     */
    function supportsInterface(bytes4 interfaceId) public view override(ERC721A) returns (bool) {
        return interfaceId == bytes4(0x49064906) || super.supportsInterface(interfaceId);
    }
}
