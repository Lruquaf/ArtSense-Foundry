// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {ArtSenseV2} from "../../../src/ArtSenseV2Optimized.sol";
import {DeployArtSenseV2Optimized} from "../../../script/DeployArtSenseV2Optimized.s.sol";
import {HelperConfig} from "../../../script/HelperConfig.s.sol";
import {USDCMock} from "../../../src/USDCMock.sol";

contract Purchase is Test {
    // ------------------------------------------------------------
    // Events (isim/parametreler farklıysa kontratına göre düzelt)
    // ------------------------------------------------------------
    event Minted(address indexed buyer, uint256 quantity, uint256 totalPaidUSDC, uint256 publicMintedAfter);
    event Purchased(address indexed buyer, uint256 quantity, uint256 totalCost, uint8 paymentChannel);
    event BoughtRefunded(address indexed buyer, uint256 tokenId, uint256 salePrice, uint8 paymentChannel);

    // ------------------------------------------------------------
    // Actors
    // ------------------------------------------------------------
    address internal ALICE = makeAddr("alice");
    address internal BOB = makeAddr("bob");
    address internal CAROL = makeAddr("carol");
    address internal DAVID = makeAddr("david");
    address internal ERIC = makeAddr("eric");

    address internal OWNER = 0x1804c8AB1F12E6bbf3894d4083f33e07309d1f38;

    ArtSenseV2 internal nftContract;
    HelperConfig.NetworkConfig internal networkConfig;
    USDCMock internal usdc;

    // ------------------------------------------------------------
    // Scenario Setup:
    // deploy -> owner reserve mint to self -> exclude ALICE from wallet limit
    // -> web2 pre-demand mints to BOB/CAROL -> finally saleEnabled ON
    // ------------------------------------------------------------
    function setUp() external {
        DeployArtSenseV2Optimized deployer = new DeployArtSenseV2Optimized();
        (nftContract, networkConfig) = deployer.run();

        OWNER = nftContract.owner();
        usdc = USDCMock(networkConfig.paymentToken);

        // USDC dağıtımı (owner minter gibi davranıyor; mock buna izin veriyor)
        vm.startPrank(OWNER);
        usdc.mint(ALICE, 1_000_000e6);
        usdc.mint(BOB, 1_000_000e6);
        usdc.mint(CAROL, 1_000_000e6);
        usdc.mint(DAVID, 1_000_000e6);
        usdc.mint(ERIC, 1_000_000e6);
        usdc.mint(OWNER, 1_000_000e6);
        vm.stopPrank();

        // Approve herkes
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

        // --- Admin: kendi rezervini mint eder (reserve supply'dan)
        vm.prank(OWNER);
        nftContract.ownerMint(OWNER, 5);

        // --- Admin: wallet limit konfigürasyonu
        // BOB/CAROL limitli olacak, ALICE muaf olacak
        vm.startPrank(OWNER);
        nftContract.setMaxPerWallet(2);
        nftContract.setWalletLimitExcludedWallet(ALICE, true);
        vm.stopPrank();

        // --- Admin: Web2 ile ön talep toplama (off-chain ödeme alındı varsayımı)
        // (saleEnabled kapalı bile olsa çalışıyor varsayıyoruz; setup bunu gerektiriyor)
        vm.prank(OWNER);
        nftContract.purchaseForWeb2User(BOB, 1);
        vm.prank(OWNER);
        nftContract.purchaseForWeb2User(CAROL, 2);

        // --- En son: public sale açılır
        vm.prank(OWNER);
        nftContract.setSaleEnabled(true);

        // dueDate deploy'da future olmalı (aksi halde purchase testleri anlamsızlaşır)
        assertTrue(nftContract.dueDate() > block.timestamp, "dueDate must be in the future");
    }

    // ============================================================
    // Helpers
    // ============================================================

    /// @dev mevcut publicMinted ve tier parametrelerine göre "mint edilerek" alınacak quantity için beklenen toplam fiyat.
    /// Envanterden (refundedTokens) satış varsa bu helper onu bilmez; sadece "new mint" tranche fiyatlamasını simüle eder.
    function _expectedCostFromPublicMint(uint256 quantity) internal view returns (uint256) {
        uint256 minted = nftContract.publicMinted();
        uint256 preQ = nftContract.preSaleQuantity();
        uint256 p1 = nftContract.preSalePrice();
        uint256 p2 = nftContract.openSalePrice();

        uint256 remainingPre = (minted >= preQ) ? 0 : (preQ - minted);

        uint256 prePart = quantity <= remainingPre ? quantity : remainingPre;
        uint256 openPart = quantity - prePart;

        return (prePart * p1) + (openPart * p2);
    }

    // ============================================================
    // purchase() - Revert koşulları
    // ============================================================

    function test_purchase_reverts_whenPaused() external {
        vm.prank(OWNER);
        nftContract.pause();

        vm.prank(ALICE);
        vm.expectRevert(); // Pausable revert (selector/mesaj OZ versiyonuna göre değişir)
        nftContract.purchase(1);
    }

    function test_purchase_reverts_whenSaleOff() external {
        vm.prank(OWNER);
        nftContract.setSaleEnabled(false);

        vm.prank(ALICE);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__SaleOff.selector);
        nftContract.purchase(1);
    }

    function test_purchase_reverts_whenDueDatePassed() external {
        // sale açık kalsın; sadece zamanı geçir
        uint256 due = nftContract.dueDate();
        vm.warp(due + 1);

        vm.prank(ALICE);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__SaleOff.selector);
        nftContract.purchase(1);
    }

    function test_purchase_reverts_zeroQuantity() external {
        vm.prank(ALICE);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__ZeroQuantity.selector);
        nftContract.purchase(0);
    }

    function test_purchase_reverts_walletLimitExceeded_forNonExcluded() external {
        // Setup'ta BOB web2 ile 1 token aldı, maxPerWallet=2.
        // BOB 2 daha almak isterse 3'e çıkar ve limit aşımı bekleriz.
        assertEq(nftContract.balanceOf(BOB), 1);

        vm.prank(BOB);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__WalletLimitExceeded.selector);
        nftContract.purchase(2);
    }

    function test_purchase_allows_excludedWallet_toExceedMaxPerWallet() external {
        // ALICE excluded => maxPerWallet sınırı uygulanmamalı
        vm.startPrank(OWNER);
        nftContract.purchaseForWeb2User(ALICE, 2); // ALICE balance=2
        vm.stopPrank();

        assertEq(nftContract.balanceOf(ALICE), 2);

        // maxPerWallet=2 olmasına rağmen 1 daha purchase yapabilsin
        vm.prank(ALICE);
        nftContract.purchase(1);

        assertEq(nftContract.balanceOf(ALICE), 3);
    }

    // ============================================================
    // purchase() - ERC20 transfer + state artışları
    // ============================================================

    function test_purchase_transfersUSDC_andIncrementsPublicMinted() external {
        // Envanterden satış olmadığı varsayımıyla (refundedTokens yokken),
        // purchase -> mint eder -> publicMinted artar + USDC transfer olur.

        uint256 q = 2;
        uint256 cost = _expectedCostFromPublicMint(q);

        uint256 buyerBalBefore = usdc.balanceOf(ALICE);
        uint256 contractBalBefore = usdc.balanceOf(address(nftContract));
        uint256 mintedBefore = nftContract.publicMinted();
        uint256 supplyBefore = nftContract.totalSupply();

        vm.prank(ALICE);
        // Event isimleri/parametreleri farklıysa expectEmit bloklarını kapatabilirsin.
        // vm.expectEmit(true, false, false, true);
        // emit Purchased(ALICE, q, cost, /*ONCHAIN*/ 0);
        nftContract.purchase(q);

        assertEq(usdc.balanceOf(ALICE), buyerBalBefore - cost, "buyer USDC should decrease by cost");
        assertEq(usdc.balanceOf(address(nftContract)), contractBalBefore + cost, "contract USDC should increase");

        assertEq(nftContract.publicMinted(), mintedBefore + q, "publicMinted should increase by minted qty");
        assertEq(nftContract.totalSupply(), supplyBefore + q, "totalSupply should increase by q");
        assertEq(nftContract.balanceOf(ALICE), q, "buyer should receive q tokens");
    }

    function test_purchase_reverts_ifAllowanceOrBalanceInsufficient() external {
        // ERIC'in approve'unu sıfırla ve purchase dene -> ERC20 transferFrom revert
        vm.prank(ERIC);
        usdc.approve(address(nftContract), 0);

        vm.prank(ERIC);
        vm.expectRevert(); // USDCMock implementasyonuna göre revert tipi değişir
        nftContract.purchase(1);
    }

    function test_purchase_reverts_whenPublicSoldOut_forMintPortion() external {
        // refunded envanter yokken, satın alma doğrudan mint'e gider ve PUBLIC_SUPPLY sınırı test edilebilir.
        // Wallet limit engel olmasın diye OWNER'ı limitten muaf yapalım (ya da maxPerWallet'i büyütelim).
        vm.prank(OWNER);
        nftContract.setWalletLimitExcludedWallet(OWNER, true);

        uint256 pub = nftContract.PUBLIC_SUPPLY();
        uint256 minted = nftContract.publicMinted();

        if (minted >= pub) {
            // Zaten sold out ise, 1 token bile alamamalı
            vm.prank(OWNER);
            vm.expectRevert(ArtSenseV2.ArtSenseV2__PublicSoldOut.selector);
            nftContract.purchase(1);
            return;
        }

        uint256 remaining = pub - minted;

        // remaining + 1 => sold out revert
        vm.prank(OWNER);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__PublicSoldOut.selector);
        nftContract.purchase(remaining + 1);
    }

    // ============================================================
    // purchaseForWeb2User() - OnlyOwner + input/limit + "no ERC20 transfer"
    // ============================================================

    function test_purchaseForWeb2User_onlyOwner() external {
        vm.prank(ALICE);
        vm.expectRevert();
        nftContract.purchaseForWeb2User(DAVID, 1);
    }

    function test_purchaseForWeb2User_reverts_zeroAddress() external {
        vm.prank(OWNER);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__ZeroAddress.selector);
        nftContract.purchaseForWeb2User(address(0), 1);
    }

    function test_purchaseForWeb2User_reverts_zeroQuantity() external {
        vm.prank(OWNER);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__ZeroQuantity.selector);
        nftContract.purchaseForWeb2User(DAVID, 0);
    }

    function test_purchaseForWeb2User_appliesDueDateRule_likePurchase() external {
        uint256 due = nftContract.dueDate();
        vm.warp(due + 1);

        vm.prank(OWNER);
        // Eğer senin tasarımında Web2 dueDate sonrası da yapılabiliyorsa, bu testi kaldır/uyarla.
        vm.expectRevert(ArtSenseV2.ArtSenseV2__SaleOff.selector);
        nftContract.purchaseForWeb2User(DAVID, 1);
    }

    function test_purchaseForWeb2User_appliesWalletLimit_likePurchase() external {
        // DAVID excluded değil; maxPerWallet=2
        vm.prank(OWNER);
        nftContract.purchaseForWeb2User(DAVID, 2);
        assertEq(nftContract.balanceOf(DAVID), 2);

        vm.prank(OWNER);
        vm.expectRevert(ArtSenseV2.ArtSenseV2__WalletLimitExceeded.selector);
        nftContract.purchaseForWeb2User(DAVID, 1);
    }

    function test_purchaseForWeb2User_doesNotTransferERC20_butUpdatesSupply() external {
        uint256 contractBalBefore = usdc.balanceOf(address(nftContract));
        uint256 davidBalBefore = usdc.balanceOf(DAVID);

        uint256 supplyBefore = nftContract.totalSupply();
        uint256 mintedBefore = nftContract.publicMinted();

        vm.prank(OWNER);
        nftContract.purchaseForWeb2User(DAVID, 1);

        // ERC20 transfer YOK
        assertEq(usdc.balanceOf(address(nftContract)), contractBalBefore, "contract USDC should not change");
        assertEq(usdc.balanceOf(DAVID), davidBalBefore, "DAVID USDC should not change");

        // Token state değişir
        assertEq(nftContract.balanceOf(DAVID), 1, "DAVID should receive token");
        assertEq(nftContract.totalSupply(), supplyBefore + 1, "totalSupply should increase");
        assertEq(nftContract.publicMinted(), mintedBefore + 1, "publicMinted should increase for minted portion");
    }

    // ============================================================
    // (Opsiyonel) Envanter (refund) üzerinden satış path'i
    // ============================================================
    // Aşağıdaki test, kontratta refund fonksiyonu varsa LIFO inventory path'ini test etmek için.
    // Refund fonksiyonunun ismi/signature'ı farklıysa uyarlaman gerekir.
    //
    // function test_purchase_usesRefundedInventory_first_andDoesNotIncreasePublicMinted() external {
    //     // 1) ALICE purchase ile 2 mint etsin
    //     vm.prank(ALICE);
    //     nftContract.purchase(2);
    //
    //     // 2) dueDate gelmeden tokenlardan 1'ini refund etsin (refund token kontrata geri döner ve refundedTokens push)
    //     // tokenId bulmak için: ERC721A startTokenId'a göre ownerOf ile keşfedebilirsin
    //     uint256 tokenId = 0; // startTokenId=0 varsayımı; gerekirse 1 yap
    //     vm.prank(ALICE);
    //     nftContract.refund(tokenId);
    //
    //     uint256 mintedBefore = nftContract.publicMinted();
    //     uint256 supplyBefore = nftContract.totalSupply();
    //
    //     // 3) BOB purchase(1) yapsın; envanterde 1 token olduğundan mint etmeden satılmalı
    //     // publicMinted artmamalı, totalSupply artmamalı, ama BOB balance artmalı
    //     vm.prank(OWNER);
    //     nftContract.setMaxPerWallet(10);
    //
    //     vm.prank(BOB);
    //     nftContract.purchase(1);
    //
    //     assertEq(nftContract.publicMinted(), mintedBefore, "publicMinted must not change if inventory sufficient");
    //     assertEq(nftContract.totalSupply(), supplyBefore, "totalSupply must not change if inventory sufficient");
    // }
}
