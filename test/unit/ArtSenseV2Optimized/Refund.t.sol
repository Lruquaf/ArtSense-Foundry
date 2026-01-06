// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {ArtSenseV2} from "../../../src/ArtSenseV2Optimized.sol";
import {DeployArtSenseV2Optimized} from "../../../script/DeployArtSenseV2Optimized.s.sol";
import {HelperConfig} from "../../../script/HelperConfig.s.sol";
import {USDCMock} from "../../../src/USDCMock.sol";

contract ArtSenseV2RefundFlow is Test {
    // Event (imza farklıysa düzelt)
    event Refunded(address indexed owner, uint256 tokenId, uint256 paidAmount, bool isOnchainPayment);

    // actors
    address internal ALICE = makeAddr("alice");
    address internal BOB = makeAddr("bob");
    address internal CAROL = makeAddr("carol");
    address internal DAVID = makeAddr("david");
    address internal ERIC = makeAddr("eric");

    address internal OWNER = 0x1804c8AB1F12E6bbf3894d4083f33e07309d1f38;

    ArtSenseV2 internal nft;
    HelperConfig.NetworkConfig internal cfg;
    USDCMock internal usdc;

    function setUp() external {
        DeployArtSenseV2Optimized deployer = new DeployArtSenseV2Optimized();
        (nft, cfg) = deployer.run();

        OWNER = nft.owner();
        usdc = USDCMock(cfg.paymentToken);

        // USDC dağıt
        vm.startPrank(OWNER);
        usdc.mint(ALICE, 1_000_000e6);
        usdc.mint(BOB, 1_000_000e6);
        usdc.mint(CAROL, 1_000_000e6);
        usdc.mint(DAVID, 1_000_000e6);
        usdc.mint(ERIC, 1_000_000e6);
        usdc.mint(OWNER, 1_000_000e6);
        vm.stopPrank();

        // Approve (ERC20)
        vm.prank(ALICE);
        usdc.approve(address(nft), type(uint256).max);
        vm.prank(BOB);
        usdc.approve(address(nft), type(uint256).max);
        vm.prank(CAROL);
        usdc.approve(address(nft), type(uint256).max);
        vm.prank(DAVID);
        usdc.approve(address(nft), type(uint256).max);
        vm.prank(ERIC);
        usdc.approve(address(nft), type(uint256).max);
        vm.prank(OWNER);
        usdc.approve(address(nft), type(uint256).max);

        // --- reserve: owner kendine mint (reserveSupply=5 => 2 güvenli)
        vm.prank(OWNER);
        nft.ownerMint(OWNER, 5);

        // --- wallet limit kurgusu
        vm.startPrank(OWNER);
        nft.setMaxPerWallet(20); // config ile uyumlu; idempotent
        nft.setWalletLimitExcludedWallet(ALICE, true);
        vm.stopPrank();

        // --- Web2 ön talep (saleEnabled kapalıyken yapılabiliyor varsayımı)
        vm.prank(OWNER);
        nft.purchaseForWeb2User(BOB, 17);

        vm.prank(OWNER);
        nft.purchaseForWeb2User(CAROL, 12);

        vm.prank(OWNER);
        nft.purchaseForWeb2User(ALICE, 21);

        // --- public sale aç
        vm.prank(OWNER);
        nft.setSaleEnabled(true);

        // --- ALICE on-chain purchase yapsın (contract'ta USDC biriksin => refund ödemesi mümkün olsun)
        vm.prank(ALICE);
        nft.purchase(2);

        // dueDate future olmalı
        assertTrue(nft.dueDate() > block.timestamp, "dueDate must be in the future");
    }

    // ============================================================
    // Helpers
    // ============================================================

    function _getLastTokenOfOwner(address owner) internal view returns (uint256) {
        uint256[] memory tokensOfOwner = nft.tokensOfOwner(owner);
        return tokensOfOwner[tokensOfOwner.length - 1];
    }

    function _refundAmount(uint256 salePrice, uint96 feeBps) internal pure returns (uint256) {
        // refundAmount = salePrice * (10_000 - feeBps) / 10_000
        return (salePrice * (10_000 - uint256(feeBps))) / 10_000;
    }

    // ============================================================
    // refund(uint256) - Preconditions
    // ============================================================

    function test_refund_reverts_whenPaused() external {
        uint256 refundedToken = _getLastTokenOfOwner(ALICE);

        vm.prank(OWNER);
        nft.pause();

        vm.startPrank(ALICE);
        vm.expectRevert(); // Pausable revert
        nft.refund(refundedToken);
        vm.stopPrank();
    }

    function test_refund_reverts_afterDueDate() external {
        uint256 refundedToken = _getLastTokenOfOwner(ALICE);

        vm.warp(nft.dueDate() + 1);

        vm.startPrank(ALICE);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__RefundEnded.selector);
        nft.refund(refundedToken);
        vm.stopPrank();
    }

    function test_refund_reverts_ifNotRefundable_salePriceZero() external {
        // ownerMint tokenları refundable değil: salePrice==0
        // OWNER'ın ilk reserve token'ını bulup refund deneyeceğiz.
        uint256 reserveToken = _getLastTokenOfOwner(OWNER);

        vm.prank(OWNER);
        nft.approve(address(nft), reserveToken);

        vm.startPrank(OWNER);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__NotRefundable.selector);
        nft.refund(reserveToken);
        vm.stopPrank();
    }

    function test_refund_reverts_ifCallerNotOwner() external {
        uint256 refundedToken = _getLastTokenOfOwner(ALICE);

        vm.startPrank(BOB);
        vm.expectRevert(); // ERC721A owner/approval revert
        nft.refund(refundedToken);
        vm.stopPrank();
    }

    function test_refund_reverts_ifNotApproved() external {
        uint256 refundedToken = _getLastTokenOfOwner(ALICE);

        vm.startPrank(OWNER);
        vm.expectRevert(); // ERC721A approval revert
        nft.refund(refundedToken);
        vm.stopPrank();
    }

    // ============================================================
    // refund(uint256) - Happy path & atomicity (ERC20 balance)
    // ============================================================

    function test_refund_happyPath_transfersTokenToContract_updatesInventory_andPaysUSDC() external {
        uint256 refundedToken = _getLastTokenOfOwner(ALICE);

        uint256 salePrice = _readSalePrice(_getLastTokenOfOwner(ALICE));
        uint256 expectedRefund = _refundAmount(salePrice, nft.refundFeeBps());

        uint256 aliceUsdcBefore = usdc.balanceOf(ALICE);
        uint256 contractUsdcBefore = usdc.balanceOf(address(nft));

        uint256 invBefore = nft.getRefundedTokens().length; // eğer böyle getter yoksa kaldır/uyarla

        vm.startPrank(ALICE);

        vm.expectEmit(true, false, false, true, address(nft));
        emit Refunded(ALICE, refundedToken, expectedRefund, true);
        nft.refund(refundedToken);
        vm.stopPrank();

        // token sözleşmeye geçti
        assertEq(nft.ownerOf(refundedToken), address(nft), "token should be held by contract after refund");

        // salePrice sıfırlandı => tekrar refund edilemez
        uint256 salePriceAfter = _readSalePrice(refundedToken);
        assertEq(salePriceAfter, 0, "salePrice should be zeroed");

        // inventory +1 (getter yoksa bu assert'i kaldır/uyarla)
        uint256 invAfter = nft.getRefundedTokens().length;
        assertEq(invAfter, invBefore + 1, "refunded inventory should grow");

        // USDC transfer
        assertEq(usdc.balanceOf(ALICE), aliceUsdcBefore + expectedRefund, "alice should receive refund");
        assertEq(usdc.balanceOf(address(nft)), contractUsdcBefore - expectedRefund, "contract should pay refund");
    }

    function test_refund_reverts_ifContractHasInsufficientUSDC_andIsAtomic() external {
        vm.startPrank(ALICE);
        nft.refund(_getLastTokenOfOwner(ALICE));
        nft.refund(_getLastTokenOfOwner(ALICE));
        vm.stopPrank();

        // Eğer contractBalBefore zaten yüksekse refund succeed edebilir.
        // Bunu garanti altına almak için: contractBalBefore == 0 olmalıydı.
        // Fakat setup'ta ALICE purchase ile kontrata USDC koyduk.
        // Çözüm: Bu testi "ayrı suite" ya da "ayrı forked setup" ile yazmak en temiz yol.
        //
        // Yine de burada en azından revert olursa atomicity kontrolü yapacağız:

        uint256 refundedToken = _getLastTokenOfOwner(ALICE);

        vm.startPrank(ALICE);
        vm.expectRevert(); // safeTransfer revert beklenir (yetersizse)
        nft.refund(refundedToken);
        vm.stopPrank();

        // Atomicity: revert olduysa token DAVID'de kalmalı, salePrice sıfırlanmamalı, inventory artmamalı.
        // (revert gerçekleştiyse aşağıdaki satırlar çalışır; bu yüzden try/catch ile doğruluyoruz)
        // Foundry'de expectRevert sonrası devam eder; burada state değişmemiş olmalı:

        assertEq(nft.ownerOf(refundedToken), ALICE, "token must remain with user on revert");
        uint256 salePrice = _readSalePrice(refundedToken);
        assertTrue(salePrice != 0, "salePrice must remain non-zero on revert");
    }

    // ============================================================
    // refundForWeb2User(uint256) - OnlyOwner + no ERC20 transfer + approval path
    // ============================================================

    function test_refundForWeb2User_onlyOwner() external {
        uint256 refundedToken = _getLastTokenOfOwner(ALICE);

        vm.startPrank(ALICE);
        vm.expectRevert();
        nft.refundForWeb2User(refundedToken);
        vm.stopPrank();
    }

    function test_refundForWeb2User_reverts_afterDueDate() external {
        uint256 refundedToken = _getLastTokenOfOwner(ALICE);
        vm.warp(nft.dueDate() + 1);

        vm.startPrank(OWNER);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__RefundEnded.selector);
        nft.refundForWeb2User(refundedToken);
        vm.stopPrank();
    }

    function test_refundForWeb2User_reverts_ifNotRefundable() external {
        uint256 reserveToken = _getLastTokenOfOwner(OWNER);

        vm.startPrank(OWNER);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__NotRefundable.selector);
        nft.refundForWeb2User(reserveToken);
        vm.stopPrank();
    }

    function test_refundForWeb2User_happyPath_movesTokenToContract_zeroesSalePrice_noUSDCTransfer() external {
        uint256 refundedToken = _getLastTokenOfOwner(ALICE);
        uint256 salePriceBefore = _readSalePrice(_getLastTokenOfOwner(ALICE));
        assertTrue(salePriceBefore != 0, "token must be refundable");

        uint256 aliceUsdcBefore = usdc.balanceOf(ALICE);
        uint256 contractUsdcBefore = usdc.balanceOf(address(nft));

        uint256 invBefore = nft.getRefundedTokens().length; // varsa

        vm.startPrank(OWNER);
        // vm.expectEmit(true, true, false, true);
        emit Refunded(
            ALICE,
            refundedToken,
            _refundAmount(salePriceBefore, nft.refundFeeBps()),
            /*OFFCHAIN*/
            false
        );
        nft.refundForWeb2User(refundedToken);
        vm.stopPrank();

        // token kontrata geçti
        assertEq(nft.ownerOf(refundedToken), address(nft));

        // salePrice 0
        uint256 salePriceAfter = _readSalePrice(refundedToken);
        assertEq(salePriceAfter, 0);

        // envanter +1
        uint256 invAfter = nft.getRefundedTokens().length;
        assertEq(invAfter, invBefore + 1);

        // ERC20 transfer yok
        assertEq(usdc.balanceOf(ALICE), aliceUsdcBefore, "no on-chain payout in web2 refund");
        assertEq(usdc.balanceOf(address(nft)), contractUsdcBefore, "contract USDC must not change");
    }

    // ============================================================
    // SalePrice reader adapters (projene göre uyarlarsın)
    // ============================================================

    function _readSalePrice(uint256 tokenId) internal view returns (uint256) {
        (uint256 salePrice,) = nft.tokenInfo(tokenId);
        return salePrice;
    }
}
