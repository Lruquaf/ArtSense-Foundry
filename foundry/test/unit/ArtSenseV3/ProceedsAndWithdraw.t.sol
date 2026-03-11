// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {ArtSenseV3} from "../../../src/ArtSenseV3.sol";
import {DeployArtSenseV3} from "../../../script/DeployArtSenseV3.s.sol";
import {HelperConfig} from "../../../script/HelperConfig.s.sol";
import {USDCMock} from "../../../src/USDCMock.sol";

contract ArtSenseV3ProceedsWithdrawFlow is Test {
    // ------------------------------------------------------------
    // Events (V3)
    // ------------------------------------------------------------
    event ProceedsPaid(address indexed user, uint256 indexed tokenId, uint256 amount, bool isOnchainPayment);
    event Withdraw(address indexed to, uint256 amount);
    event Deposit(address indexed from, uint256 amount);
    event TokenURIsUpdated(string oldBaseTokenURI, string newBaseTokenURI, string oldFinalTokenURI, string newFinalTokenURI);

    // ------------------------------------------------------------
    // Actors
    // ------------------------------------------------------------
    address internal ALICE = makeAddr("alice");
    address internal BOB = makeAddr("bob");
    address internal CAROL = makeAddr("carol");
    address internal DAVID = makeAddr("david");
    address internal ERIC = makeAddr("eric");

    // Roles
    address internal ADMIN; // multisigAdmin (DEFAULT_ADMIN_ROLE)
    address internal OP; // operators[1] (OPERATOR_ROLE)

    ArtSenseV3 internal nft;
    HelperConfig.NetworkConfig internal cfg;
    USDCMock internal usdc;

    // Base setup’ta garanti ettiğimiz bir proceeds-eligible token (salePrice != 0) (ALICE üstünden)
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
        vm.prank(ADMIN);
        nft.setAuctionProceeds(3_000_000); // 3 USDC
        _;
    }

    modifier afterDueDateWithProceedsAndLiquidity() {
        vm.warp(nft.dueDate() + 1);
        vm.prank(ADMIN);
        nft.setAuctionProceeds(3_000_000); // 3 USDC

        // deterministic likidite
        vm.prank(ADMIN);
        nft.deposit(200_000_000); // 200 USDC
        _;
    }

    // ------------------------------------------------------------
    // setUp: dueDate öncesi temel, gerçekçi karma satış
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
        usdc.mint(ERIC, 2_000_000e6);
        usdc.mint(ADMIN, 2_000_000e6);
        usdc.mint(OP, 2_000_000e6);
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

        // Reserve (cfg.reserveSupply=5) -> operator mint
        vm.prank(OP);
        nft.ownerMint(OP, 2);

        // Wallet limit engel olmasın
        vm.startPrank(OP);
        nft.setMaxPerWallet(200);
        if (!nft.isWalletLimitExcluded(ALICE)) {
            nft.addWalletLimitExcludedWallet(ALICE);
        }
        vm.stopPrank();

        // Web2 allocations
        vm.prank(OP);
        nft.purchaseForWeb2User(BOB, 2);
        vm.prank(OP);
        nft.purchaseForWeb2User(ERIC, 2);

        // Sale ON
        vm.prank(OP);
        nft.setSaleEnabled(true);

        // Onchain purchases (kontrata USDC girişi olsun)
        vm.prank(ALICE);
        nft.purchase(2);

        // dueDate future olmalı
        assertTrue(nft.dueDate() > block.timestamp, "dueDate must be in the future");

        // proceeds-eligible token seç (ALICE, salePrice != 0)
        aliceToken = _findProceedsEligibleTokenOwnedBy(ALICE);

        // tokenURI testleri için base/final set edelim (supply>0 zaten var)
        vm.prank(OP);
        nft.setTokenURIs("ipfs://base/", "ipfs://final/");
    }

    // ============================================================
    // TIME GATES
    // ============================================================

    function test_payProceeds_reverts_beforeDueDate_evenIfProceedsSet() external {
        vm.prank(ADMIN);
        nft.setAuctionProceeds(3_000_000);

        vm.prank(OP);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__ProceedsNotAvailableYet.selector);
        nft.payProceeds(aliceToken, false);
    }

    /// @notice Withdraw artık dueDate öncesinde de çalışır (operasyonel esneklik için).
    function test_withdraw_succeeds_beforeDueDate_whenBalanceSufficient() external {
        uint256 contractBal = usdc.balanceOf(address(nft));
        uint256 adminBalBefore = usdc.balanceOf(ADMIN);
        assertGt(contractBal, 0, "contract should have USDC from purchases");

        vm.prank(ADMIN);
        nft.withdraw(ADMIN, 1);

        assertEq(usdc.balanceOf(ADMIN), adminBalBefore + 1);
        assertEq(usdc.balanceOf(address(nft)), contractBal - 1);
    }

    function test_payProceeds_reverts_afterDueDate_ifProceedsNotSet() external afterDueDate {
        vm.prank(OP);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__ProceedsNotSet.selector);
        nft.payProceeds(aliceToken, false);
    }

    // ============================================================
    // deposit(amount)  (V3: onlyRole(DEFAULT_ADMIN_ROLE))
    // ============================================================

    function test_deposit_onlyAdmin() external {
        vm.prank(ALICE);
        vm.expectRevert();
        nft.deposit(1);
    }

    function test_deposit_zero_reverts() external {
        vm.prank(ADMIN);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__ZeroQuantity.selector);
        nft.deposit(0);
    }

    function test_deposit_reverts_ifAllowanceInsufficient() external {
        vm.prank(ADMIN);
        usdc.approve(address(nft), 0);

        vm.prank(ADMIN);
        vm.expectRevert();
        nft.deposit(1_000_000);
    }

    function test_deposit_transfersERC20() external {
        uint256 adminBalBefore = usdc.balanceOf(ADMIN);
        uint256 contractBalBefore = usdc.balanceOf(address(nft));

        vm.prank(ADMIN);
        nft.deposit(5_000_000);

        assertEq(usdc.balanceOf(ADMIN), adminBalBefore - 5_000_000);
        assertEq(usdc.balanceOf(address(nft)), contractBalBefore + 5_000_000);
    }

    // ============================================================
    // withdraw(to, amount) (V3: onlyRole(DEFAULT_ADMIN_ROLE), after dueDate)
    // ============================================================

    function test_withdraw_onlyAdmin() external afterDueDate {
        vm.prank(ALICE);
        vm.expectRevert();
        nft.withdraw(ALICE, 1);
    }

    function test_withdraw_reverts_zeroAddress() external afterDueDate {
        vm.prank(ADMIN);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__ZeroAddress.selector);
        nft.withdraw(address(0), 1);
    }

    function test_withdraw_reverts_insufficientBalance() external afterDueDate {
        uint256 bal = usdc.balanceOf(address(nft));

        vm.prank(ADMIN);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__InsufficientBalance.selector);
        nft.withdraw(DAVID, bal + 1);
    }

    function test_withdraw_transfersERC20_afterDueDate() external afterDueDate {
        // setup'ta onchain alım var => contract’ta USDC olmalı; yoksa da önce deposit yap.
        if (usdc.balanceOf(address(nft)) < 7_000_000) {
            vm.prank(ADMIN);
            nft.deposit(20_000_000);
        }

        uint256 amount = 7_000_000;
        uint256 toBefore = usdc.balanceOf(DAVID);
        uint256 contractBefore = usdc.balanceOf(address(nft));

        vm.prank(ADMIN);
        nft.withdraw(DAVID, amount);

        assertEq(usdc.balanceOf(DAVID), toBefore + amount);
        assertEq(usdc.balanceOf(address(nft)), contractBefore - amount);
    }

    // ============================================================
    // payProceeds(tokenId, isOnchain) (V3: onlyRole(OPERATOR_ROLE))
    // ============================================================

    function test_payProceeds_onlyOperator() external afterDueDateWithProceeds {
        vm.prank(ALICE);
        vm.expectRevert();
        nft.payProceeds(aliceToken, true);
    }

    function test_payProceeds_reverts_ifAlreadyPaid() external afterDueDateWithProceeds {
        vm.prank(OP);
        nft.payProceeds(aliceToken, false);

        vm.prank(OP);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__ProceedsAlreadyPaid.selector);
        nft.payProceeds(aliceToken, true);
    }

    function test_payProceeds_onchain_transfersAndSetsStatus() external afterDueDateWithProceedsAndLiquidity {
        uint256 proceeds = nft.auctionProceedsPerToken();
        address holder = nft.ownerOf(aliceToken);

        uint256 holderBefore = usdc.balanceOf(holder);
        uint256 contractBefore = usdc.balanceOf(address(nft));
        assertTrue(contractBefore >= proceeds, "need liquidity");

        assertTrue(!_readProceedStatus(aliceToken), "status must be false before");

        vm.prank(OP);
        nft.payProceeds(aliceToken, true);

        assertTrue(_readProceedStatus(aliceToken), "status must be true after");
        assertEq(usdc.balanceOf(holder), holderBefore + proceeds);
        assertEq(usdc.balanceOf(address(nft)), contractBefore - proceeds);
    }

    function test_payProceeds_offchain_setsStatus_noERC20Transfer() external afterDueDateWithProceeds {
        uint256 ericToken = _findProceedsEligibleTokenOwnedBy(ERIC);
        address holder = nft.ownerOf(ericToken);

        uint256 holderBefore = usdc.balanceOf(holder);
        uint256 contractBefore = usdc.balanceOf(address(nft));

        vm.prank(OP);
        nft.payProceeds(ericToken, false);

        assertTrue(_readProceedStatus(ericToken));
        assertEq(usdc.balanceOf(holder), holderBefore);
        assertEq(usdc.balanceOf(address(nft)), contractBefore);
    }

    function test_payProceeds_onchain_reverts_insufficientBalance_andRollsBackStatus()
        external
        afterDueDateWithProceeds
    {
        // Contract’ı boşalt -> sonra onchain proceeds fail etsin
        uint256 bal = usdc.balanceOf(address(nft));
        if (bal > 0) {
            vm.prank(ADMIN);
            nft.withdraw(ADMIN, bal);
        }

        uint256 proceeds = nft.auctionProceedsPerToken();
        assertTrue(proceeds > 0);

        uint256 ericToken = _findProceedsEligibleTokenOwnedBy(ERIC);
        bool statusBefore = _readProceedStatus(ericToken);

        vm.prank(OP);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__InsufficientBalance.selector);
        nft.payProceeds(ericToken, true);

        assertEq(_readProceedStatus(ericToken), statusBefore, "status must rollback on revert");
    }

    function test_payProceeds_reverts_forNonexistentToken() external afterDueDateWithProceeds {
        vm.prank(OP);
        vm.expectRevert(); // ownerOf revert
        nft.payProceeds(type(uint256).max, false);
    }

    // ============================================================
    // tokenURI / metadata tests
    // ============================================================

    function test_tokenURI_switchesToFinalAfterProceedsPaid() external afterDueDateWithProceeds {
        string memory beforeUri = nft.tokenURI(aliceToken);

        vm.prank(OP);
        nft.payProceeds(aliceToken, false);

        string memory afterUri = nft.tokenURI(aliceToken);

        assertTrue(_contains(afterUri, "ipfs://final/"));
        assertTrue(keccak256(bytes(beforeUri)) != keccak256(bytes(afterUri)));
    }

    function test_setTokenURIs_emitsTokenURIsUpdated() external {
        // supply>0 garanti (setup’ta mint var)
        vm.prank(OP);
        vm.expectEmit(false, false, false, true);
        emit TokenURIsUpdated("ipfs://base/", "ipfs://base2/", "ipfs://final/", "ipfs://final2/");
        nft.setTokenURIs("ipfs://base2/", "ipfs://final2/");
    }

    // ============================================================
    // Helpers
    // ============================================================

    function _readSalePrice(uint256 tokenId) internal view returns (uint256) {
        (uint256 salePrice,,,) = nft.getTokenDetails(tokenId);
        return salePrice;
    }

    function _readProceedStatus(uint256 tokenId) internal view returns (bool) {
        (, bool proceedStatus,,) = nft.getTokenDetails(tokenId);
        return proceedStatus;
    }

    function _findProceedsEligibleTokenOwnedBy(address who) internal view returns (uint256) {
        // Proceeds "teknik olarak" salePrice != 0 şartı aramıyor,
        // ama bizim senaryoda "satılmış token" seçmek daha anlamlı (refund/proceeds yaşam döngüsü).
        uint256 supply = nft.totalSupply();
        for (uint256 tokenId = 0; tokenId < supply + 50; tokenId++) {
            try nft.ownerOf(tokenId) returns (address o) {
                if (o == who && _readSalePrice(tokenId) != 0) return tokenId;
            } catch {}
        }
        revert("no proceeds-eligible token found for owner");
    }

    function _contains(string memory haystack, string memory needle) internal pure returns (bool) {
        bytes memory h = bytes(haystack);
        bytes memory n = bytes(needle);
        if (n.length == 0 || h.length < n.length) return false;

        for (uint256 i = 0; i <= h.length - n.length; i++) {
            bool ok = true;
            for (uint256 j = 0; j < n.length; j++) {
                if (h[i + j] != n[j]) {
                    ok = false;
                    break;
                }
            }
            if (ok) return true;
        }
        return false;
    }
}
