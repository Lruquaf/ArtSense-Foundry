// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test, console} from "forge-std/Test.sol";

import {ArtSenseV2} from "../../../src/ArtSenseV2Optimized.sol";
import {DeployArtSenseV2Optimized} from "../../../script/DeployArtSenseV2Optimized.s.sol";
import {HelperConfig} from "../../../script/HelperConfig.s.sol";
import {USDCMock} from "../../../src/USDCMock.sol";

contract ArtSenseV2Handler is Test {
    ArtSenseV2 public nft;
    USDCMock public usdc;
    address public owner;
    address[] public users;

    // startTokenId keşfi
    uint256 public nextMintTokenId;

    // Ghost state
    uint256 public actualContractUSDC;
    uint256 public expectedContractUSDC;

    mapping(uint256 => address) public _ghostOwnerOf;
    mapping(uint256 => bool) public _isTracked;
    uint256[] public _trackedTokenIds;

    mapping(uint256 => bool) public _ghostIsReserve;

    uint256[] public inventory; // contract-owned refundable inventory tokenIds (salePrice=0)

    mapping(uint256 => bool) public _proceedsPaid;
    uint256[] public _proceedsPaidTokenIds;

    uint256 public ghostPublicMinted; // tranche ilerleyişini biz takip ediyoruz
    mapping(address => uint256) public ghostUserUSDC; // opsiyonel: takip etmek istersen
    uint256 public ghostContractUSDC; // opsiyonel

    constructor(ArtSenseV2 _nft, USDCMock _usdc, address _owner, address[] memory _users) {
        nft = _nft;
        usdc = _usdc;
        owner = _owner;
        users = _users;
    }

    // ------------------------- Public getters for invariants -------------------------

    function debugNftAddr() external view returns (address) {
        return address(nft);
    }

    function ghostOwnerOf(uint256 tokenId) external view returns (address) {
        return _ghostOwnerOf[tokenId];
    }

    function inventoryLength() external view returns (uint256) {
        return inventory.length;
    }

    function inventoryAt(uint256 i) external view returns (uint256) {
        return inventory[i];
    }

    function getTrackedTokenIds() external view returns (uint256[] memory) {
        return _trackedTokenIds;
    }

    function getProceedsPaidTokenIds() external view returns (uint256[] memory) {
        return _proceedsPaidTokenIds;
    }

    function ghostIsReserve(uint256 tokenId) external view returns (bool) {
        return _ghostIsReserve[tokenId];
    }

    // ------------------------- Actions -------------------------

    function act_ownerMintSelf(uint256 qty) external {
        // qty bound
        qty = bound(qty, 0, 10);
        if (qty == 0) return;

        // Reserve cap check
        uint256 reservedMinted = nft.reservedMinted();
        uint256 reserveCap = nft.RESERVE_SUPPLY();
        if (reservedMinted + qty > reserveCap) return;

        // MAX_SUPPLY safety
        if (nft.totalSupply() + qty > nft.MAX_SUPPLY()) return;

        uint256 startId = nextMintTokenId;

        vm.prank(owner);
        try nft.ownerMint(owner, qty) {
            // minted token ids: [startId .. startId+qty-1]
            for (uint256 i = 0; i < qty; i++) {
                uint256 tokenId = startId + i;
                _trackToken(tokenId, owner);
                _ghostIsReserve[tokenId] = true;
            }

            // global token id space consumed
            nextMintTokenId = startId + qty;

            // reserve mint -> publicMinted ilerlemez (ghostPublicMinted değişmez)
        } catch {
            // rollback our local pointer
            nextMintTokenId = startId;
        }
    }

    /// @dev onchain purchase: kullanıcı USDC öder, inventory varsa önce oradan satar, yetmezse mint
    function act_purchaseOnchain(uint256 userIndex, uint256 qty) external {
        address buyer = _pickUser(userIndex);

        // gating (bunlar sabit kurallar; okumak OK)
        if (!nft.saleEnabled()) return;
        if (block.timestamp >= nft.dueDate()) return;

        uint256 maxPer = nft.maxPerWallet();
        bool excluded = _isExcluded(buyer);

        // qty bound
        qty = excluded ? bound(qty, 1, maxPer + 5) : bound(qty, 1, maxPer);

        // wallet limit (balanceOf okumak muhasebe değil; ok)
        uint256 owned = nft.balanceOf(buyer);
        if (!excluded) {
            if (owned >= maxPer) return;
            uint256 remaining = maxPer - owned;
            if (remaining == 0) return;
            if (qty > remaining) qty = remaining;
        }

        // inventory + mint portion
        uint256 invBefore = inventory.length;
        uint256 mintPortion = qty > invBefore ? (qty - invBefore) : 0;

        // supply check: mintPortion only (PUBLIC_SUPPLY sabit, okumak OK)
        uint256 pub = nft.PUBLIC_SUPPLY();
        if (ghostPublicMinted + mintPortion > pub) {
            uint256 availableMint = pub - ghostPublicMinted;
            if (availableMint == 0 && invBefore == 0) return;

            uint256 maxQty = invBefore + availableMint;
            if (maxQty == 0) return;

            if (qty > maxQty) qty = maxQty;
            mintPortion = qty > invBefore ? (qty - invBefore) : 0;
        }

        // ------------------------------------------------------------
        // Expected cost (muhasebe): current tier'ı CONTRACT'TAN türetmiyoruz
        // sadece sabit parametreleri okuyoruz.
        // ------------------------------------------------------------
        uint256 expectedCost = _expectedCostForPurchase(qty, mintPortion);

        // Buyer USDC yetersizse top-up (test ortamı)
        _ensureUserHasUSDC(buyer, expectedCost);

        // soldTokenIds ghost owner tracking için
        uint256[] memory soldTokenIds = new uint256[](qty);
        uint256 k = 0;

        uint256 invSell = qty < invBefore ? qty : invBefore;
        for (uint256 i = 0; i < invSell; i++) {
            uint256 tokenId = inventory[inventory.length - 1];
            inventory.pop();
            soldTokenIds[k++] = tokenId;
        }

        for (uint256 i = 0; i < mintPortion; i++) {
            soldTokenIds[k++] = nextMintTokenId;
            nextMintTokenId++;
        }

        // balances before
        uint256 buyerUSDCBefore = usdc.balanceOf(buyer);
        uint256 contractUSDCBefore = usdc.balanceOf(address(nft));

        vm.prank(buyer);
        try nft.purchase(qty) {
            // balances after
            uint256 buyerUSDCAfter = usdc.balanceOf(buyer);
            uint256 contractUSDCAfter = usdc.balanceOf(address(nft));

            actualContractUSDC = contractUSDCAfter;
            expectedContractUSDC = contractUSDCBefore + expectedCost;

            // ERC20 deltas must match expected cost
            assertEq(buyerUSDCBefore - buyerUSDCAfter, expectedCost, "buyer USDC delta != expectedCost");
            assertEq(contractUSDCAfter - contractUSDCBefore, expectedCost, "contract USDC delta != expectedCost");

            // tranche only advances by mint portion (inventory satış tranche ilerletmez)
            ghostPublicMinted += mintPortion;

            // ghost token ownership update
            for (uint256 i = 0; i < qty; i++) {
                _trackToken(soldTokenIds[i], buyer);
            }

            // opsiyonel ghost USDC sync
            ghostUserUSDC[buyer] = buyerUSDCAfter;
            ghostContractUSDC = contractUSDCAfter;
        } catch {
            // rollback local ghost structures
            for (uint256 i = 0; i < invSell; i++) {
                inventory.push(soldTokenIds[invSell - 1 - i]);
            }
            nextMintTokenId -= mintPortion;
            // ghostPublicMinted değişmedi zaten

            // Not: top-up ayrı işlem => revert olsa bile user'da ekstra USDC kalabilir (ok).
        }
    }

    /// @dev web2 purchase: onlyOwner, ERC20 transfer yok, inventory+mint benzer
    function act_purchaseWeb2(uint256 userIndex, uint256 qty) external {
        address to = _pickUser(userIndex);

        if (block.timestamp >= nft.dueDate()) return;

        uint256 maxPer = nft.maxPerWallet();
        bool excluded = _isExcluded(to);

        // qty bound
        qty = excluded ? bound(qty, 1, maxPer + 5) : bound(qty, 1, maxPer);

        vm.startPrank(owner);
        if (!(nft.saleEnabled()) && nft.publicMinted() + qty > nft.PUBLIC_SUPPLY()) nft.setSaleEnabled(true);
        vm.stopPrank();

        // wallet limit (balanceOf okumak muhasebe değil; ok)
        uint256 owned = nft.balanceOf(to);
        if (!excluded) {
            if (owned >= maxPer) return;
            uint256 remaining = maxPer - owned;
            if (remaining == 0) return;
            if (qty > remaining) qty = remaining;
        }

        // public supply only affects mint portion
        uint256 invBefore = inventory.length;
        uint256 mintPortion = qty > invBefore ? (qty - invBefore) : 0;
        if (nft.publicMinted() + mintPortion > nft.PUBLIC_SUPPLY()) {
            uint256 availableMint = nft.PUBLIC_SUPPLY() - nft.publicMinted();
            if (availableMint == 0 && invBefore == 0) return;
            uint256 maxQty = invBefore + availableMint;
            if (maxQty == 0) return;
            if (qty > maxQty) qty = maxQty;
            mintPortion = qty > invBefore ? (qty - invBefore) : 0;
        }

        uint256[] memory soldTokenIds = new uint256[](qty);
        uint256 k = 0;

        uint256 invSell = qty < invBefore ? qty : invBefore;
        for (uint256 i = 0; i < invSell; i++) {
            uint256 tokenId = inventory[inventory.length - 1];
            inventory.pop();
            soldTokenIds[k++] = tokenId;
        }
        for (uint256 i = 0; i < mintPortion; i++) {
            soldTokenIds[k++] = nextMintTokenId;
            nextMintTokenId++;
        }

        vm.prank(owner);
        try nft.purchaseForWeb2User(to, qty) {
            for (uint256 i = 0; i < qty; i++) {
                _trackToken(soldTokenIds[i], to);
            }
            ghostPublicMinted += mintPortion;
            console.log("purchaseForWeb2User SUCCESS");
            console.log("after totalSupply", nft.totalSupply());
            console.log("after publicMinted", nft.publicMinted());
        } catch {
            // rollback
            for (uint256 i = 0; i < invSell; i++) {
                inventory.push(soldTokenIds[invSell - 1 - i]);
            }
            nextMintTokenId -= mintPortion;
            console.log("purchaseForWeb2User REVERT");
        }
    }

    /// @dev onchain refund: token owner user olmalı, dueDate öncesi, salePrice!=0, approve gerekir
    function act_refundOnchain(uint256 userIndex, uint256 tokenPick) external {
        // Eğer refund saleEnabled'dan bağımsız çalışıyorsa bu satırı kaldır:
        if (!nft.saleEnabled()) return;

        address user = _pickUser(userIndex);

        // time gate
        if (block.timestamp > nft.dueDate()) return;

        // user has token?
        if (nft.balanceOf(user) == 0) return;

        uint256 tokenId = _pickOwnedToken(user, tokenPick);
        if (tokenId == type(uint256).max) return;

        // refundable check: salePrice != 0
        (uint256 salePrice,) = nft.tokenInfo(tokenId);
        if (salePrice == 0) return;

        // expected refund = salePrice - fee
        uint256 feeBps = nft.refundFeeBps(); // sabit parametre
        uint256 fee = (salePrice * feeBps) / 10_000;
        uint256 expectedRefund = salePrice - fee;

        // Likidite yoksa refund revert eder; fuzzer spam olmasın
        if (usdc.balanceOf(address(nft)) < expectedRefund) return;

        // balances before
        uint256 userUSDCBefore = usdc.balanceOf(user);
        uint256 contractUSDCBefore = actualContractUSDC;

        // approve + refund
        vm.startPrank(user);
        nft.approve(address(nft), tokenId);

        try nft.refund(tokenId) {
            vm.stopPrank();

            // balances after
            uint256 userUSDCAfter = usdc.balanceOf(user);
            uint256 contractUSDCAfter = usdc.balanceOf(address(nft));

            expectedContractUSDC = contractUSDCBefore - expectedRefund;
            actualContractUSDC = contractUSDCAfter;

            // delta checks
            assertEq(userUSDCAfter - userUSDCBefore, expectedRefund, "refund: user delta != expected");
            assertEq(contractUSDCBefore - contractUSDCAfter, expectedRefund, "refund: contract delta != expected");

            // token state: contract'a geçmeli + inventory'e girmeli
            _trackToken(tokenId, address(nft));
            inventory.push(tokenId);

            // Opsiyonel: kontratta salePrice sıfırlanmış olmalı (refund sonrası)
            (uint256 salePriceAfter,) = nft.tokenInfo(tokenId);
            assertEq(salePriceAfter, 0, "refund: salePrice must be zeroed");
        } catch {
            vm.stopPrank();
            // ignore
        }
    }

    /// @dev web2 refund: onlyOwner, token refundable olmalı, dueDate öncesi
    function act_refundWeb2(uint256 userIndex, uint256 tokenPick) external {
        if (!nft.saleEnabled()) return;
        address user = _pickUser(userIndex);

        if (block.timestamp > nft.dueDate()) return;
        if (nft.balanceOf(user) == 0) return;

        uint256 tokenId = _pickOwnedToken(user, tokenPick);
        if (tokenId == type(uint256).max) return;

        (uint256 salePrice,) = nft.tokenInfo(tokenId);
        if (salePrice == 0) return;

        vm.prank(owner);
        try nft.refundForWeb2User(tokenId) {
            // NOTE: docs’ta refundForWeb2User(uint256 tokenId) olarak verilmişti.
            // Eğer senin imza refundForWeb2User(uint256 tokenId) değilse burada düzelt.
            _trackToken(tokenId, address(nft));
            inventory.push(tokenId);

            // Opsiyonel: kontratta salePrice sıfırlanmış olmalı (refund sonrası)
            (uint256 salePriceAfter,) = nft.tokenInfo(tokenId);
            assertEq(salePriceAfter, 0, "refund: salePrice must be zeroed");
        } catch {
            // ignore
        }
    }

    /// @dev proceeds: onlyOwner, dueDate sonrası, proceeds set, not paid; isOnchain fuzz
    function act_payProceeds(uint256 tokenPick, bool isOnchain) external {
        if (!nft.saleEnabled()) return;
        if (block.timestamp <= nft.dueDate()) return;

        uint256 proceeds = nft.auctionProceedsPerToken();
        if (proceeds == 0) return;

        uint256 tokenId = _pickAnyTrackedToken(tokenPick);
        if (tokenId == type(uint256).max) return;

        (, bool status) = nft.tokenInfo(tokenId);
        if (status) return;

        // ownerOf revert etmeyecek token seçiyoruz zaten tracked
        address holder;
        if (nft.ownerOf(tokenId) == address(nft)) return;
        try nft.ownerOf(tokenId) returns (address o) {
            holder = o;
        } catch {
            return;
        }

        // onchain ise contract balance yeterli olmalı
        if (isOnchain && usdc.balanceOf(address(nft)) < proceeds) return;

        uint256 holderBefore = usdc.balanceOf(holder);
        uint256 contractBefore = actualContractUSDC;

        vm.prank(owner);
        try nft.payProceeds(tokenId, isOnchain) {
            uint256 holderAfter = usdc.balanceOf(holder);
            uint256 contractAfter = usdc.balanceOf(address(nft));

            if (isOnchain) {
                expectedContractUSDC = contractBefore - proceeds;
                actualContractUSDC = contractAfter;
                assertEq(holderAfter - holderBefore, proceeds, "proceeds onchain: holder delta != proceeds");
                assertEq(contractBefore - contractAfter, proceeds, "proceeds onchain: contract delta != proceeds");
            } else {
                assertEq(holderAfter, holderBefore, "proceeds offchain: holder USDC must not change");
                assertEq(contractAfter, contractBefore, "proceeds offchain: contract USDC must not change");
            }

            // proceedStatus true olmalı
            (, bool statusAfter) = nft.tokenInfo(tokenId);
            assertTrue(statusAfter, "proceeds: proceedStatus must be true after");

            _markProceedsPaid(tokenId);
        } catch {
            // ignore
        }
    }

    /// @dev deposit: onlyOwner, amount>0
    function act_deposit(uint256 amt) external {
        amt = bound(amt, 1, 50_000_000); // up to 50 USDC

        // owner balance yoksa revert olur, spam olmasın
        if (usdc.balanceOf(owner) < amt) {
            // test ortamı: owner'a yakıt ekleyelim
            vm.prank(owner);
            usdc.mint(owner, amt);
        }

        uint256 ownerBefore = usdc.balanceOf(owner);
        uint256 contractBefore = actualContractUSDC;

        vm.prank(owner);
        try nft.deposit(amt) {
            uint256 ownerAfter = usdc.balanceOf(owner);
            uint256 contractAfter = usdc.balanceOf(address(nft));

            actualContractUSDC = contractAfter;
            expectedContractUSDC = contractBefore + amt;

            assertEq(ownerBefore - ownerAfter, amt, "deposit: owner delta != amt");
            assertEq(contractAfter - contractBefore, amt, "deposit: contract delta != amt");
        } catch {
            // ignore
        }
    }

    /// @dev withdraw: onlyOwner, dueDate sonrası, to!=0, amount<=balance
    function act_withdraw(uint256 amt) external {
        if (!nft.saleEnabled()) return;
        if (block.timestamp <= nft.dueDate()) return;

        uint256 bal = usdc.balanceOf(address(nft));
        if (bal == 0) return;

        amt = bound(amt, 1, bal);

        address to = owner;

        uint256 toBefore = usdc.balanceOf(to);
        uint256 contractBefore = actualContractUSDC;

        vm.prank(owner);
        try nft.withdraw(to, amt) {
            uint256 toAfter = usdc.balanceOf(to);
            uint256 contractAfter = usdc.balanceOf(address(nft));

            actualContractUSDC = contractAfter;
            expectedContractUSDC = contractBefore - amt;

            assertEq(toAfter - toBefore, amt, "withdraw: to delta != amt");
            assertEq(contractBefore - contractAfter, amt, "withdraw: contract delta != amt");
        } catch {
            // ignore
        }
    }

    /// @dev saleEnabled toggle (bazı purchase path’leri kapanıp açılabilsin)
    function act_toggleSale(bool enabled) external {
        if (nft.saleEnabled()) return;
        vm.prank(owner);
        try nft.setSaleEnabled(enabled) {} catch {}
    }

    /// @dev zamanı ilerlet: bazen dueDate sonrası aksiyonları açmak için
    function act_warpTime(bool forward) external {
        if (!nft.saleEnabled()) return;
        if (nft.publicMinted() < 90) return;

        if (forward) vm.warp(block.timestamp + nft.dueDate() + 1 days);

        // dueDate sonrası proceeds testleri için bazen proceeds set etmeyi de deneyebiliriz
        if (block.timestamp > nft.dueDate() && nft.auctionProceedsPerToken() == 0) {
            vm.prank(owner);
            try nft.setAuctionProceeds(3_000_000) {} catch {}
        }
    }

    // ------------------------- Internal helpers -------------------------

    function _pickUser(uint256 userIndex) internal view returns (address) {
        userIndex = bound(userIndex, 0, users.length - 1);
        return users[userIndex];
    }

    function _isExcluded(address who) internal view returns (bool) {
        try nft.walletLimitExcludedAddresses(who) returns (bool ex) {
            return ex;
        } catch {
            return false;
        }
    }

    function _trackToken(uint256 tokenId, address owner_) internal {
        _ghostOwnerOf[tokenId] = owner_;
        if (!_isTracked[tokenId]) {
            _isTracked[tokenId] = true;
            _trackedTokenIds.push(tokenId);
        }
    }

    function _markProceedsPaid(uint256 tokenId) internal {
        if (_proceedsPaid[tokenId]) return;
        _proceedsPaid[tokenId] = true;
        _proceedsPaidTokenIds.push(tokenId);
    }

    function _pickOwnedToken(address who, uint256 seed) internal view returns (uint256) {
        // Ghost list üzerinden en hızlı seçim: tracked tokenIds içinden who’ya ait olanlardan seç
        // (Bruteforce ownerOf taraması invariant’ı yavaşlatır)
        uint256 count;
        for (uint256 i = 0; i < _trackedTokenIds.length; i++) {
            uint256 tid = _trackedTokenIds[i];
            if (_ghostOwnerOf[tid] == who) count++;
        }
        if (count == 0) return type(uint256).max;

        uint256 idx = bound(seed, 0, count - 1);
        uint256 seen;
        for (uint256 i = 0; i < _trackedTokenIds.length; i++) {
            uint256 tid = _trackedTokenIds[i];
            if (_ghostOwnerOf[tid] == who) {
                if (seen == idx) return tid;
                seen++;
            }
        }
        return type(uint256).max;
    }

    function _pickAnyTrackedToken(uint256 seed) internal view returns (uint256) {
        if (_trackedTokenIds.length == 0) return type(uint256).max;
        uint256 idx = bound(seed, 0, _trackedTokenIds.length - 1);
        return _trackedTokenIds[idx];
    }

    function _expectedCostForPurchase(uint256 qty, uint256 mintPortion) internal view returns (uint256) {
        uint256 invPortion = qty - mintPortion;

        // Sabit parametreler
        uint256 preQ = nft.preSaleQuantity();
        uint256 p1 = nft.preSalePrice();
        uint256 p2 = nft.openSalePrice();

        console.log("----- EXPECTED COST DEBUG -----");
        console.log("qty", qty);
        console.log("mintPortion", mintPortion);
        console.log("invPortion", invPortion);

        console.log("ghostPublicMinted", ghostPublicMinted);
        console.log("preSaleQuantity", preQ);
        console.log("preSalePrice", p1);
        console.log("openSalePrice", p2);

        // Inventory pricing
        uint256 currentTierPrice = (ghostPublicMinted < preQ) ? p1 : p2;
        uint256 costInv = invPortion * currentTierPrice;

        console.log("currentTierPrice (inventory)", currentTierPrice);
        console.log("inventory cost", costInv);

        if (mintPortion == 0) {
            console.log("NO MINT PORTION -> total cost", costInv);
            console.log("--------------------------------");
            return costInv;
        }

        // Mint pricing
        if (ghostPublicMinted >= preQ) {
            uint256 total = costInv + (mintPortion * p2);
            console.log("ALL MINT IN OPEN SALE");
            console.log("mint cost", mintPortion * p2);
            console.log("total cost", total);
            console.log("--------------------------------");
            return total;
        }

        uint256 remainingPre = preQ - ghostPublicMinted;
        uint256 prePart = mintPortion <= remainingPre ? mintPortion : remainingPre;
        uint256 openPart = mintPortion - prePart;

        console.log("remainingPre", remainingPre);
        console.log("prePart (mint)", prePart);
        console.log("openPart (mint)", openPart);

        uint256 totalCost = costInv + (prePart * p1) + (openPart * p2);

        console.log("mint pre cost", prePart * p1);
        console.log("mint open cost", openPart * p2);
        console.log("TOTAL EXPECTED COST", totalCost);
        console.log("--------------------------------");

        return totalCost;
    }

    function _ensureUserHasUSDC(address user, uint256 needed) internal {
        uint256 bal = usdc.balanceOf(user);
        if (bal >= needed) return;

        uint256 deficit = needed - bal;

        vm.prank(owner);
        usdc.mint(user, deficit);

        // opsiyonel ghost sync
        ghostUserUSDC[user] += deficit;
    }
}
