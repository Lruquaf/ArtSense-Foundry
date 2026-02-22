// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {ArtSenseV3} from "../../../src/ArtSenseV3.sol";
import {DeployArtSenseV3} from "../../../script/DeployArtSenseV3.s.sol";
import {HelperConfig} from "../../../script/HelperConfig.s.sol";
import {USDCMock} from "../../../src/USDCMock.sol";

contract Purchase is Test {
    // ------------------------------------------------------------
    // Events (V3)
    // ------------------------------------------------------------
    event Minted(address indexed buyer, uint256 quantity, uint256 totalPaid);
    event Purchased(address indexed buyer, uint256 quantity, uint256 totalPaid, bool isOnchainPayment);
    event BoughtRefunded(address indexed buyer, uint256 quantity, uint256 pricePerToken);

    // ------------------------------------------------------------
    // Actors
    // ------------------------------------------------------------
    address internal ALICE = makeAddr("alice");
    address internal BOB = makeAddr("bob");
    address internal CAROL = makeAddr("carol");
    address internal DAVID = makeAddr("david");
    address internal ERIC = makeAddr("eric");

    // Roles
    address internal ADMIN; // DEFAULT_ADMIN_ROLE (multisigAdmin)
    address internal OP; // OPERATOR_ROLE (operators[1])

    ArtSenseV3 internal nftContract;
    HelperConfig.NetworkConfig internal networkConfig;
    USDCMock internal usdc;

    // ------------------------------------------------------------
    // Scenario Setup:
    // deploy -> operator reserve mint -> exclude ALICE from wallet limit
    // -> web2 pre-demand mints to BOB/CAROL -> finally saleEnabled ON
    // ------------------------------------------------------------
    function setUp() external {
        DeployArtSenseV3 deployer = new DeployArtSenseV3();
        (nftContract, networkConfig) = deployer.run();

        ADMIN = networkConfig.multisigAdmin;
        OP = networkConfig.operators[1];
        usdc = USDCMock(networkConfig.paymentToken);

        // USDC dağıtımı: USDCMock mint yetkisi kimdeyse onunla mint edelim
        address usdcOwner;
        try usdc.owner() returns (address o) {
            usdcOwner = o;
        } catch {
            usdcOwner = networkConfig.account;
        }

        vm.startPrank(usdcOwner);
        usdc.mint(ALICE, 1_000_000e6);
        usdc.mint(BOB, 1_000_000e6);
        usdc.mint(CAROL, 1_000_000e6);
        usdc.mint(DAVID, 1_000_000e6);
        usdc.mint(ERIC, 1_000_000e6);
        usdc.mint(ADMIN, 1_000_000e6);
        usdc.mint(OP, 1_000_000e6);
        vm.stopPrank();

        // Approve herkes
        vm.prank(ALICE);
        usdc.approve(address(nftContract), type(uint256).max);
        vm.prank(BOB);
        usdc.approve(address(nftContract), type(uint256).max);
        vm.prank(CAROL);
        usdc.approve(address(nftContract), type(uint256).max);
        vm.prank(DAVID);
        usdc.approve(address(nftContract), type(uint256).max);
        vm.prank(ERIC);
        usdc.approve(address(nftContract), type(uint256).max);
        vm.prank(ADMIN);
        usdc.approve(address(nftContract), type(uint256).max);
        vm.prank(OP);
        usdc.approve(address(nftContract), type(uint256).max);

        // --- Operator: kendi rezervini mint eder (reserve supply'dan)
        vm.prank(OP);
        nftContract.ownerMint(OP, 5);

        // --- Operator: wallet limit konfigürasyonu
        // BOB/CAROL limitli olacak, ALICE muaf olacak
        vm.startPrank(OP);
        nftContract.setMaxPerWallet(2);
        nftContract.addWalletLimitExcludedWallet(ALICE);
        vm.stopPrank();

        // --- Operator: Web2 ile ön talep toplama
        vm.prank(OP);
        nftContract.purchaseForWeb2User(BOB, 1);
        vm.prank(OP);
        nftContract.purchaseForWeb2User(CAROL, 2);

        // --- En son: public sale açılır
        vm.prank(OP);
        nftContract.setSaleEnabled(true);

        assertTrue(nftContract.dueDate() > block.timestamp, "dueDate must be in the future");
    }

    // ============================================================
    // Helpers
    // ============================================================

    function _expectedCostFromPublicMint(uint256 quantity) internal view returns (uint256) {
        uint256 minted = nftContract.publicMinted();
        uint256 preQ = nftContract.preSaleQuantity();
        uint256 p1 = nftContract.preSalePrice();
        uint256 p2 = nftContract.openSalePrice();

        uint256 remainingPre = (minted >= preQ) ? 0 : (preQ - minted);

        uint256 prePart = quantity <= remainingPre ? quantity : remainingPre;
        uint256 openPart = quantity - prePart;

        return (prePart * p1) + (openPart * p2);
    }

    function _readSalePrice(uint256 tokenId) internal view returns (uint256) {
        (uint256 salePrice, bool proceedStatus) = nftContract.tokenInfo(tokenId);
        proceedStatus; // silence warning
        return salePrice;
    }

    function _lastTokenIdOwnedBy(address who) internal view returns (uint256) {
        uint256 supply = nftContract.totalSupply();
        bool found;
        uint256 best;

        // totalSupply kadar taramak çoğu zaman yeterli, ama güvenli pay bırakalım
        for (uint256 tokenId = 0; tokenId < supply + 50; tokenId++) {
            try nftContract.ownerOf(tokenId) returns (address o) {
                if (o == who) {
                    if (!found || tokenId > best) {
                        best = tokenId;
                        found = true;
                    }
                }
            } catch {}
        }
        require(found, "no token found for owner");
        return best;
    }

    // ============================================================
    // purchase() - Revert koşulları
    // ============================================================

    function test_purchase_reverts_whenPaused() external {
        vm.prank(OP);
        nftContract.pause();

        vm.prank(ALICE);
        vm.expectRevert();
        nftContract.purchase(1);
    }

    function test_purchase_reverts_whenSaleOff() external {
        vm.prank(OP);
        nftContract.setSaleEnabled(false);

        vm.prank(ALICE);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__SaleOff.selector);
        nftContract.purchase(1);
    }

    function test_purchase_reverts_whenDueDatePassed() external {
        uint256 due = nftContract.dueDate();
        vm.warp(due + 1);

        vm.prank(ALICE);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__SaleOff.selector);
        nftContract.purchase(1);
    }

    function test_purchase_reverts_zeroQuantity() external {
        vm.prank(ALICE);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__ZeroQuantity.selector);
        nftContract.purchase(0);
    }

    function test_purchase_reverts_walletLimitExceeded_forNonExcluded() external {
        assertEq(nftContract.balanceOf(BOB), 1);

        vm.prank(BOB);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__WalletLimitExceeded.selector);
        nftContract.purchase(2);
    }

    function test_purchase_allows_excludedWallet_toExceedMaxPerWallet() external {
        vm.prank(OP);
        nftContract.purchaseForWeb2User(ALICE, 2);

        assertEq(nftContract.balanceOf(ALICE), 2);

        vm.prank(ALICE);
        nftContract.purchase(1);

        assertEq(nftContract.balanceOf(ALICE), 3);
    }

    // ============================================================
    // purchase() - ERC20 transfer + state artışları
    // ============================================================

    function test_purchase_transfersUSDC_andIncrementsPublicMinted() external {
        uint256 q = 2;
        uint256 cost = _expectedCostFromPublicMint(q);

        uint256 buyerBalBefore = usdc.balanceOf(ALICE);
        uint256 contractBalBefore = usdc.balanceOf(address(nftContract));
        uint256 mintedBefore = nftContract.publicMinted();
        uint256 supplyBefore = nftContract.totalSupply();

        vm.prank(ALICE);
        vm.expectEmit(true, false, false, true);
        emit Purchased(ALICE, q, cost, true);
        nftContract.purchase(q);

        assertEq(usdc.balanceOf(ALICE), buyerBalBefore - cost);
        assertEq(usdc.balanceOf(address(nftContract)), contractBalBefore + cost);

        assertEq(nftContract.publicMinted(), mintedBefore + q);
        assertEq(nftContract.totalSupply(), supplyBefore + q);
        assertEq(nftContract.balanceOf(ALICE), q);
    }

    function test_purchase_reverts_ifAllowanceOrBalanceInsufficient() external {
        vm.prank(ERIC);
        usdc.approve(address(nftContract), 0);

        vm.prank(ERIC);
        vm.expectRevert();
        nftContract.purchase(1);
    }

    function test_purchase_reverts_whenPublicSoldOut_forMintPortion() external {
        // OWNER yerine: limit muafiyeti OP’ye verelim ki tek adresten doldurabilelim
        vm.prank(OP);
        nftContract.addWalletLimitExcludedWallet(OP);

        uint256 pub = nftContract.PUBLIC_SUPPLY();
        uint256 minted = nftContract.publicMinted();

        if (minted >= pub) {
            vm.prank(OP);
            vm.expectRevert(ArtSenseV3.ArtSenseV3__PublicSoldOut.selector);
            nftContract.purchase(1);
            return;
        }

        uint256 remaining = pub - minted;

        vm.prank(OP);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__PublicSoldOut.selector);
        nftContract.purchase(remaining + 1);
    }

    // ============================================================
    // SOLD OUT sanity (deterministic)
    // ============================================================

    function test_purchase_reverts_whenSoldOut_sanity() external {
        vm.startPrank(OP);
        nftContract.setMaxPerWallet(500);
        // ALICE'yi muaf tutalım (limit engeli olmasın)
        if (!nftContract.isWalletLimitExcluded(ALICE)) {
            nftContract.addWalletLimitExcludedWallet(ALICE);
        }
        vm.stopPrank();

        uint256 pub = nftContract.PUBLIC_SUPPLY();
        uint256 minted = nftContract.publicMinted();
        uint256 remaining = pub - minted;

        vm.prank(ALICE);
        nftContract.purchase(remaining);

        assertEq(nftContract.publicMinted(), pub);

        vm.prank(ALICE);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__PublicSoldOut.selector);
        nftContract.purchase(1);
    }

    // ============================================================
    // Tier pricing tests (salePrice + cost)
    // ============================================================

    function test_tierPricing_boundary_preSaleToOpenSale_salePriceRecordedCorrectly() external {
        vm.startPrank(OP);
        nftContract.setMaxPerWallet(500);
        if (!nftContract.isWalletLimitExcluded(ALICE)) {
            nftContract.addWalletLimitExcludedWallet(ALICE);
        }
        vm.stopPrank();

        uint256 preQ = nftContract.preSaleQuantity();
        uint256 minted = nftContract.publicMinted();

        if (minted < preQ) {
            uint256 need = preQ - minted;
            vm.prank(ALICE);
            nftContract.purchase(need);
            assertEq(nftContract.publicMinted(), preQ);
        }

        uint256 openPrice = nftContract.openSalePrice();

        vm.prank(ALICE);
        nftContract.purchase(1);

        uint256 lastTokenId = _lastTokenIdOwnedBy(ALICE);
        assertEq(_readSalePrice(lastTokenId), openPrice, "salePrice must equal openSalePrice after boundary");
    }

    function test_tierPricing_splitPurchase_costMatches_prePlusOpen() external {
        vm.startPrank(OP);
        nftContract.setMaxPerWallet(500);
        if (!nftContract.isWalletLimitExcluded(ALICE)) {
            nftContract.addWalletLimitExcludedWallet(ALICE);
        }
        vm.stopPrank();

        uint256 preQ = nftContract.preSaleQuantity();
        uint256 minted = nftContract.publicMinted();

        if (minted < preQ - 1) {
            uint256 need = (preQ - 1) - minted;
            vm.prank(ALICE);
            nftContract.purchase(need);
            minted = nftContract.publicMinted();
        }

        if (minted >= preQ) {
            uint256 openP = nftContract.openSalePrice();
            uint256 beforeBal = usdc.balanceOf(ALICE);

            vm.prank(ALICE);
            nftContract.purchase(2);

            uint256 afterBal = usdc.balanceOf(ALICE);
            assertEq(beforeBal - afterBal, 2 * openP, "cost should be 2*openSalePrice");
            return;
        }

        assertEq(minted, preQ - 1);

        uint256 p1 = nftContract.preSalePrice();
        uint256 p2 = nftContract.openSalePrice();
        uint256 expected = p1 + p2;

        uint256 aliceBefore = usdc.balanceOf(ALICE);
        uint256 contractBefore = usdc.balanceOf(address(nftContract));

        vm.prank(ALICE);
        nftContract.purchase(2);

        uint256 aliceAfter = usdc.balanceOf(ALICE);
        uint256 contractAfter = usdc.balanceOf(address(nftContract));

        assertEq(aliceBefore - aliceAfter, expected, "split cost must equal p1+p2");
        assertEq(contractAfter - contractBefore, expected, "contract receives p1+p2");
    }

    // ============================================================
    // purchaseForWeb2User() - onlyRole(OPERATOR_ROLE) + input/limit + "no ERC20 transfer"
    // ============================================================

    function test_purchaseForWeb2User_onlyOperator() external {
        vm.prank(ALICE);
        vm.expectRevert();
        nftContract.purchaseForWeb2User(DAVID, 1);
    }

    function test_purchaseForWeb2User_reverts_zeroAddress() external {
        vm.prank(OP);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__ZeroAddress.selector);
        nftContract.purchaseForWeb2User(address(0), 1);
    }

    function test_purchaseForWeb2User_reverts_zeroQuantity() external {
        vm.prank(OP);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__ZeroQuantity.selector);
        nftContract.purchaseForWeb2User(DAVID, 0);
    }

    function test_purchaseForWeb2User_appliesDueDateRule_likePurchase() external {
        uint256 due = nftContract.dueDate();
        vm.warp(due + 1);

        vm.prank(OP);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__SaleOff.selector);
        nftContract.purchaseForWeb2User(DAVID, 1);
    }

    function test_purchaseForWeb2User_appliesWalletLimit_likePurchase() external {
        vm.prank(OP);
        nftContract.purchaseForWeb2User(DAVID, 2);
        assertEq(nftContract.balanceOf(DAVID), 2);

        vm.prank(OP);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__WalletLimitExceeded.selector);
        nftContract.purchaseForWeb2User(DAVID, 1);
    }

    function test_purchaseForWeb2User_doesNotTransferERC20_butUpdatesSupply() external {
        uint256 contractBalBefore = usdc.balanceOf(address(nftContract));
        uint256 davidBalBefore = usdc.balanceOf(DAVID);

        uint256 supplyBefore = nftContract.totalSupply();
        uint256 mintedBefore = nftContract.publicMinted();

        vm.prank(OP);
        nftContract.purchaseForWeb2User(DAVID, 1);

        assertEq(usdc.balanceOf(address(nftContract)), contractBalBefore);
        assertEq(usdc.balanceOf(DAVID), davidBalBefore);

        assertEq(nftContract.balanceOf(DAVID), 1);
        assertEq(nftContract.totalSupply(), supplyBefore + 1);
        assertEq(nftContract.publicMinted(), mintedBefore + 1);
    }
}
