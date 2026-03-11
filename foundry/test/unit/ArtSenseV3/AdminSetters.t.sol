// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";

import {ArtSenseV3} from "../../../src/ArtSenseV3.sol";
import {DeployArtSenseV3} from "../../../script/DeployArtSenseV3.s.sol";
import {HelperConfig} from "../../../script/HelperConfig.s.sol";
import {USDCMock} from "../../../src/USDCMock.sol";

contract BadERC20Mock {
    uint8 internal _decimals;

    constructor(uint8 d) {
        _decimals = d;
    }

    function decimals() external view returns (uint8) {
        return _decimals;
    }
}

contract AdminSetters is Test {
    // V3 Events
    event ContractURIUpdated(string newURI);
    event TokenURIsUpdated(string oldBaseTokenURI, string newBaseTokenURI, string oldFinalTokenURI, string newFinalTokenURI);
    event WalletLimitExclusionUpdated(address indexed wallet, bool indexed isExcluded);

    address internal ALICE = makeAddr("alice");
    address internal BOB = makeAddr("bob");
    address internal CAROL = makeAddr("carol");
    address internal DAVID = makeAddr("david");
    address internal ERIC = makeAddr("eric");

    // Roles
    address internal ADMIN; // DEFAULT_ADMIN_ROLE (multisig)
    address internal OP; // OPERATOR_ROLE

    ArtSenseV3 internal nftContract;
    HelperConfig.NetworkConfig internal networkConfig;
    USDCMock internal usdc;

    function setUp() external {
        DeployArtSenseV3 deployer = new DeployArtSenseV3();
        (nftContract, networkConfig) = deployer.run();

        ADMIN = networkConfig.multisigAdmin;
        OP = networkConfig.operators[1];

        usdc = USDCMock(networkConfig.paymentToken);

        // USDCMock mint yetkisi genelde token owner’da olur.
        // Deploy script hangi adresle deploy ettiyse owner odur; bunu token’dan okuyup mint yapalım.
        address usdcOwner = usdc.owner();

        vm.startPrank(usdcOwner);
        usdc.mint(ALICE, 1_000_000e6);
        usdc.mint(BOB, 1_000_000e6);
        usdc.mint(CAROL, 1_000_000e6);
        usdc.mint(DAVID, 1_000_000e6);
        usdc.mint(ERIC, 1_000_000e6);
        usdc.mint(ADMIN, 1_000_000e6);
        usdc.mint(OP, 1_000_000e6);
        vm.stopPrank();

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
    }

    // ---------------------------
    // Constructor / initial state
    // ---------------------------

    function test_init_paymentToken_fromNetworkConfig() external view {
        assertEq(address(nftContract.paymentToken()), networkConfig.paymentToken);
    }

    // ---------------------------
    // setSaleEnabled (OPERATOR_ROLE)
    // ---------------------------

    function test_setSaleEnabled_onlyOperator() external {
        vm.prank(ALICE);
        vm.expectRevert();
        nftContract.setSaleEnabled(false);
    }

    function test_setSaleEnabled_updatesState() external {
        vm.prank(OP);
        nftContract.setSaleEnabled(false);
        assertEq(nftContract.saleEnabled(), false);

        vm.prank(OP);
        nftContract.setSaleEnabled(true);
        assertEq(nftContract.saleEnabled(), true);
    }

    // ---------------------------
    // setMaxPerWallet (OPERATOR_ROLE)
    // ---------------------------

    function test_setMaxPerWallet_onlyOperator() external {
        vm.prank(BOB);
        vm.expectRevert();
        nftContract.setMaxPerWallet(7);
    }

    function test_setMaxPerWallet_updatesState() external {
        vm.prank(OP);
        nftContract.setMaxPerWallet(7);
        assertEq(nftContract.maxPerWallet(), 7);
    }

    // ---------------------------
    // wallet limit exclusions (array-based) (OPERATOR_ROLE)
    // ---------------------------

    function test_addWalletLimitExcludedWallet_onlyOperator() external {
        vm.prank(ALICE);
        vm.expectRevert();
        nftContract.addWalletLimitExcludedWallet(ALICE);
    }

    function test_addWalletLimitExcludedWallet_zeroAddress_reverts() external {
        vm.prank(OP);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__ZeroAddress.selector);
        nftContract.addWalletLimitExcludedWallet(address(0));
    }

    function test_addWalletLimitExcludedWallet_addsAndEmits() external {
        assertEq(nftContract.isWalletLimitExcluded(ALICE), false);

        vm.prank(OP);
        vm.expectEmit(true, true, false, true);
        emit WalletLimitExclusionUpdated(ALICE, true);
        nftContract.addWalletLimitExcludedWallet(ALICE);

        assertEq(nftContract.isWalletLimitExcluded(ALICE), true);

        address[] memory list = nftContract.getWalletLimitExcludedAddresses();
        bool found;
        for (uint256 i = 0; i < list.length; i++) {
            if (list[i] == ALICE) {
                found = true;
                break;
            }
        }
        assertTrue(found);
    }

    function test_addWalletLimitExcludedWallet_duplicate_reverts() external {
        vm.startPrank(OP);
        nftContract.addWalletLimitExcludedWallet(ALICE);

        vm.expectRevert(ArtSenseV3.ArtSenseV3__AlreadyExcluded.selector);
        nftContract.addWalletLimitExcludedWallet(ALICE);
        vm.stopPrank();
    }

    function test_removeWalletLimitExcludedWallet_onlyOperator() external {
        vm.prank(ALICE);
        vm.expectRevert();
        nftContract.removeWalletLimitExcludedWallet(ALICE);
    }

    function test_removeWalletLimitExcludedWallet_zeroAddress_reverts() external {
        vm.prank(OP);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__ZeroAddress.selector);
        nftContract.removeWalletLimitExcludedWallet(address(0));
    }

    function test_removeWalletLimitExcludedWallet_notExcluded_reverts() external {
        vm.prank(OP);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__NotExcluded.selector);
        nftContract.removeWalletLimitExcludedWallet(ALICE);
    }

    function test_removeWalletLimitExcludedWallet_removesAndEmits_swapPop() external {
        vm.startPrank(OP);
        nftContract.addWalletLimitExcludedWallet(ALICE);
        nftContract.addWalletLimitExcludedWallet(BOB);
        nftContract.addWalletLimitExcludedWallet(CAROL);

        vm.expectEmit(true, true, false, true);
        emit WalletLimitExclusionUpdated(BOB, false);
        nftContract.removeWalletLimitExcludedWallet(BOB);
        vm.stopPrank();

        assertEq(nftContract.isWalletLimitExcluded(BOB), false);
        assertEq(nftContract.isWalletLimitExcluded(ALICE), true);
        assertEq(nftContract.isWalletLimitExcluded(CAROL), true);

        address[] memory list = nftContract.getWalletLimitExcludedAddresses();
        for (uint256 i = 0; i < list.length; i++) {
            assertTrue(list[i] != BOB);
        }
    }

    // ---------------------------
    // setPaymentToken (DEFAULT_ADMIN_ROLE)
    // ---------------------------

    function test_setPaymentToken_onlyAdmin() external {
        USDCMock newPaymentToken = new USDCMock("USDCMock", "MUSDC", 10e28);

        vm.prank(DAVID);
        vm.expectRevert();
        nftContract.setPaymentToken(address(newPaymentToken));
    }

    function test_setPaymentToken_zeroAddress_reverts() external {
        vm.prank(ADMIN);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__ZeroAddress.selector);
        nftContract.setPaymentToken(address(0));
    }

    function test_setPaymentToken_decimalsNotSix_reverts() external {
        BadERC20Mock bad = new BadERC20Mock(10);

        vm.prank(ADMIN);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__InvalidPaymentTokenDecimals.selector);
        nftContract.setPaymentToken(address(bad));
    }

    function test_setPaymentToken_decimalsSix_updatesState() external {
        USDCMock good = new USDCMock("USDCMock", "MUSDC", 10e28);

        vm.prank(ADMIN);
        nftContract.setPaymentToken(address(good));
        assertEq(address(nftContract.paymentToken()), address(good));
    }

    // ---------------------------
    // setSaleQuantities / setSalePrices (OPERATOR_ROLE)
    // ---------------------------

    function test_setSaleQuantities_onlyOperator() external {
        uint256 publicSupply = nftContract.PUBLIC_SUPPLY();
        vm.prank(BOB);
        vm.expectRevert();
        nftContract.setSaleQuantities(1, publicSupply - 1);
    }

    function test_setSaleQuantities_mismatch_reverts() external {
        vm.prank(OP);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__TierQuantityMismatch.selector);
        nftContract.setSaleQuantities(1, 1);
    }

    function test_setSaleQuantities_updatesState() external {
        uint256 pub = nftContract.PUBLIC_SUPPLY();
        uint256 q1 = pub / 3;
        uint256 q2 = pub - q1;

        vm.prank(OP);
        nftContract.setSaleQuantities(q1, q2);

        assertEq(nftContract.preSaleQuantity(), q1);
        assertEq(nftContract.openSaleQuantity(), q2);
    }

    function test_setSalePrices_onlyOperator() external {
        vm.prank(ALICE);
        vm.expectRevert();
        nftContract.setSalePrices(11e6, 22e6);
    }

    function test_setSalePrices_updatesState() external {
        vm.prank(OP);
        nftContract.setSalePrices(11e6, 22e6);

        assertEq(nftContract.preSalePrice(), 11e6);
        assertEq(nftContract.openSalePrice(), 22e6);
    }

    // ---------------------------
    // setRefundParams (OPERATOR_ROLE)
    // ---------------------------

    function test_setRefundParams_onlyOperator() external {
        vm.prank(BOB);
        vm.expectRevert();
        nftContract.setRefundParams(100);
    }

    function test_setRefundParams_feeTooHigh_reverts() external {
        vm.prank(OP);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__RefundFeeTooHigh.selector);
        nftContract.setRefundParams(10_000);
    }

    function test_setRefundParams_updatesState() external {
        vm.prank(OP);
        nftContract.setRefundParams(250);
        assertEq(nftContract.refundFeeBps(), 250);
    }

    // ---------------------------
    // setDueDate (DEFAULT_ADMIN_ROLE)
    // ---------------------------

    function test_setDueDate_onlyAdmin() external {
        vm.prank(BOB);
        vm.expectRevert();
        nftContract.setDueDate(block.timestamp + 1 days);
    }

    function test_setDueDate_inPast_reverts() external {
        vm.prank(ADMIN);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__DueDateInPast.selector);
        nftContract.setDueDate(block.timestamp);
    }

    function test_setDueDate_updatesState() external {
        uint256 newDue = block.timestamp + 10 days;

        vm.prank(ADMIN);
        nftContract.setDueDate(newDue);
        assertEq(nftContract.dueDate(), newDue);
    }

    // ---------------------------
    // setAuctionProceeds (DEFAULT_ADMIN_ROLE)
    // ---------------------------

    function test_setAuctionProceeds_onlyAdmin() external {
        vm.prank(DAVID);
        vm.expectRevert();
        nftContract.setAuctionProceeds(1e6);
    }

    function test_setAuctionProceeds_zero_reverts() external {
        vm.prank(ADMIN);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__ZeroQuantity.selector);
        nftContract.setAuctionProceeds(0);
    }

    function test_setAuctionProceeds_updatesState() external {
        vm.prank(ADMIN);
        nftContract.setAuctionProceeds(123e6);
        assertEq(nftContract.auctionProceedsPerToken(), 123e6);
    }

    // ---------------------------
    // setBaseContractURI / setTokenURIs (OPERATOR_ROLE)
    // ---------------------------

    function test_setBaseContractURI_onlyOperator() external {
        vm.prank(ALICE);
        vm.expectRevert();
        nftContract.setBaseContractURI("ipfs://contract/meta");
    }

    function test_setBaseContractURI_updatesAndEmits() external {
        vm.prank(OP);
        vm.expectEmit(false, false, false, true);
        emit ContractURIUpdated("ipfs://contract/meta");
        nftContract.setBaseContractURI("ipfs://contract/meta");

        assertEq(nftContract.contractURI(), "ipfs://contract/meta");
    }

    function test_setTokenURIs_onlyOperator() external {
        vm.prank(BOB);
        vm.expectRevert();
        nftContract.setTokenURIs("ipfs://base/", "ipfs://final/");
    }

    // ---------------------------
    // pause / unpause
    // - pause: OPERATOR_ROLE
    // - unpause: DEFAULT_ADMIN_ROLE
    // ---------------------------

    function test_pause_onlyOperator() external {
        vm.prank(BOB);
        vm.expectRevert();
        nftContract.pause();
    }

    function test_unpause_onlyAdmin() external {
        vm.prank(OP);
        nftContract.pause();
        assertTrue(nftContract.paused());

        vm.prank(BOB);
        vm.expectRevert();
        nftContract.unpause();
    }

    function test_pause_unpause_updatesState() external {
        vm.prank(OP);
        nftContract.pause();
        assertTrue(nftContract.paused());

        vm.prank(ADMIN);
        nftContract.unpause();
        assertTrue(!nftContract.paused());
    }
}
