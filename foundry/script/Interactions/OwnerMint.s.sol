// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {DevOpsTools} from "lib/foundry-devops/src/DevOpsTools.sol";

import {ArtSenseV2} from "../../src/ArtSenseV2Optimized.sol";
import {HelperConfig} from "../HelperConfig.s.sol";

contract OwnerMint is Script {
    function run() external {
        HelperConfig helperConfig = new HelperConfig();
        address account = helperConfig.getConfig().account;

        address mostRecent = DevOpsTools.get_most_recent_deployment("ArtSenseV2", block.chainid);

        // ENV: TO (address), QTY (uint)
        address to = vm.envAddress("TO");
        uint256 qty = vm.envUint("QTY");

        console.log("ChainId:", block.chainid);
        console.log("Using account:", account);
        console.log("ArtSenseV2Optimized:", mostRecent);
        console.log("ownerMint to:", to);
        console.log("qty:", qty);

        vm.startBroadcast(account);
        ArtSenseV2(mostRecent).ownerMint(to, qty);
        vm.stopBroadcast();

        console.log("Done. balanceOf(to):", ArtSenseV2(mostRecent).balanceOf(to));
        console.log("reservedMinted now:", ArtSenseV2(mostRecent).reservedMinted());
        console.log("totalSupply now:", ArtSenseV2(mostRecent).totalSupply());
    }
}
