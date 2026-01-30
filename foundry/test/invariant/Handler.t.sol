// SPDX-License-Identifier: MIT

pragma solidity 0.8.30;

import {Test, console} from "forge-std/Test.sol";
import {ArtSense} from "../../src/ArtSense.sol";

contract Handler is Test {
    ArtSense artSense;

    address owner;
    address[] public userAddresses;

    // Ghost Variables - variables that only exist in our Handler
    uint256 public actualTotalSupply;
    uint256 public expectedTotalSupply;

    uint256 public actualPublicMinted;
    uint256 public expectedPublicMinted;

    uint256 public actualRefundedTokens;
    uint256 public expectedRefundedTokens;

    constructor(ArtSense _artSense, address[] memory _userAdresses) {
        artSense = _artSense;
        userAddresses = _userAdresses;
        owner = artSense.owner();
        console.log("WHO IS OWNER: ", owner);
    }

    function mintForWeb2(uint256 nftAmount, uint256 userIndex) public {
        userIndex = bound(userIndex, 0, userAddresses.length - 1);
        address user = userAddresses[userIndex];

        uint256 userLimit = artSense.maxPerWallet() - artSense.balanceOf(user);
        if (userLimit == 0) return;

        nftAmount = bound(nftAmount, 1, userLimit);
        if (artSense.publicMinted() + nftAmount > artSense.PUBLIC_SUPPLY()) return;

        uint256[] memory refundedTokens = artSense.getRefundedTokens();

        uint256 startingTotalSupply = artSense.totalSupply();
        uint256 startingPublicMinted = artSense.publicMinted();

        if (refundedTokens.length < nftAmount) {
            expectedTotalSupply = startingTotalSupply + nftAmount - refundedTokens.length;
            expectedPublicMinted = startingPublicMinted + nftAmount - refundedTokens.length;
        }

        vm.prank(owner);
        artSense.mintForWeb2User(user, nftAmount);

        actualTotalSupply = artSense.totalSupply();
        console.log("Actual Total Supply: ", actualTotalSupply);
        console.log("Expected Total Supply: ", expectedTotalSupply);
        assertEq(actualTotalSupply, expectedTotalSupply);

        actualPublicMinted = artSense.publicMinted();
        console.log("Actual Public Minted: ", actualPublicMinted);
        console.log("Expected Public Minted: ", expectedPublicMinted);
        assertEq(actualPublicMinted, expectedPublicMinted);
    }

    function refundForWeb2(uint256 tokenIdIndex, uint256 userIndex) public {
        userIndex = bound(userIndex, 0, userAddresses.length - 1);
        address user = userAddresses[userIndex];
        if (artSense.balanceOf(user) <= 0) return;
        uint256[] memory tokensOfOwner = artSense.tokensOfOwner(user);
        tokenIdIndex = bound(tokenIdIndex, 0, tokensOfOwner.length - 1);
        uint256 tokenId = tokensOfOwner[tokenIdIndex];

        uint256 startingTotalSupply = artSense.totalSupply();
        expectedTotalSupply = startingTotalSupply;

        uint256 startingRefundedTokens = artSense.getRefundedTokens().length;
        expectedRefundedTokens = startingRefundedTokens + 1;

        vm.prank(owner);
        artSense.refundForWeb2User(user, tokenId);

        actualTotalSupply = artSense.totalSupply();
        console.log("Actual Total Supply: ", actualTotalSupply);
        console.log("Expected Total Supply: ", expectedTotalSupply);
        assertEq(actualTotalSupply, expectedTotalSupply);

        actualRefundedTokens = artSense.getRefundedTokens().length;
        console.log("Actual Refunded Tokens: ", actualRefundedTokens);
        console.log("Expected Refunded Tokens: ", expectedRefundedTokens);
        assertEq(actualRefundedTokens, expectedRefundedTokens);
    }
}
