// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {ArtSenseV2} from "../../../src/ArtSenseV2Optimized.sol";
import {DeployArtSenseV2Optimized} from "../../../script/DeployArtSenseV2Optimized.s.sol";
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
    // Events (isimler farklıysa uyarlarsın)
    event ContractURIUpdated(string newContractURI);
    event BatchMetadataUpdate(uint256 _fromTokenId, uint256 _toTokenId);

    address internal ALICE = makeAddr("alice");
    address internal BOB = makeAddr("bob");
    address internal CAROL = makeAddr("carol");
    address internal DAVID = makeAddr("david");
    address internal ERIC = makeAddr("eric");
    address internal OWNER = 0x1804c8AB1F12E6bbf3894d4083f33e07309d1f38;

    ArtSenseV2 internal nftContract;
    HelperConfig.NetworkConfig internal networkConfig;
    USDCMock internal usdc;

    function setUp() external {
        DeployArtSenseV2Optimized deployer = new DeployArtSenseV2Optimized();
        (nftContract, networkConfig) = deployer.run();

        OWNER = nftContract.owner();

        usdc = USDCMock(networkConfig.paymentToken);

        vm.startPrank(OWNER);
        usdc.mint(ALICE, 1_000_000e6);
        usdc.mint(BOB, 1_000_000e6);
        usdc.mint(CAROL, 1_000_000e6);
        usdc.mint(DAVID, 1_000_000e6);
        usdc.mint(ERIC, 1_000_000e6);
        usdc.mint(OWNER, 1_000_000e6);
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
        vm.prank(OWNER);
        usdc.approve(address(nftContract), type(uint256).max);
    }

    // ---------------------------
    // Constructor / initial state
    // ---------------------------

    function test_init_paymentToken_fromNetworkConfig() external view {
        assertEq(address(nftContract.paymentToken()), networkConfig.paymentToken);
    }

    // İstersen burada diğer init değerlerini de sabitle:
    // - dueDate > block.timestamp (deploy script böyle kuruyorsa)
    // - PUBLIC_SUPPLY, RESERVE_SUPPLY gibi constant'lar expected mı
    // - saleEnabled default true/false
    // Bu değerleri deploy scriptine göre assert edebilirsin.

    // ---------------------------
    // setSaleEnabled
    // ---------------------------

    function test_setSaleEnabled_onlyOwner() external {
        vm.prank(ALICE);
        vm.expectRevert();
        nftContract.setSaleEnabled(false);
    }

    function test_setSaleEnabled_updatesState() external {
        vm.prank(OWNER);
        nftContract.setSaleEnabled(false);
        assertEq(nftContract.saleEnabled(), false);

        vm.prank(OWNER);
        nftContract.setSaleEnabled(true);
        assertEq(nftContract.saleEnabled(), true);
    }

    // ---------------------------
    // setMaxPerWallet / exclusions
    // ---------------------------

    function test_setMaxPerWallet_onlyOwner() external {
        vm.prank(BOB);
        vm.expectRevert();
        nftContract.setMaxPerWallet(7);
    }

    function test_setMaxPerWallet_updatesState() external {
        vm.prank(OWNER);
        nftContract.setMaxPerWallet(7);
        assertEq(nftContract.maxPerWallet(), 7);
    }

    function test_setWalletLimitExcludedWallet_onlyOwner() external {
        vm.prank(CAROL);
        vm.expectRevert();
        nftContract.setWalletLimitExcludedWallet(ALICE, true);
    }

    function test_setWalletLimitExcludedWallet_updatesMapping() external {
        assertEq(nftContract.walletLimitExcludedAddresses(ALICE), false);

        vm.prank(OWNER);
        nftContract.setWalletLimitExcludedWallet(ALICE, true);
        assertEq(nftContract.walletLimitExcludedAddresses(ALICE), true);

        vm.prank(OWNER);
        nftContract.setWalletLimitExcludedWallet(ALICE, false);
        assertEq(nftContract.walletLimitExcludedAddresses(ALICE), false);
    }

    // ---------------------------
    // setPaymentToken
    // ---------------------------

    function test_setPaymentToken_onlyOwner() external {
        USDCMock newPaymentToken = new USDCMock("USDCMock", "MUSDC", 10e28);

        vm.prank(DAVID);
        vm.expectRevert();
        nftContract.setPaymentToken(address(newPaymentToken));
    }

    function test_setPaymentToken_zeroAddress_reverts() external {
        vm.prank(OWNER);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__ZeroAddress.selector);
        nftContract.setPaymentToken(address(0));
    }

    function test_setPaymentToken_decimalsNotSix_reverts() external {
        BadERC20Mock bad = new BadERC20Mock(10);

        vm.prank(OWNER);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__InvalidPaymentTokenDecimals.selector);
        nftContract.setPaymentToken(address(bad));
    }

    function test_setPaymentToken_decimalsSix_updatesState() external {
        USDCMock good = new USDCMock("USDCMock", "MUSDC", 10e28);

        vm.prank(OWNER);
        nftContract.setPaymentToken(address(good));
        assertEq(address(nftContract.paymentToken()), address(good));
    }

    // ---------------------------
    // setSaleQuantities / setSalePrices
    // ---------------------------

    function test_setSaleQuantities_onlyOwner() external {
        uint256 publicSupply = nftContract.PUBLIC_SUPPLY();
        vm.prank(BOB);
        vm.expectRevert();
        nftContract.setSaleQuantities(1, publicSupply - 1);
    }

    function test_setSaleQuantities_mismatch_reverts() external {
        vm.prank(OWNER);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__TierQuantityMismatch.selector);
        nftContract.setSaleQuantities(1, 1);
    }

    function test_setSaleQuantities_updatesState() external {
        address owner = nftContract.owner();

        uint256 pub = nftContract.PUBLIC_SUPPLY();
        uint256 q1 = pub / 3;
        uint256 q2 = pub - q1;

        vm.prank(owner);
        nftContract.setSaleQuantities(q1, q2);

        assertEq(nftContract.preSaleQuantity(), q1);
        assertEq(nftContract.openSaleQuantity(), q2);
    }

    function test_setSalePrices_onlyOwner() external {
        vm.prank(ALICE);
        vm.expectRevert();
        nftContract.setSalePrices(11e6, 22e6);
    }

    function test_setSalePrices_updatesState() external {
        vm.prank(OWNER);
        nftContract.setSalePrices(11e6, 22e6);

        assertEq(nftContract.preSalePrice(), 11e6);
        assertEq(nftContract.openSalePrice(), 22e6);
    }

    // ---------------------------
    // setRefundParams
    // ---------------------------

    function test_setRefundParams_onlyOwner() external {
        vm.prank(BOB);
        vm.expectRevert();
        nftContract.setRefundParams(100);
    }

    function test_setRefundParams_feeTooHigh_reverts() external {
        vm.prank(OWNER);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__RefundFeeTooHigh.selector);
        nftContract.setRefundParams(10_000);
    }

    function test_setRefundParams_updatesState() external {
        vm.prank(OWNER);
        nftContract.setRefundParams(250);
        assertEq(nftContract.refundFeeBps(), 250);
    }

    // ---------------------------
    // setDueDate
    // ---------------------------

    function test_setDueDate_onlyOwner() external {
        vm.prank(BOB);
        vm.expectRevert();
        nftContract.setDueDate(block.timestamp + 1 days);
    }

    function test_setDueDate_inPast_reverts() external {
        vm.prank(OWNER);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__DueDateInPast.selector);
        nftContract.setDueDate(block.timestamp);
    }

    function test_setDueDate_updatesState() external {
        uint256 newDue = block.timestamp + 10 days;

        vm.prank(OWNER);
        nftContract.setDueDate(newDue);
        assertEq(nftContract.dueDate(), newDue);
    }

    // ---------------------------
    // setAuctionProceeds
    // ---------------------------

    function test_setAuctionProceeds_onlyOwner() external {
        vm.prank(DAVID);
        vm.expectRevert();
        nftContract.setAuctionProceeds(1e6);
    }

    function test_setAuctionProceeds_zero_reverts() external {
        vm.prank(OWNER);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__ZeroQuantity.selector);
        nftContract.setAuctionProceeds(0);
    }

    function test_setAuctionProceeds_updatesState() external {
        vm.prank(OWNER);
        nftContract.setAuctionProceeds(123e6);
        assertEq(nftContract.auctionProceedsPerToken(), 123e6);
    }

    // ---------------------------
    // setBaseContractURI / setBaseTokenURIs
    // ---------------------------

    function test_setBaseContractURI_onlyOwner() external {
        vm.prank(ALICE);
        vm.expectRevert();
        nftContract.setBaseContractURI("ipfs://contract/meta");
    }

    function test_setBaseContractURI_updatesAndEmits() external {
        vm.prank(OWNER);
        vm.expectEmit(false, false, false, true);
        emit ContractURIUpdated("ipfs://contract/meta");
        nftContract.setBaseContractURI("ipfs://contract/meta");

        assertEq(nftContract.contractURI(), "ipfs://contract/meta");
    }

    function test_setBaseTokenURIs_onlyOwner() external {
        vm.prank(BOB);
        vm.expectRevert();
        nftContract.setBaseTokenURIs("ipfs://base/", "ipfs://final/");
    }

    // Bu event testi supply>0 gerektiriyor -> burada yapmıyoruz.
    // Supply yaratmak setter suite'ini "mint" ile kirletmesin diye
    // bunu ownerMint suite'inde test edeceğiz.
    // function test_setBaseTokenURIs_noMint_noBatchEvent() external {
    //     address owner = nftContract.owner();

    //     vm.prank(owner);
    //     nftContract.setBaseTokenURIs("ipfs://base/", "ipfs://final/");

    //     assertEq(nftContract.tokenURI(), "ipfs://base/");
    //     assertEq(nftContract.finalTokenURI(), "ipfs://final/");
    // }

    // ---------------------------
    // pause / unpause
    // ---------------------------

    function test_pause_onlyOwner() external {
        vm.prank(BOB);
        vm.expectRevert();
        nftContract.pause();
    }

    function test_unpause_onlyOwner() external {
        vm.prank(OWNER);
        nftContract.pause();
        assertTrue(nftContract.paused());

        vm.prank(BOB);
        vm.expectRevert();
        nftContract.unpause();
    }

    function test_pause_unpause_updatesState() external {
        vm.prank(OWNER);
        nftContract.pause();
        assertTrue(nftContract.paused());

        vm.prank(OWNER);
        nftContract.unpause();
        assertTrue(!nftContract.paused());
    }
}
