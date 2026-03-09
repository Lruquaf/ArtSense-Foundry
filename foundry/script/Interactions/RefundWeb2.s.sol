// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {DevOpsTools} from "lib/foundry-devops/src/DevOpsTools.sol";
import {HelperConfig} from "../HelperConfig.s.sol";
import {ArtSenseV3} from "../../src/ArtSenseV3.sol";

contract RefundWeb2 is Script {
    function run() external {
        HelperConfig helperConfig = new HelperConfig();
        HelperConfig.NetworkConfig memory cfg = helperConfig.getConfig();

        // ROLE=admin => cfg.multisigAdmin
        // ROLE=op    => cfg.operators[1] (default)
        string memory role = vm.envOr("ROLE", string("op"));
        address account = (keccak256(bytes(role)) == keccak256("admin")) ? cfg.multisigAdmin : cfg.operators[1];

        address nft = DevOpsTools.get_most_recent_deployment("ArtSenseV3", block.chainid);

        uint256 tokenId = vm.envUint("TOKEN_ID");

        console.log("REFUND WEB2");
        console.log("ChainId:", block.chainid);
        console.log("ROLE:", role);
        console.log("Account:", account);
        console.log("NFT:", nft);
        console.log("TokenId:", tokenId);

        // pre-state
        try ArtSenseV3(nft).getTokenDetails(tokenId) returns (uint256 salePrice, bool proceedStatus, string memory, address) {
            console.log("salePrice:", salePrice);
            console.log("proceedStatus:", proceedStatus);
        } catch {
            console.log("getTokenDetails() revert (token may not exist?)");
        }

        vm.startBroadcast(account);
        ArtSenseV3(nft).refundForWeb2User(tokenId);
        vm.stopBroadcast();

        // post-state
        (uint256 salePriceAfter,,,) = ArtSenseV3(nft).getTokenDetails(tokenId);
        console.log("salePrice after:", salePriceAfter);
        console.log("ownerOf after:", ArtSenseV3(nft).ownerOf(tokenId));
    }
}
