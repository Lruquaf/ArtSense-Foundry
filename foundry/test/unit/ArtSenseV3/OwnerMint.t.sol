// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";

import {ArtSenseV3} from "../../../src/ArtSenseV3.sol";
import {DeployArtSenseV3} from "../../../script/DeployArtSenseV3.s.sol";
import {HelperConfig} from "../../../script/HelperConfig.s.sol";
import {USDCMock} from "../../../src/USDCMock.sol";

contract OwnerMint is Test {
    // Events (V3)
    event OwnerMinted(address indexed to, uint256 quantity);
    event BatchMetadataUpdate(uint256 _fromTokenId, uint256 _toTokenId);

    address internal ALICE = makeAddr("alice");
    address internal BOB = makeAddr("bob");
    address internal CAROL = makeAddr("carol");
    address internal DAVID = makeAddr("david");
    address internal ERIC = makeAddr("eric");

    // Roles
    address internal ADMIN; // multisigAdmin (DEFAULT_ADMIN_ROLE)
    address internal OP; // operators[1] (OPERATOR_ROLE)

    ArtSenseV3 internal nftContract;
    HelperConfig.NetworkConfig internal networkConfig;
    USDCMock internal usdc;

    function setUp() external {
        DeployArtSenseV3 deployer = new DeployArtSenseV3();
        (nftContract, networkConfig) = deployer.run();

        ADMIN = networkConfig.multisigAdmin;
        OP = networkConfig.operators[1];

        usdc = USDCMock(networkConfig.paymentToken);

        // USDC dağıtımı: mint yetkisi kimdeyse onunla mint edelim
        // (USDCMock owner() yoksa, bunu networkConfig.account ile değiştir)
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

        // Approve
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

    // ============================================================
    // ownerMint (V3: onlyRole(OPERATOR_ROLE))
    // ============================================================

    function test_ownerMint_happyPath_incrementsStateAndEmits() external {
        uint256 supplyBefore = nftContract.totalSupply();
        uint256 reservedBefore = nftContract.reservedMinted();
        uint256 balBefore = nftContract.balanceOf(ADMIN);

        vm.prank(OP);
        vm.expectEmit(true, false, false, true);
        emit OwnerMinted(ADMIN, 3);
        nftContract.ownerMint(ADMIN, 3);

        assertEq(nftContract.totalSupply(), supplyBefore + 3, "totalSupply should increase");
        assertEq(nftContract.reservedMinted(), reservedBefore + 3, "reservedMinted should increase");
        assertEq(nftContract.balanceOf(ADMIN), balBefore + 3, "balance should increase");
    }

    function test_ownerMint_zeroQuantity_reverts() external {
        vm.prank(OP);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__ZeroQuantity.selector);
        nftContract.ownerMint(ALICE, 0);
    }

    function test_ownerMint_reserveExceeded_reverts() external {
        uint256 reserveSupply = nftContract.RESERVE_SUPPLY();
        uint256 reservedMinted_ = nftContract.reservedMinted();

        uint256 tooMuch = (reserveSupply - reservedMinted_) + 1;

        vm.prank(OP);
        vm.expectRevert(ArtSenseV3.ArtSenseV3__ReserveExceeded.selector);
        nftContract.ownerMint(ALICE, tooMuch);
    }

    function test_ownerMint_onlyOperator_revertsForNonOperator() external {
        vm.prank(ALICE);
        vm.expectRevert(); // AccessControl revert
        nftContract.ownerMint(ALICE, 1);
    }

    // ============================================================
    // Mint sonrası EIP-4906 BatchMetadataUpdate (setTokenURIs ile)
    // ============================================================

    /// @dev V3 setTokenURIs: totalSupply>0 ise BatchMetadataUpdate(0, totalSupply-1) emit eder.
    function test_setTokenURIs_withSupply_emitsBatchMetadataUpdate() external {
        vm.prank(OP);
        nftContract.ownerMint(ALICE, 2);
        assertEq(nftContract.totalSupply(), 2);

        uint256 totalSupply = nftContract.totalSupply();

        vm.prank(OP);
        vm.expectEmit(false, false, false, true);
        emit BatchMetadataUpdate(0, totalSupply - 1);
        nftContract.setTokenURIs("ipfs://base2/", "ipfs://final2/");

        // TokenId 0 mint edildi varsayımı (ERC721A startTokenId default 0)
        assertEq(nftContract.tokenURI(0), "ipfs://base2/");
    }
}
