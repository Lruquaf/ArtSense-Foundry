// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {ArtSenseV3} from "../../../src/ArtSenseV3.sol";
import {DeployArtSenseV3} from "../../../script/DeployArtSenseV3.s.sol";
import {HelperConfig} from "../../../script/HelperConfig.s.sol";
import {USDCMock} from "../../../src/USDCMock.sol";

contract ArtSenseV3TransferRestrictionsSuite is Test {
    // ------------------------------------------------------------
    // Actors
    // ------------------------------------------------------------
    address internal ALICE = makeAddr("alice");
    address internal BOB = makeAddr("bob");
    address internal CAROL = makeAddr("carol");
    address internal DAVID = makeAddr("david");

    address internal ADMIN; // multisigAdmin (DEFAULT_ADMIN_ROLE)
    address internal OP; // operators[1] (OPERATOR_ROLE)

    ArtSenseV3 internal nft;
    HelperConfig.NetworkConfig internal cfg;
    USDCMock internal usdc;

    // sample tokens
    uint256 internal aliceRefundableToken; // salePrice != 0, owner == ALICE
    uint256 internal opReserveToken; // ownerMint ile basılmış, salePrice=0

    // ------------------------------------------------------------
    // Modifiers
    // ------------------------------------------------------------
    modifier afterDueDate() {
        vm.warp(nft.dueDate() + 1);
        _;
    }

    modifier afterDueDateWithProceedsSet() {
        vm.warp(nft.dueDate() + 1);
        vm.prank(ADMIN);
        nft.setAuctionProceeds(3_000_000); // 3 USDC
        _;
    }

    // ------------------------------------------------------------
    // setUp
    // ------------------------------------------------------------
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
        usdc.mint(ALICE, 2_000_000e6);
        usdc.mint(BOB, 2_000_000e6);
        usdc.mint(CAROL, 2_000_000e6);
        usdc.mint(DAVID, 2_000_000e6);
        usdc.mint(ADMIN, 2_000_000e6);
        vm.stopPrank();

        // ERC20 approve
        vm.prank(ALICE);
        usdc.approve(address(nft), type(uint256).max);
        vm.prank(BOB);
        usdc.approve(address(nft), type(uint256).max);
        vm.prank(ADMIN);
        usdc.approve(address(nft), type(uint256).max);

        // Wallet limit engel olmasın
        vm.startPrank(OP);
        nft.setMaxPerWallet(200);
        if (!nft.isWalletLimitExcluded(ALICE)) nft.addWalletLimitExcludedWallet(ALICE);
        if (!nft.isWalletLimitExcluded(BOB)) nft.addWalletLimitExcludedWallet(BOB);
        vm.stopPrank();

        // Reserve mint: OP tokenı (ownerMint onlyRole(OPERATOR_ROLE))
        vm.prank(OP);
        nft.ownerMint(OP, 1);
        opReserveToken = _findTokenOwnedBy(OP);

        // Sale ON
        vm.prank(OP);
        nft.setSaleEnabled(true);

        // ALICE satın alsın (refundable token oluşsun)
        vm.prank(ALICE);
        nft.purchase(2);

        aliceRefundableToken = _findRefundableTokenOwnedBy(ALICE);

        // TokenURI (opsiyonel)
        vm.prank(OP);
        nft.setTokenURIs("ipfs://base/", "ipfs://final/");
    }

    // ============================================================
    // 1) PURCHASE SONRASI: Kullanıcı keyfi transfer yapamaz
    // ============================================================

    function test_userCannotTransferToAnotherAddress_afterPurchase_transferFrom() external {
        uint256 tokenId = aliceRefundableToken;

        vm.prank(ALICE);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__RefundTransferOnly.selector);
        nft.transferFrom(ALICE, BOB, tokenId);
    }

    function test_userCannotTransferToAnotherAddress_afterPurchase_safeTransferFrom() external {
        uint256 tokenId = aliceRefundableToken;

        vm.prank(ALICE);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__RefundTransferOnly.selector);
        nft.safeTransferFrom(ALICE, BOB, tokenId);
    }

    function test_userCannotTransferToContractDirectly_withoutRefundFlow() external {
        uint256 tokenId = aliceRefundableToken;

        vm.prank(ALICE);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__RefundTransferOnly.selector);
        nft.transferFrom(ALICE, address(nft), tokenId);
    }

    // ============================================================
    // 2) REFUND: Kullanıcı yalnız refund() ile kontrata transfer edebilir
    // ============================================================

    function test_refund_movesTokenToContract_andUserStillCannotTransfer() external {
        uint256 tokenId = aliceRefundableToken;

        // refund için ERC721 approve gerekir
        vm.prank(ALICE);
        nft.approve(address(nft), tokenId);

        // kontratta refund ödeyebilecek kadar USDC yoksa likidite ekleyelim
        _ensureContractLiquidityForRefund(tokenId);

        vm.prank(ALICE);
        nft.refund(tokenId);

        assertEq(nft.ownerOf(tokenId), address(nft), "token must be held by contract after refund");

        vm.prank(ALICE);
        vm.expectRevert(); // artık owner değil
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

        // 3) BOB tokenı CAROL'a gönderemez
        vm.prank(BOB);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__RefundTransferOnly.selector);
        nft.transferFrom(BOB, CAROL, tokenId);
    }

    // ============================================================
    // 4) OPERATOR/ADMIN: operator kendi tokenlarını transfer edebilir mi?
    // V3 kuralı: hasRole(DEFAULT_ADMIN_ROLE) || hasRole(OPERATOR_ROLE) || from==address(this) serbest
    // (proceedStatus=true değilse)
    // ============================================================

    function test_operatorCanTransferOwnReserveToken_anytime() external {
        uint256 tokenId = opReserveToken;

        assertEq(nft.ownerOf(tokenId), OP);

        vm.prank(OP);
        nft.transferFrom(OP, CAROL, tokenId);

        assertEq(nft.ownerOf(tokenId), CAROL, "operator transfer should succeed");
    }

    function test_newOwnerCannotForward_evenIfReceivedFromOperator() external {
        uint256 tokenId = opReserveToken;

        // OP -> CAROL
        vm.prank(OP);
        nft.transferFrom(OP, CAROL, tokenId);

        // CAROL -> DAVID (yasak)
        vm.prank(CAROL);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__RefundTransferOnly.selector);
        nft.transferFrom(CAROL, DAVID, tokenId);
    }

    // ============================================================
    // 5) DUE DATE SONRASI: kullanıcı transferi hâlâ kapalı
    // ============================================================

    function test_userCannotTransfer_afterDueDate() external afterDueDate {
        uint256 tokenId = _findAnyTokenOwnedBy(ALICE);

        vm.prank(ALICE);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__RefundTransferOnly.selector);
        nft.transferFrom(ALICE, BOB, tokenId);
    }

    // ============================================================
    // 6) PROCEEDS SONRASI: kullanıcı transferi açılmamalı
    // ============================================================

    function test_userCannotTransfer_afterProceedsMarkedOffchain() external afterDueDateWithProceedsSet {
        uint256 tokenId = _findRefundableTokenOwnedBy(ALICE);

        vm.prank(OP);
        nft.payProceeds(tokenId, false);

        vm.prank(ALICE);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__RefundTransferOnly.selector);
        nft.transferFrom(ALICE, BOB, tokenId);
    }

    // ============================================================
    // 7) UNTRANSFERRABLE: proceedStatus=true iken operator bile transfer edemez
    // Not: ownerMint tokenlarında salePrice=0 olabilir ama proceeds işleyebilir.
    // ============================================================

    function test_operatorCannotTransfer_whenTokenMarkedProceeds() external afterDueDateWithProceedsSet {
        uint256 tokenId = opReserveToken;

        // proceedStatus true yap
        vm.prank(OP);
        nft.payProceeds(tokenId, false);

        // Artık transfer imkansız
        vm.prank(OP);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__UntransferrableToken.selector);
        nft.transferFrom(OP, CAROL, tokenId);
    }

    // ============================================================
    // Helpers
    // ============================================================

    function _readSalePrice(uint256 tokenId) internal view returns (uint256) {
        (uint256 salePrice,,,) = nft.getTokenDetails(tokenId);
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
        uint256 salePrice = _readSalePrice(tokenId);
        if (salePrice == 0) revert("token not refundable");

        uint256 bal = usdc.balanceOf(address(nft));
        if (bal < salePrice) {
            uint256 need = salePrice - bal;
            vm.prank(ADMIN);
            nft.deposit(need);
        }
    }
}
