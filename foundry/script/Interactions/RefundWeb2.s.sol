// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {DevOpsTools} from "lib/foundry-devops/src/DevOpsTools.sol";
import {ArtSenseV2} from "../../src/ArtSenseV2Optimized.sol";
import {HelperConfig} from "../HelperConfig.s.sol";

contract RefundWeb2 is Script {
    function run() external {
        HelperConfig helperConfig = new HelperConfig();
        address account = helperConfig.getConfig().account;

        address nft = DevOpsTools.get_most_recent_deployment("ArtSenseV2", block.chainid);

        uint256 tokenId = vm.envUint("TOKEN_ID");

        console.log("REFUND WEB2");
        console.log("ChainId:", block.chainid);
        console.log("Account:", account);
        console.log("NFT:", nft);
        console.log("TokenId:", tokenId);

        // pre-state
        try ArtSenseV2(nft).tokenInfo(tokenId) returns (uint256 salePrice, bool proceedsPaid) {
            console.log("salePrice:", salePrice);
            console.log("proceedsPaid:", proceedsPaid);
        } catch {
            console.log("tokenInfo() revert (token may not exist?)");
        }

        vm.startBroadcast(account);
        ArtSenseV2(nft).refundForWeb2User(tokenId);
        vm.stopBroadcast();

        // post-state
        (uint256 salePriceAfter,) = ArtSenseV2(nft).tokenInfo(tokenId);
        console.log("salePrice after:", salePriceAfter);
        console.log("ownerOf after:", ArtSenseV2(nft).ownerOf(tokenId));
    }
}
