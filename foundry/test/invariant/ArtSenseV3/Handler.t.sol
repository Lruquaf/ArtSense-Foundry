// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test, console} from "forge-std/Test.sol";

import {ArtSenseV3} from "../../../src/ArtSenseV3.sol";
import {USDCMock} from "../../../src/USDCMock.sol";

contract ArtSenseV3Handler is Test {
    ArtSenseV3 public nft;
    USDCMock public usdc;

    address public admin; // DEFAULT_ADMIN_ROLE (multisigAdmin)
    address public operator; // OPERATOR_ROLE (operators[1])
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

    uint256[] public inventory; // contract-owned refundable inventory tokenIds (salePrice=0 after refund)

    mapping(uint256 => bool) public _proceedsPaid;
    uint256[] public _proceedsPaidTokenIds;

    uint256 public ghostPublicMinted; // tranche ilerleyişini biz takip ediyoruz
    mapping(address => uint256) public ghostUserUSDC; // opsiyonel
    uint256 public ghostContractUSDC; // opsiyonel

    constructor(ArtSenseV3 _nft, USDCMock _usdc, address _admin, address _operator, address[] memory _users) {
        nft = _nft;
        usdc = _usdc;
        admin = _admin;
        operator = _operator;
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
        qty = bound(qty, 0, 10);
        if (qty == 0) return;

        uint256 reservedMinted = nft.reservedMinted();
        uint256 reserveCap = nft.RESERVE_SUPPLY();
        if (reservedMinted + qty > reserveCap) return;

        if (nft.totalSupply() + qty > nft.MAX_SUPPLY()) return;

        uint256 startId = nextMintTokenId;

        vm.prank(operator);
        try nft.ownerMint(operator, qty) {
            for (uint256 i = 0; i < qty; i++) {
                uint256 tokenId = startId + i;
                _trackToken(tokenId, operator);
                _ghostIsReserve[tokenId] = true;
            }

            nextMintTokenId = startId + qty;
            // reserve mint -> ghostPublicMinted ilerlemez
        } catch {
            nextMintTokenId = startId;
        }
    }

    /// @dev onchain purchase: kullanıcı USDC öder, inventory varsa önce oradan satar, yetmezse mint
    function act_purchaseOnchain(uint256 userIndex, uint256 qty) external {
        address buyer = _pickUser(userIndex);

        if (!nft.saleEnabled()) return;
        if (block.timestamp >= nft.dueDate()) return;

        uint256 maxPer = nft.maxPerWallet();
        bool excluded = _isExcluded(buyer);

        qty = excluded ? bound(qty, 1, maxPer + 5) : bound(qty, 1, maxPer);

        uint256 owned = nft.balanceOf(buyer);
        if (!excluded) {
            if (owned >= maxPer) return;
            uint256 remaining = maxPer - owned;
            if (remaining == 0) return;
            if (qty > remaining) qty = remaining;
        }

        uint256 invBefore = inventory.length;
        uint256 mintPortion = qty > invBefore ? (qty - invBefore) : 0;

        uint256 pub = nft.PUBLIC_SUPPLY();
        if (ghostPublicMinted + mintPortion > pub) {
            uint256 availableMint = pub - ghostPublicMinted;
            if (availableMint == 0 && invBefore == 0) return;

            uint256 maxQty = invBefore + availableMint;
            if (maxQty == 0) return;

            if (qty > maxQty) qty = maxQty;
            mintPortion = qty > invBefore ? (qty - invBefore) : 0;
        }

        uint256 expectedCost = _expectedCostForPurchase(qty, mintPortion);
        _ensureUserHasUSDC(buyer, expectedCost);

        uint256[] memory soldTokenIds = new uint256[](qty);
        uint256 k;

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

        uint256 buyerUSDCBefore = usdc.balanceOf(buyer);
        uint256 contractUSDCBefore = usdc.balanceOf(address(nft));

        vm.prank(buyer);
        try nft.purchase(qty) {
            uint256 buyerUSDCAfter = usdc.balanceOf(buyer);
            uint256 contractUSDCAfter = usdc.balanceOf(address(nft));

            actualContractUSDC = contractUSDCAfter;
            expectedContractUSDC = contractUSDCBefore + expectedCost;

            assertEq(buyerUSDCBefore - buyerUSDCAfter, expectedCost, "buyer USDC delta != expectedCost");
            assertEq(contractUSDCAfter - contractUSDCBefore, expectedCost, "contract USDC delta != expectedCost");

            ghostPublicMinted += mintPortion;

            for (uint256 i = 0; i < qty; i++) {
                _trackToken(soldTokenIds[i], buyer);
            }

            ghostUserUSDC[buyer] = buyerUSDCAfter;
            ghostContractUSDC = contractUSDCAfter;
        } catch {
            for (uint256 i = 0; i < invSell; i++) {
                inventory.push(soldTokenIds[invSell - 1 - i]);
            }
            nextMintTokenId -= mintPortion;
        }
    }

    /// @dev web2 purchase: only OPERATOR_ROLE, ERC20 transfer yok
    function act_purchaseWeb2(uint256 userIndex, uint256 qty) external {
        address to = _pickUser(userIndex);

        if (block.timestamp >= nft.dueDate()) return;

        uint256 maxPer = nft.maxPerWallet();
        bool excluded = _isExcluded(to);

        qty = excluded ? bound(qty, 1, maxPer + 5) : bound(qty, 1, maxPer);

        // wallet limit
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

        uint256 pub = nft.PUBLIC_SUPPLY();
        if (ghostPublicMinted + mintPortion > pub) {
            uint256 availableMint = pub - ghostPublicMinted;
            if (availableMint == 0 && invBefore == 0) return;

            uint256 maxQty = invBefore + availableMint;
            if (maxQty == 0) return;

            if (qty > maxQty) qty = maxQty;
            mintPortion = qty > invBefore ? (qty - invBefore) : 0;
        }

        uint256[] memory soldTokenIds = new uint256[](qty);
        uint256 k;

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

        vm.prank(operator);
        try nft.purchaseForWeb2User(to, qty) {
            for (uint256 i = 0; i < qty; i++) {
                _trackToken(soldTokenIds[i], to);
            }
            ghostPublicMinted += mintPortion;
        } catch {
            for (uint256 i = 0; i < invSell; i++) {
                inventory.push(soldTokenIds[invSell - 1 - i]);
            }
            nextMintTokenId -= mintPortion;
        }
    }

    /// @dev onchain refund: token owner user olmalı, dueDate öncesi, salePrice!=0, approve gerekir
    function act_refundOnchain(uint256 userIndex, uint256 tokenPick) external {
        address user = _pickUser(userIndex);

        if (block.timestamp > nft.dueDate()) return;
        if (nft.balanceOf(user) == 0) return;

        uint256 tokenId = _pickOwnedToken(user, tokenPick);
        if (tokenId == type(uint256).max) return;

        (uint256 salePrice,,,) = nft.getTokenDetails(tokenId);
        if (salePrice == 0) return;

        uint256 feeBps = nft.refundFeeBps();
        uint256 fee = (salePrice * feeBps) / 10_000;
        uint256 expectedRefund = salePrice - fee;

        if (usdc.balanceOf(address(nft)) < expectedRefund) return;

        uint256 userUSDCBefore = usdc.balanceOf(user);
        uint256 contractUSDCBefore = actualContractUSDC;

        vm.startPrank(user);
        nft.approve(address(nft), tokenId);

        try nft.refund(tokenId) {
            vm.stopPrank();

            uint256 userUSDCAfter = usdc.balanceOf(user);
            uint256 contractUSDCAfter = usdc.balanceOf(address(nft));

            expectedContractUSDC = contractUSDCBefore - expectedRefund;
            actualContractUSDC = contractUSDCAfter;

            assertEq(userUSDCAfter - userUSDCBefore, expectedRefund, "refund: user delta != expected");
            assertEq(contractUSDCBefore - contractUSDCAfter, expectedRefund, "refund: contract delta != expected");

            _trackToken(tokenId, address(nft));
            inventory.push(tokenId);

            (uint256 salePriceAfter,,,) = nft.getTokenDetails(tokenId);
            assertEq(salePriceAfter, 0, "refund: salePrice must be zeroed");
        } catch {
            vm.stopPrank();
        }
    }

    /// @dev web2 refund: only OPERATOR_ROLE, token refundable olmalı, dueDate öncesi
    function act_refundWeb2(uint256 userIndex, uint256 tokenPick) external {
        if (!nft.saleEnabled()) return;
        address user = _pickUser(userIndex);

        if (block.timestamp > nft.dueDate()) return;
        if (nft.balanceOf(user) == 0) return;

        uint256 tokenId = _pickOwnedToken(user, tokenPick);
        if (tokenId == type(uint256).max) return;

        (uint256 salePrice,,,) = nft.getTokenDetails(tokenId);
        if (salePrice == 0) return;

        vm.prank(operator);
        try nft.refundForWeb2User(tokenId) {
            _trackToken(tokenId, address(nft));
            inventory.push(tokenId);

            (uint256 salePriceAfter,,,) = nft.getTokenDetails(tokenId);
            assertEq(salePriceAfter, 0, "refundWeb2: salePrice must be zeroed");
        } catch {}
    }

    /// @dev proceeds: only OPERATOR_ROLE, dueDate sonrası, proceeds set, not paid; isOnchain fuzz
    function act_payProceeds(uint256 tokenPick, bool isOnchain) external {
        if (!nft.saleEnabled()) return;
        if (block.timestamp <= nft.dueDate()) return;

        uint256 proceeds = nft.auctionProceedsPerToken();
        if (proceeds == 0) return;

        uint256 tokenId = _pickAnyTrackedToken(tokenPick);
        if (tokenId == type(uint256).max) return;

        (, bool status,,) = nft.getTokenDetails(tokenId);
        if (status) return;

        // contract sahipli token'a proceeds ödemiyoruz (ownerOf(address(this)) yine döner ama pratikte anlamsız)
        address holder;
        if (nft.ownerOf(tokenId) == address(nft)) return;
        try nft.ownerOf(tokenId) returns (address o) {
            holder = o;
        } catch {
            return;
        }
        if (holder == address(nft)) return;

        if (isOnchain && usdc.balanceOf(address(nft)) < proceeds) return;

        uint256 holderBefore = usdc.balanceOf(holder);
        uint256 contractBefore = actualContractUSDC;

        vm.prank(operator);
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

            (, bool statusAfter,,) = nft.getTokenDetails(tokenId);
            assertTrue(statusAfter, "proceeds: proceedStatus must be true after");

            _markProceedsPaid(tokenId);
        } catch {}
    }

    /// @dev deposit: only DEFAULT_ADMIN_ROLE
    function act_deposit(uint256 amt) external {
        amt = bound(amt, 1, 50_000_000); // up to 50 USDC

        if (usdc.balanceOf(admin) < amt) {
            // test ortamı: admin'e yakıt ekleyelim (mock minter varsayımı)
            // Eğer mint sadece USDC owner'ındaysa, bu satırı setup'ında admin'e yeterli basarak çöz.
            vm.prank(admin);
            usdc.mint(admin, amt);
        }

        uint256 adminBefore = usdc.balanceOf(admin);
        uint256 contractBefore = actualContractUSDC;

        vm.prank(admin);
        try nft.deposit(amt) {
            uint256 adminAfter = usdc.balanceOf(admin);
            uint256 contractAfter = usdc.balanceOf(address(nft));

            actualContractUSDC = contractAfter;
            expectedContractUSDC = contractBefore + amt;

            assertEq(adminBefore - adminAfter, amt, "deposit: admin delta != amt");
            assertEq(contractAfter - contractBefore, amt, "deposit: contract delta != amt");
        } catch {}
    }

    /// @dev withdraw: only DEFAULT_ADMIN_ROLE, dueDate sonrası
    function act_withdraw(uint256 amt) external {
        if (!nft.saleEnabled()) return;
        if (block.timestamp <= nft.dueDate()) return;

        uint256 bal = usdc.balanceOf(address(nft));
        if (bal == 0) return;

        amt = bound(amt, 1, bal);

        address to = admin;

        uint256 toBefore = usdc.balanceOf(to);
        uint256 contractBefore = actualContractUSDC;

        vm.prank(admin);
        try nft.withdraw(to, amt) {
            uint256 toAfter = usdc.balanceOf(to);
            uint256 contractAfter = usdc.balanceOf(address(nft));

            actualContractUSDC = contractAfter;
            expectedContractUSDC = contractBefore - amt;

            assertEq(toAfter - toBefore, amt, "withdraw: to delta != amt");
            assertEq(contractBefore - contractAfter, amt, "withdraw: contract delta != amt");
        } catch {}
    }

    /// @dev saleEnabled toggle
    function act_toggleSale(bool enabled) external {
        if (nft.saleEnabled()) return;
        vm.prank(admin);
        try nft.setSaleEnabled(enabled) {} catch {}
    }

    /// @dev zamanı ilerlet: bazen dueDate sonrası aksiyonları açmak için
    function act_warpTime(bool forward) external {
        if (!nft.saleEnabled()) return;
        if (nft.publicMinted() < 90) return;

        if (forward) vm.warp(block.timestamp + nft.dueDate() + 1 days);

        // dueDate sonrası proceeds testleri için bazen proceeds set etmeyi de deneyebiliriz
        if (block.timestamp > nft.dueDate() && nft.auctionProceedsPerToken() == 0) {
            vm.prank(admin);
            try nft.setAuctionProceeds(3_000_000) {} catch {}
        }
    }

    // ------------------------- Internal helpers -------------------------

    function _pickUser(uint256 userIndex) internal view returns (address) {
        userIndex = bound(userIndex, 0, users.length - 1);
        return users[userIndex];
    }

    function _isExcluded(address who) internal view returns (bool) {
        return nft.isWalletLimitExcluded(who);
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

        uint256 preQ = nft.preSaleQuantity();
        uint256 p1 = nft.preSalePrice();
        uint256 p2 = nft.openSalePrice();

        uint256 currentTierPrice = (ghostPublicMinted < preQ) ? p1 : p2;
        uint256 costInv = invPortion * currentTierPrice;

        if (mintPortion == 0) return costInv;

        if (ghostPublicMinted >= preQ) {
            return costInv + (mintPortion * p2);
        }

        uint256 remainingPre = preQ - ghostPublicMinted;
        uint256 prePart = mintPortion <= remainingPre ? mintPortion : remainingPre;
        uint256 openPart = mintPortion - prePart;

        return costInv + (prePart * p1) + (openPart * p2);
    }

    function _ensureUserHasUSDC(address user, uint256 needed) internal {
        uint256 bal = usdc.balanceOf(user);
        if (bal >= needed) return;

        uint256 deficit = needed - bal;

        // test ortamı: admin'den mint (mock minter varsayımı)
        vm.prank(admin);
        usdc.mint(user, deficit);

        ghostUserUSDC[user] += deficit;
    }
}
