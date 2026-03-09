// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {ArtSenseV3} from "../../../src/ArtSenseV3.sol";
import {DeployArtSenseV3} from "../../../script/DeployArtSenseV3.s.sol";
import {HelperConfig} from "../../../script/HelperConfig.s.sol";
import {USDCMock} from "../../../src/USDCMock.sol";

contract ArtSenseV3RefundFlow is Test {
    // Event (V3)
    event Refunded(address indexed owner, uint256 tokenId, uint256 paidAmount, bool isOnchainPayment);

    // actors
    address internal ALICE = makeAddr("alice");
    address internal BOB = makeAddr("bob");
    address internal CAROL = makeAddr("carol");
    address internal DAVID = makeAddr("david");
    address internal ERIC = makeAddr("eric");

    // roles
    address internal ADMIN; // multisigAdmin (DEFAULT_ADMIN_ROLE)
    address internal OP; // operators[1] (OPERATOR_ROLE)

    ArtSenseV3 internal nft;
    HelperConfig.NetworkConfig internal cfg;
    USDCMock internal usdc;

    function setUp() external {
        DeployArtSenseV3 deployer = new DeployArtSenseV3();
        (nft, cfg) = deployer.run();

        ADMIN = cfg.multisigAdmin;
        OP = cfg.operators[1];

        usdc = USDCMock(cfg.paymentToken);

        // USDC dağıt
        address usdcOwner;
        try usdc.owner() returns (address o) {
            usdcOwner = o;
        } catch {
            usdcOwner = cfg.account;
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
        vm.prank(ADMIN);
        usdc.approve(address(nft), type(uint256).max);
        vm.prank(OP);
        usdc.approve(address(nft), type(uint256).max);

        // --- reserve: operator kendine mint (reserveSupply=5 => 5 basıyoruz)
        vm.prank(OP);
        nft.ownerMint(OP, 5);

        // --- wallet limit kurgusu
        vm.startPrank(OP);
        nft.setMaxPerWallet(50);
        nft.addWalletLimitExcludedWallet(ALICE);
        vm.stopPrank();

        // --- Web2 ön talep
        vm.prank(OP);
        nft.purchaseForWeb2User(BOB, 17);

        vm.prank(OP);
        nft.purchaseForWeb2User(CAROL, 12);

        vm.prank(OP);
        nft.purchaseForWeb2User(ALICE, 21);

        // --- public sale aç
        vm.prank(OP);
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

    function _getLastTokenOfOwner(address owner_) internal view returns (uint256) {
        uint256[] memory tokens = nft.tokensOfOwner(owner_);
        require(tokens.length > 0, "owner has no tokens");
        return tokens[tokens.length - 1];
    }

    function _refundAmount(uint256 salePrice, uint96 feeBps) internal pure returns (uint256) {
        return (salePrice * (10_000 - uint256(feeBps))) / 10_000;
    }

    function _readSalePrice(uint256 tokenId) internal view returns (uint256) {
        (uint256 salePrice, bool proceedStatus,,) = nft.getTokenDetails(tokenId);
        proceedStatus; // silence warning
        return salePrice;
    }

    function _expectedCostFromPublicMint(uint256 quantity) internal view returns (uint256) {
        uint256 minted = nft.publicMinted();
        uint256 preQ = nft.preSaleQuantity();
        uint256 p1 = nft.preSalePrice();
        uint256 p2 = nft.openSalePrice();

        uint256 remainingPre = minted >= preQ ? 0 : (preQ - minted);

        uint256 prePart = quantity <= remainingPre ? quantity : remainingPre;
        uint256 openPart = quantity - prePart;

        return (prePart * p1) + (openPart * p2);
    }

    // ============================================================
    // refund(uint256) - Preconditions
    // ============================================================

    function test_refund_reverts_whenPaused() external {
        uint256 refundedToken = _getLastTokenOfOwner(ALICE);

        vm.prank(OP);
        nft.pause();

        vm.prank(ALICE);
        vm.expectRevert(); // Pausable
        nft.refund(refundedToken);
    }

    function test_refund_reverts_afterDueDate() external {
        uint256 refundedToken = _getLastTokenOfOwner(ALICE);

        vm.warp(nft.dueDate() + 1);

        vm.prank(ALICE);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__RefundEnded.selector);
        nft.refund(refundedToken);
    }

    function test_refund_reverts_ifNotRefundable_salePriceZero() external {
        // ownerMint tokenları refundable değil: salePrice==0
        uint256 reserveToken = _getLastTokenOfOwner(OP);

        vm.prank(OP);
        nft.approve(address(nft), reserveToken);

        vm.prank(OP);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__NotRefundable.selector);
        nft.refund(reserveToken);
    }

    function test_refund_reverts_ifCallerNotOwner() external {
        uint256 refundedToken = _getLastTokenOfOwner(ALICE);

        vm.prank(BOB);
        vm.expectRevert(); // ERC721A owner/approval revert (or transfer restriction)
        nft.refund(refundedToken);
    }

    function test_refund_reverts_ifNotApproved() external {
        uint256 refundedToken = _getLastTokenOfOwner(ALICE);

        // yetkisiz bir üçüncü kişi refund etmeye çalışır -> transferFrom approve olmadığı için revert
        vm.prank(OWNER_PLACEHOLDER()); // dummy; returns new addr
        vm.expectRevert();
        nft.refund(refundedToken);
    }

    function OWNER_PLACEHOLDER() internal returns (address) {
        return makeAddr("notApprovedCaller");
    }

    // ============================================================
    // refund(uint256) - Happy path & atomicity
    // ============================================================

    function test_refund_happyPath_transfersTokenToContract_updatesInventory_andPaysUSDC() external {
        uint256 refundedToken = _getLastTokenOfOwner(ALICE);

        // approve şart
        vm.prank(ALICE);
        nft.approve(address(nft), refundedToken);

        uint256 salePrice = _readSalePrice(refundedToken);
        uint256 expectedRefund = _refundAmount(salePrice, nft.refundFeeBps());

        uint256 aliceUsdcBefore = usdc.balanceOf(ALICE);
        uint256 contractUsdcBefore = usdc.balanceOf(address(nft));

        uint256 invBefore = nft.getRefundedTokens().length;

        vm.prank(ALICE);
        vm.expectEmit(true, false, false, true, address(nft));
        emit Refunded(ALICE, refundedToken, expectedRefund, true);
        nft.refund(refundedToken);

        // token sözleşmeye geçti
        assertEq(nft.ownerOf(refundedToken), address(nft), "token should be held by contract after refund");

        // salePrice sıfırlandı
        assertEq(_readSalePrice(refundedToken), 0, "salePrice should be zeroed");

        // inventory +1
        uint256 invAfter = nft.getRefundedTokens().length;
        assertEq(invAfter, invBefore + 1, "refunded inventory should grow");

        // USDC transfer
        assertEq(usdc.balanceOf(ALICE), aliceUsdcBefore + expectedRefund, "alice should receive refund");
        assertEq(usdc.balanceOf(address(nft)), contractUsdcBefore - expectedRefund, "contract should pay refund");
    }

    // ============================================================
    // refundForWeb2User(uint256) - onlyRole(OPERATOR_ROLE) + no ERC20 transfer
    // ============================================================

    function test_refundForWeb2User_onlyOperator() external {
        uint256 refundedToken = _getLastTokenOfOwner(ALICE);

        vm.prank(ALICE);
        vm.expectRevert();
        nft.refundForWeb2User(refundedToken);
    }

    function test_refundForWeb2User_reverts_afterDueDate() external {
        uint256 refundedToken = _getLastTokenOfOwner(ALICE);
        vm.warp(nft.dueDate() + 1);

        vm.prank(OP);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__RefundEnded.selector);
        nft.refundForWeb2User(refundedToken);
    }

    function test_refundForWeb2User_reverts_ifNotRefundable() external {
        uint256 reserveToken = _getLastTokenOfOwner(OP);

        vm.prank(OP);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__NotRefundable.selector);
        nft.refundForWeb2User(reserveToken);
    }

    function test_refundForWeb2User_happyPath_movesTokenToContract_zeroesSalePrice_noUSDCTransfer() external {
        uint256 refundedToken = _getLastTokenOfOwner(ALICE);
        uint256 salePriceBefore = _readSalePrice(refundedToken);
        assertTrue(salePriceBefore != 0, "token must be refundable");

        uint256 aliceUsdcBefore = usdc.balanceOf(ALICE);
        uint256 contractUsdcBefore = usdc.balanceOf(address(nft));

        uint256 invBefore = nft.getRefundedTokens().length;

        // Web2 refund akışında operator, tokenı user’dan kontrata çeker.
        // transferFrom için operator'un approved olması gerekir; kontrat _processRefund içinde operator'u approve ediyor,
        // ama bu approve çağrısı yalnızca "owner -> approve(operator)" değil, token üzerinde yapılacak şekilde kurgulu.
        // Yine de ERC721A transfer için operator'un "approvedForAll" veya "approve" almış olması gerekebilir.
        // Senin V3 kodunda _processRefund(false) içinde `_approve(_msgSender(), tokenId)` var, bu yüzden yeterli.

        vm.startPrank(OP);
        emit Refunded(ALICE, refundedToken, _refundAmount(salePriceBefore, nft.refundFeeBps()), false);
        nft.refundForWeb2User(refundedToken);
        vm.stopPrank();

        assertEq(nft.ownerOf(refundedToken), address(nft));
        assertEq(_readSalePrice(refundedToken), 0);

        uint256 invAfter = nft.getRefundedTokens().length;
        assertEq(invAfter, invBefore + 1);

        // ERC20 transfer yok
        assertEq(usdc.balanceOf(ALICE), aliceUsdcBefore, "no on-chain payout in web2 refund");
        assertEq(usdc.balanceOf(address(nft)), contractUsdcBefore, "contract USDC must not change");
    }

    // ============================================================
    // Inventory sale after refund: purchase uses inventory, no mint counters change
    // ============================================================

    function test_inventorySale_afterRefund_purchaseUsesInventory_noMintCountersChange() external {
        uint256 tokenId = _getLastTokenOfOwner(ALICE);

        // Refund için approve
        vm.prank(ALICE);
        nft.approve(address(nft), tokenId);

        uint256 publicMintedBeforeRefund = nft.publicMinted();
        uint256 supplyBeforeRefund = nft.totalSupply();

        uint256 contractUsdcBeforeRefund = usdc.balanceOf(address(nft));
        uint256 aliceUsdcBeforeRefund = usdc.balanceOf(ALICE);

        uint256 salePriceBefore = _readSalePrice(tokenId);
        uint256 expectedRefund = _refundAmount(salePriceBefore, nft.refundFeeBps());

        // ALICE refund eder => token kontrata gelir ve envantere girer
        vm.prank(ALICE);
        nft.refund(tokenId);

        assertEq(nft.ownerOf(tokenId), address(nft), "refunded token must be held by contract");
        assertEq(_readSalePrice(tokenId), 0, "salePrice must be zeroed after refund");

        assertEq(nft.publicMinted(), publicMintedBeforeRefund, "refund must not change publicMinted");
        assertEq(nft.totalSupply(), supplyBeforeRefund, "refund must not change totalSupply");

        // on-chain refund USDC transferi
        assertEq(usdc.balanceOf(ALICE), aliceUsdcBeforeRefund + expectedRefund, "ALICE should receive refund USDC");
        assertEq(
            usdc.balanceOf(address(nft)), contractUsdcBeforeRefund - expectedRefund, "contract should pay refund USDC"
        );

        // BOB purchase(1) yapar => envanterden satılmalı, mint olmamalı
        // Setup'ta BOB 17 token aldı; maxPerWallet=50 => +1 OK.
        uint256 mintedBeforePurchase = nft.publicMinted();
        uint256 supplyBeforePurchase = nft.totalSupply();

        // inventory sale fiyatı: V3 _fulfillPurchase refunded için "current tranche" fiyatı (publicMinted bazlı)
        uint256 expectedCost = _expectedCostFromPublicMint(1);
        uint256 bobUsdcBefore = usdc.balanceOf(BOB);
        uint256 contractUsdcBeforePurchase = usdc.balanceOf(address(nft));

        vm.prank(BOB);
        nft.purchase(1);

        assertEq(nft.publicMinted(), mintedBeforePurchase, "publicMinted must not increase when selling inventory");
        assertEq(nft.totalSupply(), supplyBeforePurchase, "totalSupply must not increase when selling inventory");

        // token BOB'a geçmiş olmalı
        assertEq(nft.ownerOf(tokenId), BOB, "purchase must deliver refunded inventory token to buyer");

        // ERC20: BOB ödeme yapmış olmalı, sözleşme almış olmalı
        assertEq(usdc.balanceOf(BOB), bobUsdcBefore - expectedCost, "BOB should pay expected cost");
        assertEq(
            usdc.balanceOf(address(nft)),
            contractUsdcBeforePurchase + expectedCost,
            "contract should receive purchase USDC"
        );
    }
}
