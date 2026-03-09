// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {StdInvariant} from "forge-std/StdInvariant.sol";

import {ArtSenseV3} from "../../../src/ArtSenseV3.sol";
import {DeployArtSenseV3} from "../../../script/DeployArtSenseV3.s.sol";
import {HelperConfig} from "../../../script/HelperConfig.s.sol";
import {USDCMock} from "../../../src/USDCMock.sol";
import {ArtSenseV3Handler} from "./Handler.t.sol";

contract ArtSenseV3Invariant is StdInvariant, Test {
    ArtSenseV3Handler public handler;

    ArtSenseV3 public nft;
    HelperConfig.NetworkConfig public cfg;
    USDCMock public usdc;

    address public ADMIN; // multisigAdmin (DEFAULT_ADMIN_ROLE)
    address public OPERATOR; // operators[1] (OPERATOR_ROLE)

    address[] public users;

    function setUp() public {
        // Deploy V3
        DeployArtSenseV3 deployer = new DeployArtSenseV3();
        (nft, cfg) = deployer.run();

        // Config -> roles
        ADMIN = cfg.multisigAdmin;
        OPERATOR = cfg.operators[1];

        usdc = USDCMock(cfg.paymentToken);

        // 30 kullanıcı
        for (uint256 i = 0; i < 30; i++) {
            users.push(makeAddr(string.concat("user_", vm.toString(i))));
        }

        // USDC dağıt + approve
        // Not: USDCMock mint yetkisi sende nasıl kurguluysa buna göre ayarla.
        // Mevcut projende "mock minter" tarzı kullanıyordun: OWNER/admin mint edebiliyor varsayıyorum.
        address USDC_OWNER = usdc.owner();

        vm.startPrank(USDC_OWNER);
        usdc.mint(ADMIN, 10_000_000e6);
        for (uint256 i = 0; i < users.length; i++) {
            usdc.mint(users[i], 10_000_000e6);
        }
        vm.stopPrank();

        vm.prank(ADMIN);
        usdc.approve(address(nft), type(uint256).max);

        for (uint256 i = 0; i < users.length; i++) {
            vm.prank(users[i]);
            usdc.approve(address(nft), type(uint256).max);
        }

        // Opsiyonel: bir kullanıcıyı wallet limitten muaf tut
        vm.prank(OPERATOR);
        nft.addWalletLimitExcludedWallet(users[0]);

        // Sale ON (fuzzer purchase yapabilsin)
        vm.prank(OPERATOR);
        nft.setSaleEnabled(true);

        // Handler kurulumu
        handler = new ArtSenseV3Handler(nft, usdc, ADMIN, OPERATOR, users);

        // nextMintTokenId başlangıcı: V3 tokenId start 0 varsayımıyla 0.
        // Eğer startTokenId farklıysa handler içinde keşfetmen gerekir.
        // Burada set etmiyoruz; handler default 0.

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
        assertLe(nft.publicMinted(), nft.PUBLIC_SUPPLY(), "publicMinted > PUBLIC_SUPPLY");
        assertLe(nft.reservedMinted(), nft.RESERVE_SUPPLY(), "reservedMinted > RESERVE_SUPPLY");
        assertLe(nft.totalSupply(), nft.MAX_SUPPLY(), "totalSupply > MAX_SUPPLY");
    }

    function invariant_inventoryTokensAreHeldByContractAndNotRefundable() external view {
        uint256 invLen = handler.inventoryLength();
        for (uint256 i = 0; i < invLen; i++) {
            uint256 tokenId = handler.inventoryAt(i);

            assertEq(nft.ownerOf(tokenId), address(nft), "inventory token not owned by contract");

            (uint256 salePrice,,,) = nft.getTokenDetails(tokenId);
            assertEq(salePrice, 0, "inventory token salePrice must be 0");
        }
    }

    function invariant_ghostOwnerMappingAgreesForKnownTokens() external view {
        uint256[] memory tracked = handler.getTrackedTokenIds();
        for (uint256 i = 0; i < tracked.length; i++) {
            uint256 tokenId = tracked[i];
            address expected = handler.ghostOwnerOf(tokenId);
            if (expected == address(0)) continue;
            assertEq(nft.ownerOf(tokenId), expected, "ownerOf mismatch vs ghost");
        }
    }

    function invariant_proceedsStatusMatchesGhostForKnownTokens() external view {
        uint256[] memory paid = handler.getProceedsPaidTokenIds();
        for (uint256 i = 0; i < paid.length; i++) {
            uint256 tokenId = paid[i];
            (, bool proceedStatus,,) = nft.getTokenDetails(tokenId);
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
