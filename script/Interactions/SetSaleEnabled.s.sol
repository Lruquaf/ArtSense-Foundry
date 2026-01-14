// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {DevOpsTools} from "lib/foundry-devops/src/DevOpsTools.sol";

import {ArtSenseV2} from "../../src/ArtSenseV2Optimized.sol";
import {HelperConfig} from "../HelperConfig.s.sol";

contract SetSaleEnabled is Script {
    function run() external {
        // 1) config’ten broadcast account (owner) al
        HelperConfig helperConfig = new HelperConfig();
        address account = helperConfig.getConfig().account;

        // 2) en son deploy edilen kontratı bul
        // Deploy kaydında hangi isimle geçtiyse onu yaz:
        address mostRecent = DevOpsTools.get_most_recent_deployment("ArtSenseV2Optimized", block.chainid);

        console.log("ChainId:", block.chainid);
        console.log("Using account:", account);
        console.log("Most recent ArtSenseV2Optimized:", mostRecent);

        // 3) interaksiyon
        // İstersen ENV ile kontrol edelim: SALE_ENABLED=true/false
        bool enabled = vm.envBool("SALE_ENABLED");

        vm.startBroadcast(account);
        ArtSenseV2(mostRecent).setSaleEnabled(enabled);
        vm.stopBroadcast();

        console.log("setSaleEnabled called with:", enabled);
        console.log("saleEnabled() now:", ArtSenseV2(mostRecent).saleEnabled());
    }
}
