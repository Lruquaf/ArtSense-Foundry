// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {ArtSenseV2} from "../../../src/ArtSenseV2Optimized.sol";
import {DeployArtSenseV2Optimized} from "../../../script/DeployArtSenseV2Optimized.s.sol";
import {HelperConfig} from "../../../script/HelperConfig.s.sol";
import {USDCMock} from "../../../src/USDCMock.sol";

contract ArtSenseV2ProceedsWithdrawFlow is Test {
    // ------------------------------------------------------------
    // Events (imzalar farklıysa kontratına göre uyarlarsın)
    // ------------------------------------------------------------
    event ProceedsPaid(address indexed owner, uint256 indexed tokenId, uint256 amount, uint8 paymentChannel);
    event Withdraw(address indexed to, uint256 amount);
    event Deposit(uint256 amount);
    event BatchMetadataUpdate(uint256 _fromTokenId, uint256 _toTokenId);

    // ------------------------------------------------------------
    // Actors
    // ------------------------------------------------------------
    address internal ALICE = makeAddr("alice");
    address internal BOB = makeAddr("bob");
    address internal CAROL = makeAddr("carol");
    address internal DAVID = makeAddr("david");
    address internal ERIC = makeAddr("eric");
    address internal OWNER = 0x1804c8AB1F12E6bbf3894d4083f33e07309d1f38;

    ArtSenseV2 internal nft;
    HelperConfig.NetworkConfig internal cfg;
    USDCMock internal usdc;

    // Base setup’ta garanti ettiğimiz bir refundable token (ALICE üstünden)
    uint256 internal aliceToken;

    // ------------------------------------------------------------
    // Modifiers: dueDate sonrası minimal ek setup
    // ------------------------------------------------------------
    modifier afterDueDate() {
        vm.warp(nft.dueDate() + 1);
        _;
    }

    modifier afterDueDateWithProceeds() {
        vm.warp(nft.dueDate() + 1);
        vm.prank(OWNER);
        nft.setAuctionProceeds(3_000_000); // 3 USDC
        _;
    }

    modifier afterDueDateWithProceedsAndLiquidity() {
        vm.warp(nft.dueDate() + 1);
        vm.prank(OWNER);
        nft.setAuctionProceeds(3_000_000); // 3 USDC
        // deterministic likidite
        vm.prank(OWNER);
        nft.deposit(200_000_000); // 200 USDC
        _;
    }

    // ------------------------------------------------------------
    // setUp: dueDate öncesi temel, gerçekçi karma satış (ama sold-out değil)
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
        usdc.mint(ERIC, 2_000_000e6);
        usdc.mint(OWNER, 2_000_000e6);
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

        // Reserve (cfg.reserveSupply=5)
        vm.prank(OWNER);
        nft.ownerMint(OWNER, 2);

        // Wallet limit engel olmasın
        vm.startPrank(OWNER);
        nft.setMaxPerWallet(200);
        nft.setWalletLimitExcludedWallet(ALICE, true);
        vm.stopPrank();

        // Web2 allocations (az miktar)
        // saleEnabled kapalıyken çalışıyor varsayımı
        vm.prank(OWNER);
        nft.purchaseForWeb2User(BOB, 2);
        vm.prank(OWNER);
        nft.purchaseForWeb2User(ERIC, 2);

        // Sale ON
        vm.prank(OWNER);
        nft.setSaleEnabled(true);

        // Onchain purchases (kontrata USDC girişi olsun)
        vm.prank(ALICE);
        nft.purchase(2);

        // dueDate future olmalı
        assertTrue(nft.dueDate() > block.timestamp, "dueDate must be in the future");

        // refundable token seç (ALICE)
        aliceToken = _findRefundableTokenOwnedBy(ALICE);

        // tokenURI testleri için base/final set edelim (supply>0 zaten var)
        vm.prank(OWNER);
        nft.setBaseTokenURIs("ipfs://base/", "ipfs://final/");
    }

    // ============================================================
    // TIME GATES (eksik olanlar)
    // ============================================================

    function test_payProceeds_reverts_beforeDueDate_evenIfProceedsSet() external {
        vm.prank(OWNER);
        nft.setAuctionProceeds(3_000_000);

        vm.prank(OWNER);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__ProceedsNotAvailableYet.selector);
        nft.payProceeds(aliceToken, false);
    }

    function test_withdraw_reverts_beforeOrAtDueDate_refundOngoing() external {
        vm.prank(OWNER);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__RefundOngoing.selector);
        nft.withdraw(OWNER, 1);
    }

    function test_payProceeds_reverts_afterDueDate_ifProceedsNotSet() external afterDueDate {
        vm.prank(OWNER);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__ProceedsNotSet.selector);
        nft.payProceeds(aliceToken, false);
    }

    // ============================================================
    // deposit(amount)
    // ============================================================

    function test_deposit_onlyOwner() external {
        vm.prank(ALICE);
        vm.expectRevert();
        nft.deposit(1);
    }

    function test_deposit_zero_reverts() external {
        vm.prank(OWNER);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__ZeroQuantity.selector);
        nft.deposit(0);
    }

    function test_deposit_reverts_ifAllowanceInsufficient() external {
        vm.prank(OWNER);
        usdc.approve(address(nft), 0);

        vm.prank(OWNER);
        vm.expectRevert();
        nft.deposit(1_000_000);
    }

    function test_deposit_transfersERC20() external {
        uint256 ownerBalBefore = usdc.balanceOf(OWNER);
        uint256 contractBalBefore = usdc.balanceOf(address(nft));

        vm.prank(OWNER);
        nft.deposit(5_000_000);

        assertEq(usdc.balanceOf(OWNER), ownerBalBefore - 5_000_000);
        assertEq(usdc.balanceOf(address(nft)), contractBalBefore + 5_000_000);
    }

    // ============================================================
    // withdraw(to, amount)
    // ============================================================

    function test_withdraw_onlyOwner() external afterDueDate {
        vm.prank(ALICE);
        vm.expectRevert();
        nft.withdraw(ALICE, 1);
    }

    function test_withdraw_reverts_zeroAddress() external afterDueDate {
        vm.prank(OWNER);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__ZeroAddress.selector);
        nft.withdraw(address(0), 1);
    }

    function test_withdraw_reverts_insufficientBalance() external afterDueDate {
        uint256 bal = usdc.balanceOf(address(nft));

        vm.prank(OWNER);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__InsufficientBalance.selector);
        nft.withdraw(DAVID, bal + 1);
    }

    function test_withdraw_transfersERC20_afterDueDate() external afterDueDate {
        // setup'ta onchain alım var => contract’ta USDC olmalı; yoksa da önce deposit yap.
        if (usdc.balanceOf(address(nft)) < 7_000_000) {
            vm.prank(OWNER);
            nft.deposit(20_000_000);
        }

        uint256 amount = 7_000_000;
        uint256 toBefore = usdc.balanceOf(DAVID);
        uint256 contractBefore = usdc.balanceOf(address(nft));

        vm.prank(OWNER);
        nft.withdraw(DAVID, amount);

        assertEq(usdc.balanceOf(DAVID), toBefore + amount);
        assertEq(usdc.balanceOf(address(nft)), contractBefore - amount);
    }

    // ============================================================
    // payProceeds(tokenId, isOnchain)
    // ============================================================

    function test_payProceeds_onlyOwner() external afterDueDateWithProceeds {
        vm.prank(ALICE);
        vm.expectRevert();
        nft.payProceeds(aliceToken, true);
    }

    function test_payProceeds_reverts_ifAlreadyPaid() external afterDueDateWithProceeds {
        vm.prank(OWNER);
        nft.payProceeds(aliceToken, false);

        vm.prank(OWNER);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__ProceedsAlreadyPaid.selector);
        nft.payProceeds(aliceToken, true);
    }

    function test_payProceeds_onchain_transfersAndSetsStatus() external afterDueDateWithProceedsAndLiquidity {
        uint256 proceeds = nft.auctionProceedsPerToken();
        address holder = nft.ownerOf(aliceToken);

        uint256 holderBefore = usdc.balanceOf(holder);
        uint256 contractBefore = usdc.balanceOf(address(nft));
        assertTrue(contractBefore >= proceeds, "need liquidity");

        assertTrue(!_readProceedStatus(aliceToken), "status must be false before");

        vm.prank(OWNER);
        nft.payProceeds(aliceToken, true);

        assertTrue(_readProceedStatus(aliceToken), "status must be true after");
        assertEq(usdc.balanceOf(holder), holderBefore + proceeds);
        assertEq(usdc.balanceOf(address(nft)), contractBefore - proceeds);
    }

    function test_payProceeds_offchain_setsStatus_noERC20Transfer() external afterDueDateWithProceeds {
        // ERIC’in bir token’ını seçelim
        uint256 ericToken = _findRefundableTokenOwnedBy(ERIC);
        address holder = nft.ownerOf(ericToken);

        uint256 holderBefore = usdc.balanceOf(holder);
        uint256 contractBefore = usdc.balanceOf(address(nft));

        vm.prank(OWNER);
        nft.payProceeds(ericToken, false);

        assertTrue(_readProceedStatus(ericToken));
        assertEq(usdc.balanceOf(holder), holderBefore);
        assertEq(usdc.balanceOf(address(nft)), contractBefore);
    }

    function test_payProceeds_onchain_reverts_insufficientBalance_andRollsBackStatus()
        external
        afterDueDateWithProceeds
    {
        // Likidite eklemiyoruz; ayrıca contract’ı boşaltıp kesinleştiriyoruz.
        uint256 bal = usdc.balanceOf(address(nft));
        if (bal > 0) {
            vm.prank(OWNER);
            nft.withdraw(OWNER, bal);
        }

        uint256 proceeds = nft.auctionProceedsPerToken();
        assertTrue(proceeds > 0);

        uint256 ericToken = _findRefundableTokenOwnedBy(ERIC);
        bool statusBefore = _readProceedStatus(ericToken);

        vm.prank(OWNER);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__InsufficientBalance.selector);
        nft.payProceeds(ericToken, true);

        assertEq(_readProceedStatus(ericToken), statusBefore, "status must rollback on revert");
    }

    function test_payProceeds_reverts_forNonexistentToken() external afterDueDateWithProceeds {
        vm.prank(OWNER);
        vm.expectRevert(); // ownerOf revert
        nft.payProceeds(type(uint256).max, false);
    }

    // ============================================================
    // tokenURI / metadata tests
    // ============================================================

    function test_tokenURI_switchesToFinalAfterProceedsPaid() external afterDueDateWithProceeds {
        string memory beforeUri = nft.tokenURI(aliceToken);

        vm.prank(OWNER);
        nft.payProceeds(aliceToken, false);

        string memory afterUri = nft.tokenURI(aliceToken);

        assertTrue(_contains(afterUri, "ipfs://final/"));
        assertTrue(keccak256(bytes(beforeUri)) != keccak256(bytes(afterUri)));
    }

    function test_setBaseTokenURIs_withSupply_emitsBatchMetadataUpdate() external {
        // supply>0 garanti (setup’ta mint var)
        uint256 toId = nft.totalSupply() - 1;

        vm.prank(OWNER);
        vm.expectEmit(false, false, false, true);
        emit BatchMetadataUpdate(0, toId);
        nft.setBaseTokenURIs("ipfs://base2/", "ipfs://final2/");
    }

    // ============================================================
    // Helpers
    // ============================================================

    function _readSalePrice(uint256 tokenId) internal view returns (uint256) {
        (uint256 salePrice,) = nft.tokenInfo(tokenId);
        return salePrice;
    }

    function _readProceedStatus(uint256 tokenId) internal view returns (bool) {
        (, bool proceedStatus) = nft.tokenInfo(tokenId);
        return proceedStatus;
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

    /// @dev Unreachable/j++ uyarısını çözen doğru contains implementasyonu
    function _contains(string memory haystack, string memory needle) internal pure returns (bool) {
        bytes memory h = bytes(haystack);
        bytes memory n = bytes(needle);
        if (n.length == 0 || h.length < n.length) return false;

        for (uint256 i = 0; i <= h.length - n.length; i++) {
            bool ok = true;
            for (uint256 j = 0; j < n.length; j++) {
                if (h[i + j] != n[j]) {
                    ok = false; // <-- FIX
                    break;
                }
            }
            if (ok) return true;
        }
        return false;
    }
}
