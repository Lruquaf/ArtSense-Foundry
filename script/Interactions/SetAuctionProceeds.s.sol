// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {DevOpsTools} from "lib/foundry-devops/src/DevOpsTools.sol";

import {ArtSenseV2} from "../../src/ArtSenseV2Optimized.sol";
import {HelperConfig} from "../HelperConfig.s.sol";

contract PayProceeds is Script {
    function run() external {
        HelperConfig helperConfig = new HelperConfig();
        address account = helperConfig.getConfig().account;

        address mostRecent = DevOpsTools.get_most_recent_deployment("ArtSenseV2Optimized", block.chainid);

        // ENV inputs
        uint256 tokenId = vm.envUint("TOKEN_ID");
        bool onchain = vm.envBool("ONCHAIN");

        console.log("ChainId:", block.chainid);
        console.log("Using account:", account);
        console.log("ArtSenseV2Optimized:", mostRecent);
        console.log("Pay proceeds for tokenId:", tokenId);
        console.log("ONCHAIN:", onchain);

        // (opsiyonel) çağrı öncesi durum logları
        try ArtSenseV2(mostRecent).tokenInfo(tokenId) returns (uint256 salePrice, bool proceedsPaid) {
            console.log("tokenInfo.salePrice:", salePrice);
            console.log("tokenInfo.proceedsPaid:", proceedsPaid);
        } catch {
            console.log("tokenInfo() revert (token may not exist)");
        }

        vm.startBroadcast(account);
        ArtSenseV2(mostRecent).payProceeds(tokenId, onchain);
        vm.stopBroadcast();

        // (opsiyonel) çağrı sonrası
        (, bool proceedsPaidAfter) = ArtSenseV2(mostRecent).tokenInfo(tokenId);
        console.log("proceedsPaid now:", proceedsPaidAfter);
    }
}
