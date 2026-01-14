// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {DevOpsTools} from "lib/foundry-devops/src/DevOpsTools.sol";

import {ArtSenseV2} from "../../src/ArtSenseV2Optimized.sol";
import {HelperConfig} from "../HelperConfig.s.sol";

contract SetExcludedAddress is Script {
    function run() external {
        HelperConfig helperConfig = new HelperConfig();
        address account = helperConfig.getConfig().account;

        address mostRecent = DevOpsTools.get_most_recent_deployment("ArtSenseV2Optimized", block.chainid);

        // ENV: WHO (address), EXCLUDED (bool)
        address who = vm.envAddress("WHO");
        bool excluded = vm.envBool("EXCLUDED");

        console.log("ChainId:", block.chainid);
        console.log("Using account:", account);
        console.log("ArtSenseV2Optimized:", mostRecent);
        console.log("Setting excluded wallet:", who);
        console.log("Excluded =", excluded);

        vm.startBroadcast(account);
        ArtSenseV2(mostRecent).setWalletLimitExcludedWallet(who, excluded);
        vm.stopBroadcast();

        // doğrulama
        bool status = ArtSenseV2(mostRecent).walletLimitExcludedAddresses(who);
        console.log("walletLimitExcludedAddresses(who) now:", status);
    }
}
