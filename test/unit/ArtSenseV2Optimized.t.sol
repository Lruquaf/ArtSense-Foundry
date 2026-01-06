// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {ArtSenseV2} from "../../src/ArtSenseV2Optimized.sol";
import {DeployArtSenseV2Optimized} from "../../script/DeployArtSenseV2Optimized.s.sol";
import {HelperConfig} from "../../script/HelperConfig.s.sol";
import {USDCMock} from "../../src/USDCMock.sol";

contract ArtSenseV2Web3FlowTest is Test {
    // Kontrat event'leri
    event Minted(address indexed buyer, uint256 quantity, uint256 totalPaidUSDC, uint256 publicMintedAfter);
    event Refunded(address indexed owner, uint256 tokenId, uint256 usdcAmount);

    address ALICE = makeAddr("alice");
    address BOB = makeAddr("bob");

    ArtSenseV2 nftContract;
    HelperConfig.NetworkConfig networkConfig;
    USDCMock usdc;

    function setUp() external {
        DeployArtSenseV2Optimized deployer = new DeployArtSenseV2Optimized();
        (nftContract, networkConfig) = deployer.run();

        usdc = USDCMock(networkConfig.paymentToken);

        // Kullanıcılara USDC dağıt
        usdc.mint(ALICE, 1_000_000e6);
        usdc.mint(BOB, 1_000_000e6);

        // Approve
        vm.prank(ALICE);
        usdc.approve(address(nftContract), type(uint256).max);

        vm.prank(BOB);
        usdc.approve(address(nftContract), type(uint256).max);
    }

    // -------------------------
    // PURCHASE TESTS (Web3)
    // -------------------------

    function test_purchase_reverts_when_sale_off() public {
        nftContract.setSaleEnabled(false);

        vm.prank(ALICE);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__SaleOff.selector);
        nftContract.purchase(1);
    }

    function test_purchase_reverts_when_quantity_zero() public {
        nftContract.setSaleEnabled(true);

        vm.prank(ALICE);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__ZeroQuantity.selector);
        nftContract.purchase(0);
    }

    function test_purchase_mints_and_charges_tier1_price() public {
        nftContract.setSaleEnabled(true);

        uint256 qty = 2;
        uint256 expectedCost = networkConfig.priceTier1 * qty;

        uint256 aliceBalBefore = usdc.balanceOf(ALICE);
        uint256 nftContractBalBefore = usdc.balanceOf(address(nftContract));

        vm.prank(ALICE);
        vm.expectEmit(true, false, false, true, address(nftContract));
        emit Minted(ALICE, qty, expectedCost, qty);
        nftContract.purchase(qty);

        assertEq(nftContract.balanceOf(ALICE), qty);
        assertEq(usdc.balanceOf(ALICE), aliceBalBefore - expectedCost);
        assertEq(usdc.balanceOf(address(nftContract)), nftContractBalBefore + expectedCost);

        // ERC721A varsayılan stnftContract tokenId = 0
        // assertEq(nftContract.pricePaid(0), networkConfig.priceTier1);
        // assertEq(nftContract.pricePaid(1), networkConfig.priceTier1);
    }

    function test_purchase_crosses_tier_boundary_sets_pricePaid_correctly() public {
        nftContract.setSaleEnabled(true);

        // Tier1=15. Önce 14 al, sonra 2 al => tokenId 14 Tier1, tokenId 15 Tier2
        vm.prank(ALICE);
        nftContract.purchase(14);

        uint256 aliceBalBefore = usdc.balanceOf(ALICE);
        uint256 expectedCost = networkConfig.priceTier1 + networkConfig.priceTier2;

        vm.prank(ALICE);
        nftContract.purchase(2);

        assertEq(nftContract.balanceOf(ALICE), 16);
        // assertEq(nftContract.pricePaid(14), networkConfig.priceTier1);
        // assertEq(nftContract.pricePaid(15), networkConfig.priceTier2);

        assertEq(usdc.balanceOf(ALICE), aliceBalBefore - expectedCost);
    }

    // -------------------------
    // REFUND TESTS (Web3)
    // -------------------------

    function test_refund_reverts_after_dueDate() public {
        nftContract.setSaleEnabled(true);

        vm.prank(ALICE);
        nftContract.purchase(1);

        vm.warp(block.timestamp + networkConfig.refundDuration + 1);

        vm.prank(ALICE);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__RefundEnded.selector);
        nftContract.refund(0);
    }

    function test_refund_happy_path_pays_minus_fee_and_moves_token_to_contract() public {
        nftContract.setSaleEnabled(true);

        // 1) purchase
        vm.prank(ALICE);
        nftContract.purchase(1);

        // 2) refund için approve gerekiyor (refund() içi transferFrom kullanıyor)
        vm.prank(ALICE);
        nftContract.approve(address(nftContract), 0);

        uint256 paid = networkConfig.priceTier1;
        uint256 fee = (paid * networkConfig.refundFeeBps) / nftContract.BPS_DENOM();
        uint256 expectedRefund = paid - fee;

        uint256 aliceBalBefore = usdc.balanceOf(ALICE);

        vm.prank(ALICE);
        vm.expectEmit(true, false, false, true, address(nftContract));
        emit Refunded(ALICE, 0, expectedRefund);
        nftContract.refund(0);

        assertEq(nftContract.ownerOf(0), address(nftContract));
        // assertEq(nftContract.pricePaid(0), 0);
        assertEq(usdc.balanceOf(ALICE), aliceBalBefore + expectedRefund);

        uint256[] memory refunded = nftContract.getRefundedTokens();
        assertEq(refunded.length, 1);
        assertEq(refunded[0], 0);
    }
}
