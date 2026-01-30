// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {ArtSenseV2} from "../../../src/ArtSenseV2Optimized.sol";
import {DeployArtSenseV2Optimized} from "../../../script/DeployArtSenseV2Optimized.s.sol";
import {HelperConfig} from "../../../script/HelperConfig.s.sol";
import {USDCMock} from "../../../src/USDCMock.sol";

contract ArtSenseV2TransferRestrictionsSuite is Test {
    // ------------------------------------------------------------
    // Actors
    // ------------------------------------------------------------
    address internal ALICE = makeAddr("alice");
    address internal BOB = makeAddr("bob");
    address internal CAROL = makeAddr("carol");
    address internal DAVID = makeAddr("david");
    address internal OWNER;

    ArtSenseV2 internal nft;
    HelperConfig.NetworkConfig internal cfg;
    USDCMock internal usdc;

    // sample tokens
    uint256 internal aliceRefundableToken; // salePrice != 0, owner == ALICE
    uint256 internal ownerReserveToken; // ownerMint ile basılmış, salePrice=0

    // ------------------------------------------------------------
    // Modifiers
    // ------------------------------------------------------------
    modifier afterDueDate() {
        vm.warp(nft.dueDate() + 1);
        _;
    }

    modifier afterDueDateWithProceedsSet() {
        vm.warp(nft.dueDate() + 1);
        vm.prank(OWNER);
        nft.setAuctionProceeds(3_000_000); // 3 USDC
        _;
    }

    // ------------------------------------------------------------
    // setUp
    // ------------------------------------------------------------
    function setUp() external {
        DeployArtSenseV2Optimized deployer = new DeployArtSenseV2Optimized();
        (nft, cfg) = deployer.run();

        OWNER = nft.owner();
        usdc = USDCMock(cfg.paymentToken);

        // USDC dağıt
        vm.startPrank(OWNER);
        usdc.mint(ALICE, 2_000_000e6);
        usdc.mint(BOB, 2_000_000e6);
        usdc.mint(CAROL, 2_000_000e6);
        usdc.mint(DAVID, 2_000_000e6);
        usdc.mint(OWNER, 2_000_000e6);
        vm.stopPrank();

        // ERC20 approve
        vm.prank(ALICE);
        usdc.approve(address(nft), type(uint256).max);
        vm.prank(BOB);
        usdc.approve(address(nft), type(uint256).max);
        vm.prank(OWNER);
        usdc.approve(address(nft), type(uint256).max);

        // Wallet limit engel olmasın
        vm.startPrank(OWNER);
        nft.setMaxPerWallet(200);
        nft.setWalletLimitExcludedWallet(ALICE, true);
        nft.setWalletLimitExcludedWallet(BOB, true);
        vm.stopPrank();

        // Reserve mint: owner tokenı
        vm.prank(OWNER);
        nft.ownerMint(OWNER, 1);
        ownerReserveToken = _findTokenOwnedBy(OWNER);

        // Sale ON
        vm.prank(OWNER);
        nft.setSaleEnabled(true);

        // ALICE satın alsın (refundable token oluşsun)
        vm.prank(ALICE);
        nft.purchase(2);

        aliceRefundableToken = _findRefundableTokenOwnedBy(ALICE);

        // TokenURI (opsiyonel)
        vm.prank(OWNER);
        nft.setTokenURIs("ipfs://base/", "ipfs://final/");
    }

    // ============================================================
    // 1) PURCHASE SONRASI: Kullanıcı keyfi transfer yapamaz
    // ============================================================

    function test_userCannotTransferToAnotherAddress_afterPurchase_transferFrom() external {
        uint256 tokenId = aliceRefundableToken;

        vm.prank(ALICE);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__RefundTransferOnly.selector);
        nft.transferFrom(ALICE, BOB, tokenId);
    }

    function test_userCannotTransferToAnotherAddress_afterPurchase_safeTransferFrom() external {
        uint256 tokenId = aliceRefundableToken;

        vm.prank(ALICE);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__RefundTransferOnly.selector);
        nft.safeTransferFrom(ALICE, BOB, tokenId);
    }

    function test_userCannotTransferToContractDirectly_withoutRefundFlow() external {
        uint256 tokenId = aliceRefundableToken;

        // Kullanıcı "ben kontrata göndereyim" dese bile refundInProgress false => revert
        vm.prank(ALICE);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__RefundTransferOnly.selector);
        nft.transferFrom(ALICE, address(nft), tokenId);
    }

    // ============================================================
    // 2) REFUND: Kullanıcı yalnız refund() ile kontrata transfer edebilir
    // ============================================================

    function test_refund_movesTokenToContract_andUserStillCannotTransfer() external {
        uint256 tokenId = aliceRefundableToken;

        // refund için ERC721 approve gerekir (senin refund akışın bunu gerektiriyor)
        vm.prank(ALICE);
        nft.approve(address(nft), tokenId);

        // kontratta refund ödeyebilecek kadar USDC yoksa likidite ekleyelim
        _ensureContractLiquidityForRefund(tokenId);

        vm.prank(ALICE);
        nft.refund(tokenId);

        assertEq(nft.ownerOf(tokenId), address(nft), "token must be held by contract after refund");

        // ALICE artık bu tokenın sahibi değil => transferFrom denemesi zaten ERC721A auth/owner revert edebilir.
        // Biz burada transfer kısıtını değil, “refund sonrası kullanıcı keyfi işlem yapamıyor” davranışını görüyoruz.
        vm.prank(ALICE);
        vm.expectRevert(); // owner check / approval check vb.
        nft.transferFrom(ALICE, BOB, tokenId);
    }

    // ============================================================
    // 3) REFUNDED ENVANTER SATIŞI: buyer refunded tokenı alabilir ama onu da forward edemez
    // ============================================================

    function test_purchase_usesRefundedInventory_andBuyerCannotForward() external {
        uint256 tokenId = aliceRefundableToken;

        // 1) ALICE refund etsin (token kontrata geçsin)
        vm.prank(ALICE);
        nft.approve(address(nft), tokenId);
        _ensureContractLiquidityForRefund(tokenId);

        vm.prank(ALICE);
        nft.refund(tokenId);
        assertEq(nft.ownerOf(tokenId), address(nft));

        // 2) BOB satın alsın (envanterden token çıkmalı)
        vm.prank(BOB);
        nft.purchase(1);

        assertEq(nft.ownerOf(tokenId), BOB, "refunded token must be sold from inventory to buyer");

        // 3) BOB tokenı CAROL'a gönderemez (P2P transfer kapalı)
        vm.prank(BOB);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__RefundTransferOnly.selector);
        nft.transferFrom(BOB, CAROL, tokenId);
    }

    // ============================================================
    // 4) OWNER / ADMIN: owner kendi tokenlarını transfer edebilir mi?
    // ============================================================

    function test_ownerCanTransferOwnReserveToken_anytime() external {
        uint256 tokenId = ownerReserveToken;

        assertEq(nft.ownerOf(tokenId), OWNER);

        vm.prank(OWNER);
        nft.transferFrom(OWNER, CAROL, tokenId);

        assertEq(nft.ownerOf(tokenId), CAROL, "owner transfer should succeed for owner-held token");
    }

    function test_newOwnerCannotForward_evenIfReceivedFromOwner() external {
        uint256 tokenId = ownerReserveToken;

        // owner -> CAROL
        vm.prank(OWNER);
        nft.transferFrom(OWNER, CAROL, tokenId);

        // CAROL -> DAVID (yasak)
        vm.prank(CAROL);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__RefundTransferOnly.selector);
        nft.transferFrom(CAROL, DAVID, tokenId);
    }

    // ============================================================
    // 5) DUE DATE SONRASI: kullanıcı transferi hâlâ kapalı (refund bitmiş)
    // ============================================================

    function test_userCannotTransfer_afterDueDate() external afterDueDate {
        uint256 tokenId = _findAnyTokenOwnedBy(ALICE);

        vm.prank(ALICE);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__RefundTransferOnly.selector);
        nft.transferFrom(ALICE, BOB, tokenId);
    }

    // ============================================================
    // 6) PROCEEDS SONRASI: proceeds transferleri açmamalı
    // ============================================================

    function test_userCannotTransfer_afterProceedsMarkedOffchain() external afterDueDateWithProceedsSet {
        uint256 tokenId = _findRefundableTokenOwnedBy(ALICE);

        vm.prank(OWNER);
        nft.payProceeds(tokenId, false);

        // Kullanıcı yine transfer yapamaz
        vm.prank(ALICE);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__RefundTransferOnly.selector);
        nft.transferFrom(ALICE, BOB, tokenId);
    }

    // ============================================================
    // 7) UNTRANSFERRABLE: proceedStatus=true iken owner bile transfer edemez
    // ============================================================

    function test_ownerCannotTransfer_whenTokenMarkedProceeds() external afterDueDateWithProceedsSet {
        uint256 tokenId = ownerReserveToken;

        // ownerReserveToken zaten OWNER'da
        assertEq(nft.ownerOf(tokenId), OWNER);

        // proceedStatus'ü true yap
        vm.prank(OWNER);
        nft.payProceeds(tokenId, false); // onchain/offchain fark etmez; proceedStatus setleniyorsa yeter

        // Artık transfer imkansız
        vm.prank(OWNER);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__UntransferrableToken.selector);
        nft.transferFrom(OWNER, CAROL, tokenId);
    }

    // ============================================================
    // Helpers
    // ============================================================

    function _readSalePrice(uint256 tokenId) internal view returns (uint256) {
        (uint256 salePrice,) = nft.tokenInfo(tokenId);
        return salePrice;
    }

    function _findRefundableTokenOwnedBy(address who) internal view returns (uint256) {
        uint256 supply = nft.totalSupply();
        for (uint256 tokenId = 0; tokenId < supply + 50; tokenId++) {
            try nft.ownerOf(tokenId) returns (address o) {
                if (o == who && _readSalePrice(tokenId) != 0) return tokenId;
            } catch {}
        }
        revert("no refundable token found for owner");
    }

    function _findTokenOwnedBy(address who) internal view returns (uint256) {
        uint256 supply = nft.totalSupply();
        for (uint256 tokenId = 0; tokenId < supply + 50; tokenId++) {
            try nft.ownerOf(tokenId) returns (address o) {
                if (o == who) return tokenId;
            } catch {}
        }
        revert("no token found for owner");
    }

    function _findAnyTokenOwnedBy(address who) internal view returns (uint256) {
        return _findTokenOwnedBy(who);
    }

    function _ensureContractLiquidityForRefund(uint256 tokenId) internal {
        // refundAmount = salePrice - fee, ama en güvenlisi “salePrice kadar” likidite koymak
        // (fee oranına bağlı fark olsa da salePrice üst sınır olur)
        uint256 salePrice = _readSalePrice(tokenId);
        if (salePrice == 0) revert("token not refundable");

        uint256 bal = usdc.balanceOf(address(nft));
        if (bal < salePrice) {
            uint256 need = salePrice - bal;
            vm.prank(OWNER);
            nft.deposit(need);
        }
    }
}
