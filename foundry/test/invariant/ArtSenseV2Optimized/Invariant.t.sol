// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test, console} from "forge-std/Test.sol";
import {StdInvariant} from "forge-std/StdInvariant.sol";

import {ArtSenseV2} from "../../../src/ArtSenseV2Optimized.sol";
import {DeployArtSenseV2Optimized} from "../../../script/DeployArtSenseV2Optimized.s.sol";
import {HelperConfig} from "../../../script/HelperConfig.s.sol";
import {USDCMock} from "../../../src/USDCMock.sol";
import {ArtSenseV2Handler} from "./Handler.t.sol";

contract ArtSenseV2Invariant is StdInvariant, Test {
    ArtSenseV2Handler public handler;

    ArtSenseV2 public nft;
    HelperConfig.NetworkConfig public cfg;
    USDCMock public usdc;
    address public OWNER;

    address[] public users;

    function setUp() public {
        DeployArtSenseV2Optimized deployer = new DeployArtSenseV2Optimized();
        (nft, cfg) = deployer.run();

        OWNER = nft.owner();
        usdc = USDCMock(cfg.paymentToken);

        // 30 kullanıcı
        for (uint256 i = 0; i < 30; i++) {
            users.push(makeAddr(string.concat("user_", vm.toString(i))));
        }

        // USDC dağıt + approve
        vm.startPrank(OWNER);
        usdc.mint(OWNER, 10_000_000e6);
        for (uint256 i = 0; i < users.length; i++) {
            usdc.mint(users[i], 10_000_000e6);
        }
        vm.stopPrank();

        vm.prank(OWNER);
        usdc.approve(address(nft), type(uint256).max);

        for (uint256 i = 0; i < users.length; i++) {
            vm.prank(users[i]);
            usdc.approve(address(nft), type(uint256).max);
        }

        vm.prank(OWNER);
        nft.setWalletLimitExcludedWallet(users[0], true);

        // Handler kurulumu
        handler = new ArtSenseV2Handler(nft, usdc, OWNER, users);

        // Fuzz selector’ları
        bytes4[] memory selectors = new bytes4[](10);
        selectors[0] = handler.act_purchaseOnchain.selector;
        selectors[1] = handler.act_purchaseWeb2.selector;
        selectors[2] = handler.act_refundOnchain.selector;
        selectors[3] = handler.act_refundWeb2.selector;
        selectors[4] = handler.act_payProceeds.selector;
        selectors[5] = handler.act_deposit.selector;
        selectors[6] = handler.act_withdraw.selector;
        selectors[7] = handler.act_toggleSale.selector;
        selectors[8] = handler.act_warpTime.selector;
        selectors[9] = handler.act_ownerMintSelf.selector;

        targetSelector(FuzzSelector({addr: address(handler), selectors: selectors}));
        targetContract(address(handler));

        assertEq(address(nft), handler.debugNftAddr(), "nft addr mismatch right after handler deploy");
    }

    // ============================================================
    // Invariants
    // ============================================================

    function invariant_supplyAndMintCountersNeverExceedCaps() external view {
        // Basic caps
        assertLe(nft.publicMinted(), nft.PUBLIC_SUPPLY(), "publicMinted > PUBLIC_SUPPLY");
        assertLe(nft.reservedMinted(), nft.RESERVE_SUPPLY(), "reservedMinted > RESERVE_SUPPLY");

        // totalSupply, maxSupply cap (cfg.maxSupply=100)
        assertLe(nft.totalSupply(), nft.MAX_SUPPLY(), "totalSupply > MAX_SUPPLY");
    }

    function invariant_inventoryTokensAreHeldByContractAndNotRefundable() external view {
        uint256 invLen = handler.inventoryLength();
        for (uint256 i = 0; i < invLen; i++) {
            uint256 tokenId = handler.inventoryAt(i);
            // contract owns inventory token
            assertEq(nft.ownerOf(tokenId), address(nft), "inventory token not owned by contract");

            // salePrice must be 0 after refund
            (uint256 salePrice,) = nft.tokenInfo(tokenId);
            assertEq(salePrice, 0, "inventory token salePrice must be 0");
        }
    }

    function invariant_ghostOwnerMappingAgreesForKnownTokens() external view {
        // Handler takip ettiği tokenId’leri iter eder ve ownerOf ile karşılaştırır
        uint256[] memory tracked = handler.getTrackedTokenIds();
        for (uint256 i = 0; i < tracked.length; i++) {
            uint256 tokenId = tracked[i];
            address expected = handler.ghostOwnerOf(tokenId);
            // expected=address(0) ise handler bu tokenı “takip etmiyor” sayar
            if (expected == address(0)) continue;
            assertEq(nft.ownerOf(tokenId), expected, "ownerOf mismatch vs ghost");
        }
    }

    function invariant_proceedsStatusMatchesGhostForKnownTokens() external view {
        uint256[] memory paid = handler.getProceedsPaidTokenIds();
        for (uint256 i = 0; i < paid.length; i++) {
            uint256 tokenId = paid[i];
            (, bool proceedStatus) = nft.tokenInfo(tokenId);
            assertTrue(proceedStatus, "ghost says proceeds paid but proceedStatus=false");
        }
    }

    function statefulFuzz_contractUSDCBalanceMatchesExpectedBalance() external view {
        assertEq(
            handler.actualContractUSDC(),
            handler.expectedContractUSDC(),
            "actual and expected contract balances don't match"
        );
    }
}

