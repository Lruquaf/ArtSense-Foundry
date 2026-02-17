// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/Test.sol";

import {HelperConfig} from "./HelperConfig.s.sol";
import {ArtSenseFactory} from "../src/ArtSenseFactory.sol";

contract DeployArtSenseFactory is Script {
    function run() external returns (ArtSenseFactory factory, HelperConfig.NetworkConfig memory config) {
        HelperConfig helper = new HelperConfig();
        config = helper.getConfig();

        vm.startBroadcast(config.account);

        factory = new ArtSenseFactory(config.account);

        vm.stopBroadcast();

        console2.log("Running on chain:", block.chainid);
        console2.log("Factory deployed at:", address(factory));
        console2.log("Factory owner:", factory.owner());

        config.factoryAddress = address(factory);
    }
}
