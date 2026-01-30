// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";

import {ArtSense} from "../../src/ArtSense.sol";
import {DeployArtSenseV1} from "../../script/DeployArtSenseV1.s.sol";
import {HelperConfig} from "../../script/HelperConfig.s.sol";

// OZ Ownable2Step -> OwnableUnauthorizedAccount selector'ı için

contract ArtSenseWeb2FlowTest is Test {
    // -------------------------
    // Events (kontrat ile aynı imzalar)
    // -------------------------
    event BatchMetadataUpdate(uint256 _fromTokenId, uint256 _toTokenId);

    event OwnerMinted(address indexed to, uint256 quantity, uint256 totalReservedMinted);
    event Web2UserMinted(address indexed to, uint256 quantity, uint256 fromRefunded, uint256 fromMint);

    event Web2UserRefunded(address indexed user, uint256 indexed tokenId);

    event AuctionPaymentStatusUpdated(address indexed tokenOwner, uint256 balance);

    event MaxPerWalletUpdated(uint256 oldLimit, uint256 newLimit);
    event ContractURIUpdated(string oldContractURI, string newContractURI);

    // -------------------------
    // Actors
    // -------------------------
    address OWNER; // deploy sonrası kontrat owner'ı
    address ALICE = makeAddr("alice");
    address BOB = makeAddr("bob");
    address CAROL = makeAddr("carol");

    ArtSense nft;

    function setUp() external {
        DeployArtSenseV1 deployer = new DeployArtSenseV1();

        // En yaygın pattern: (contract, config) döner.
        // Eğer sende farklıysa burayı DeployArtSenseV1.s.sol'a göre uyarlayabilirsin.
        nft = deployer.run();

        OWNER = nft.owner();
    }

    // =========================================================
    // Helpers
    // =========================================================
    function _ownerMint(address to, uint256 qty) internal {
        vm.prank(OWNER);
        nft.ownerMint(to, qty);
    }

    function _mintForWeb2(address to, uint256 qty) internal {
        vm.prank(OWNER);
        nft.mintForWeb2User(to, qty);
    }

    function _refundForWeb2(address user, uint256 tokenId) internal {
        vm.prank(OWNER);
        nft.refundForWeb2User(user, tokenId);
    }

    // =========================================================
    // DEPLOY / CONFIG
    // =========================================================

    function test_deploy_sets_supply_numbers_consistently() public view {
        assertGt(nft.MAX_SUPPLY(), 0);
        assertEq(nft.RESERVE_SUPPLY() + nft.PUBLIC_SUPPLY(), nft.MAX_SUPPLY());
    }

    function test_deploy_sets_initial_uris() public view {
        // baseTokenURI tokenURI() ile dönüyor
        // baseContractURI contractURI() ile dönüyor
        // (deploy script'te boş bırakılmış olabilir; burada sadece getter'lar revert etmiyor mu diye bakıyoruz)
        nft.contractURI();
    }

    // =========================================================
    // SETTERS / EVENTS
    // =========================================================

    function test_setMaxPerWallet_emits_and_updates() public {
        uint256 oldLimit = nft.maxPerWallet();
        uint256 newLimit = oldLimit + 5;

        vm.prank(OWNER);
        vm.expectEmit(false, false, false, true, address(nft));
        emit MaxPerWalletUpdated(oldLimit, newLimit);
        nft.setMaxPerWallet(newLimit);

        assertEq(nft.maxPerWallet(), newLimit);
    }

    function test_setTokenURI_updates_and_emits_batch_metadata_update() public {
        vm.prank(OWNER);
        vm.expectEmit(false, false, false, true, address(nft));
        emit BatchMetadataUpdate(0, type(uint256).max);
        nft.setTokenURIs("ipfs://newBaseUnsettled", "ipfs://newBaseSettled");

        // Mint sonrası tokenURI sabit baseTokenURI döndürüyor
        _mintForWeb2(ALICE, 1);
        assertEq(nft.tokenURI(0), "ipfs://newBaseUnsettled");
    }

    function test_setContractURI_updates_and_emits() public {
        string memory oldC = nft.contractURI();

        vm.prank(OWNER);
        vm.expectEmit(false, false, false, true, address(nft));
        emit ContractURIUpdated(oldC, "ipfs://contractNew");
        nft.setContractURI("ipfs://contractNew");

        assertEq(nft.contractURI(), "ipfs://contractNew");
    }

    // =========================================================
    // TOKEN URI / EXISTENCE
    // =========================================================

    function test_tokenURI_reverts_for_nonexistent_token() public {
        vm.expectRevert(bytes("token not exist"));
        nft.tokenURI(0);
    }

    // =========================================================
    // OWNER MINT (reserve)
    // =========================================================

    function test_ownerMint_reverts_on_zero_qty() public {
        vm.prank(OWNER);
        vm.expectRevert(bytes("qty=0"));
        nft.ownerMint(ALICE, 0);
    }

    function test_ownerMint_respects_reserve_supply_and_emits() public {
        uint256 reserve = nft.RESERVE_SUPPLY();
        if (reserve == 0) return; // bazı configlerde reserve=0 olabilir

        vm.prank(OWNER);
        vm.expectEmit(true, false, false, true, address(nft));
        emit OwnerMinted(OWNER, 1, 1);
        nft.ownerMint(OWNER, 1);

        assertEq(nft.balanceOf(OWNER), 1);
        assertEq(nft.reservedMinted(), 1);

        vm.prank(OWNER);
        vm.expectRevert(bytes("reserve exceeded"));
        nft.ownerMint(OWNER, reserve);
    }

    // =========================================================
    // WEB2 MINT (public + refunded reuse)
    // =========================================================

    function test_mintForWeb2User_reverts_on_zero_addr() public {
        vm.prank(OWNER);
        vm.expectRevert(bytes("zero addr"));
        nft.mintForWeb2User(address(0), 1);
    }

    function test_mintForWeb2User_reverts_on_zero_qty() public {
        vm.prank(OWNER);
        vm.expectRevert(bytes("qty=0"));
        nft.mintForWeb2User(ALICE, 0);
    }

    function test_mintForWeb2User_respects_wallet_limit() public {
        // maxPerWallet 0 set edilmiş olabilir; bu durumda zaten 1 bile mint edemez.
        uint256 limit = nft.maxPerWallet();
        if (limit == 0) return;

        _mintForWeb2(ALICE, limit);

        vm.prank(OWNER);
        vm.expectRevert(bytes("wallet limit"));
        nft.mintForWeb2User(ALICE, 1);
    }

    function test_mintForWeb2User_reverts_when_public_sold_out() public {
        uint256 limit = nft.maxPerWallet();
        uint256 publicSupply = nft.PUBLIC_SUPPLY();
        if (publicSupply == 0) return;

        _mintForWeb2(ALICE, limit);
        _mintForWeb2(BOB, limit);

        assertEq(nft.publicMinted(), publicSupply);

        vm.prank(OWNER);
        vm.expectRevert(bytes("public sold out"));
        nft.mintForWeb2User(CAROL, 1);
    }

    function test_refunded_tokens_are_reused_first_lifo_and_publicMinted_counts_only_new_mints() public {
        uint256 publicSupply = nft.PUBLIC_SUPPLY();
        if (publicSupply == 0) return;

        // 1) ALICE'e 3 mint (tokenId: 0,1,2) => publicMinted=3
        _mintForWeb2(ALICE, 3);
        assertEq(nft.publicMinted(), 3);
        assertEq(nft.balanceOf(ALICE), 3);

        // 2) refund: token 1 ve token 2 kontrata dönsün (refundedTokens: [1,2]) LIFO pop => önce 2 gider
        _refundForWeb2(ALICE, 1);
        _refundForWeb2(ALICE, 2);

        uint256[] memory refundedBefore = nft.getRefundedTokens();
        assertEq(refundedBefore.length, 2);
        assertEq(refundedBefore[0], 1);
        assertEq(refundedBefore[1], 2);

        assertEq(nft.ownerOf(1), address(nft));
        assertEq(nft.ownerOf(2), address(nft));

        // 3) BOB 2 adet web2 mint ister: refunded’dan 2 adet transfer edilmeli, yeni mint olmamalı
        uint256 publicMintedBefore = nft.publicMinted();

        vm.prank(OWNER);
        vm.expectEmit(true, false, false, true, address(nft));
        emit Web2UserMinted(BOB, 2, 2, 0);
        nft.mintForWeb2User(BOB, 2);

        assertEq(nft.balanceOf(BOB), 2);
        // publicMinted artmamalı (yeni mint yok)
        assertEq(nft.publicMinted(), publicMintedBefore);

        // LIFO: önce tokenId 2 sonra tokenId 1 BOB'a geçer.
        assertEq(nft.ownerOf(2), BOB);
        assertEq(nft.ownerOf(1), BOB);

        uint256[] memory refundedAfter = nft.getRefundedTokens();
        assertEq(refundedAfter.length, 0);
    }

    function test_mintForWeb2User_mix_refunded_and_new_mints_emits_correct_counts() public {
        // 1) ALICE 1 mint => tokenId 0
        _mintForWeb2(ALICE, 4);

        // 2) refund token 0 => refundedTokens [0]
        _refundForWeb2(ALICE, 0);

        // 3) CAROL 3 ister => 1 refunded + 2 new mint
        uint256 publicMintedBefore = nft.publicMinted();

        vm.prank(OWNER);
        vm.expectEmit(true, false, false, true, address(nft));
        emit Web2UserMinted(CAROL, 3, 1, 2);
        nft.mintForWeb2User(CAROL, 3);

        assertEq(nft.balanceOf(CAROL), 3);
        // 2 yeni mint olduğu için publicMinted +2
        assertEq(nft.publicMinted(), publicMintedBefore + 2);

        // refunded token 0 CAROL'da olmalı
        assertEq(nft.ownerOf(0), CAROL);
    }

    // =========================================================
    // REFUND (web2)
    // =========================================================

    function test_refundForWeb2User_reverts_on_zero_addr() public {
        vm.prank(OWNER);
        vm.expectRevert(bytes("zero addr"));
        nft.refundForWeb2User(address(0), 0);
    }

    function test_refundForWeb2User_reverts_when_user_not_owner() public {
        vm.prank(OWNER);
        nft.setMaxPerWallet(type(uint256).max);
        _mintForWeb2(ALICE, 1);

        vm.prank(OWNER);
        vm.expectRevert(bytes("not owner"));
        nft.refundForWeb2User(BOB, 0);
    }

    function test_refundForWeb2User_moves_token_to_contract_and_tracks_refundedTokens() public {
        _mintForWeb2(ALICE, 2);

        vm.prank(OWNER);
        vm.expectEmit(true, true, false, true, address(nft));
        emit Web2UserRefunded(ALICE, 1);
        nft.refundForWeb2User(ALICE, 1);

        assertEq(nft.ownerOf(1), address(nft));

        uint256[] memory refunded = nft.getRefundedTokens();
        assertEq(refunded.length, 1);
        assertEq(refunded[0], 1);
    }

    // =========================================================
    // TOKENS OF OWNER / GET ALL OWNERS
    // =========================================================

    function test_tokensOfOwner_returns_only_existing_tokens() public {
        _mintForWeb2(ALICE, 3); // 0,1,2
        _refundForWeb2(ALICE, 1); // token 1 kontrata

        uint256[] memory aliceTokens = nft.tokensOfOwner(ALICE);
        assertEq(aliceTokens.length, 2);
        assertEq(aliceTokens[0], 0);
        assertEq(aliceTokens[1], 2);

        uint256[] memory contractTokens = nft.tokensOfOwner(address(nft));
        assertEq(contractTokens.length, 1);
        assertEq(contractTokens[0], 1);
    }

    // =========================================================
    // AUCTION PAYMENT STATUS + BURN
    // =========================================================

    function test_setAuctionPaymentStatus_reverts_when_no_tokens_owned() public {
        vm.prank(OWNER);
        vm.expectRevert(bytes("no tokens owned"));
        nft.setAuctionPaymentStatus(ALICE);
    }

    function test_setAuctionFullySettledAndReturnNewURI() public {
        _mintForWeb2(ALICE, 3);
        assertEq(nft.balanceOf(ALICE), 3);
        assertEq(nft.getAuctionPaymentStatus(ALICE), 0);

        vm.startPrank(OWNER);
        vm.expectEmit(true, false, false, true, address(nft));
        emit AuctionPaymentStatusUpdated(ALICE, 3);
        nft.setAuctionPaymentStatus(ALICE);
        nft.setAuctionFullySettled(true);
        vm.stopPrank();

        assertEq(nft.tokenURI(0), "https://example.com/tokenSettled/");
        assertEq(nft.ownerOf(0), ALICE);
    }

    // =========================================================
    // FUZZ (basic safety)
    // =========================================================
}
