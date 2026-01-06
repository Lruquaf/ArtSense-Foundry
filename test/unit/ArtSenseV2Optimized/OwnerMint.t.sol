// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {ArtSenseV2} from "../../../src/ArtSenseV2Optimized.sol";
import {DeployArtSenseV2Optimized} from "../../../script/DeployArtSenseV2Optimized.s.sol";
import {HelperConfig} from "../../../script/HelperConfig.s.sol";
import {USDCMock} from "../../../src/USDCMock.sol";

contract OwnerMint is Test {
    // Events (isimler farklıysa uyarlarsın)
    event OwnerMinted(address indexed to, uint256 quantity);
    event BatchMetadataUpdate(uint256 _fromTokenId, uint256 _toTokenId);

    address internal ALICE = makeAddr("alice");
    address internal BOB = makeAddr("bob");
    address internal CAROL = makeAddr("carol");
    address internal DAVID = makeAddr("david");
    address internal ERIC = makeAddr("eric");

    // Not: Deployer owner'ı farklı set edebilir; setUp'ta override ediyoruz.
    address internal OWNER = 0x1804c8AB1F12E6bbf3894d4083f33e07309d1f38;

    ArtSenseV2 internal nftContract;
    HelperConfig.NetworkConfig internal networkConfig;
    USDCMock internal usdc;

    function setUp() external {
        DeployArtSenseV2Optimized deployer = new DeployArtSenseV2Optimized();
        (nftContract, networkConfig) = deployer.run();

        OWNER = nftContract.owner();

        usdc = USDCMock(networkConfig.paymentToken);

        // USDC dağıtımı (admin suite ile aynı stil)
        vm.startPrank(OWNER);
        usdc.mint(ALICE, 1_000_000e6);
        usdc.mint(BOB, 1_000_000e6);
        usdc.mint(CAROL, 1_000_000e6);
        usdc.mint(DAVID, 1_000_000e6);
        usdc.mint(ERIC, 1_000_000e6);
        usdc.mint(OWNER, 1_000_000e6);
        vm.stopPrank();

        // Approve (admin suite ile aynı)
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

    // ============================================================
    // ownerMint
    // ============================================================

    function test_ownerMint_happyPath_incrementsStateAndEmits() external {
        uint256 supplyBefore = nftContract.totalSupply();
        uint256 reservedBefore = nftContract.reservedMinted();
        uint256 balBefore = nftContract.balanceOf(ALICE);

        vm.prank(OWNER);
        vm.expectEmit(true, false, false, true);
        emit OwnerMinted(OWNER, 3);
        nftContract.ownerMint(OWNER, 3);

        assertEq(nftContract.totalSupply(), supplyBefore + 3, "totalSupply should increase");
        assertEq(nftContract.reservedMinted(), reservedBefore + 3, "reservedMinted should increase");
        assertEq(nftContract.balanceOf(OWNER), balBefore + 3, "balance should increase");
    }

    function test_ownerMint_zeroQuantity_reverts() external {
        vm.prank(OWNER);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__ZeroQuantity.selector);
        nftContract.ownerMint(OWNER, 0);
    }

    function test_ownerMint_reserveExceeded_reverts() external {
        uint256 reserveSupply = nftContract.RESERVE_SUPPLY();
        uint256 reservedMinted_ = nftContract.reservedMinted();

        // remaining + 1
        uint256 tooMuch = (reserveSupply - reservedMinted_) + 1;

        vm.prank(OWNER);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__ReserveExceeded.selector);
        nftContract.ownerMint(OWNER, tooMuch);
    }

    function test_ownerMint_onlyOwner_revertsForNonOwner() external {
        vm.prank(ALICE);
        vm.expectRevert(); // OwnableUnauthorizedAccount(...) veya custom onlyOwner fark etmez
        nftContract.ownerMint(ALICE, 1);
    }

    // ============================================================
    // Mint sonrası EIP-4906 BatchMetadataUpdate (setter ile bağlı)
    // ============================================================

    /// @dev Doküman varsayımı: supply>0 ise BatchMetadataUpdate(0, totalSupply-1).
    /// Eğer ERC721A startTokenId() 1 ise, bu testi startTokenId'a göre ayarlamalısın.
    function test_setBaseTokenURIs_withSupply_emitsBatchMetadataUpdate() external {
        vm.prank(OWNER);
        nftContract.ownerMint(OWNER, 2);
        assertEq(nftContract.totalSupply(), 2);

        uint256 totalSupply = nftContract.totalSupply();

        vm.prank(OWNER);
        vm.expectEmit(false, false, false, true);
        emit BatchMetadataUpdate(0, totalSupply - 1);
        nftContract.setBaseTokenURIs("ipfs://base2/", "ipfs://final2/");

        assertEq(nftContract.tokenURI(0), "ipfs://base2/");
        // assertEq(nftContract.finalTokenURI(), "ipfs://final2/");
    }
}
