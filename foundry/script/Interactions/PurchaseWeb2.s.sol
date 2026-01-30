// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {DevOpsTools} from "lib/foundry-devops/src/DevOpsTools.sol";

import {ArtSenseV2} from "../../src/ArtSenseV2Optimized.sol";
import {HelperConfig} from "../HelperConfig.s.sol";

contract PurchaseWeb2 is Script {
    function run() external {
        HelperConfig helperConfig = new HelperConfig();
        address account = helperConfig.getConfig().account;

        address mostRecent = DevOpsTools.get_most_recent_deployment("ArtSenseV2", block.chainid);

        // ENV inputs
        address to = vm.envAddress("TO");
        uint256 qty = vm.envUint("QTY");

        console.log("ChainId:", block.chainid);
        console.log("Using account:", account);
        console.log("ArtSenseV2Optimized:", mostRecent);
        console.log("purchaseForWeb2User to:", to);
        console.log("qty:", qty);

        // (opsiyonel) hızlı pre-check log
        console.log("saleEnabled:", ArtSenseV2(mostRecent).saleEnabled());
        console.log("dueDate:", ArtSenseV2(mostRecent).dueDate());
        console.log("block.timestamp:", block.timestamp);

        vm.startBroadcast(account);
        ArtSenseV2(mostRecent).purchaseForWeb2User(to, qty);
        vm.stopBroadcast();

        console.log("Done. balanceOf(to):", ArtSenseV2(mostRecent).balanceOf(to));
        console.log("publicMinted now:", ArtSenseV2(mostRecent).publicMinted());
        console.log("totalSupply now:", ArtSenseV2(mostRecent).totalSupply());
    }
}
