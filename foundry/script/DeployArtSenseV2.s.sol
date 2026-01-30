// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/Test.sol";

import {ArtSenseV2} from "../src/ArtSenseV2.sol";
import {HelperConfig} from "./HelperConfig.s.sol";

contract DeployArtSenseV2 is Script {
    function run() external returns (ArtSenseV2 nft) {
        HelperConfig helper = new HelperConfig();
        HelperConfig.NetworkConfig memory config = helper.getConfig();

        vm.startBroadcast();

        // dueDate'i config'ten gelen refundDuration ile dinamik hesaplıyoruz
        uint256 dueDate = block.timestamp + config.refundDuration;

        nft = new ArtSenseV2(
            "ArtSense", // name
            "ARTS", // symbol
            config.paymentToken, // paymentToken (mock ya da gerçek; config karar veriyor)
            config.maxSupply,
            config.reserveSupply,
            config.publicSupply,
            dueDate,
            config.refundFeeBps,
            config.maxPerWallet,
            config.tier1quantity,
            config.tier2quantity,
            config.priceTier1,
            config.priceTier2
        );

        console2.log("Running on the chain:", block.chainid);
        console2.log("ArtSenseV2 deployed at:", address(nft));
        console2.log("Payment token:", config.paymentToken);
        console2.log("Refund dueDate:", dueDate);
        console2.log("Max supply:", config.maxSupply);

        vm.stopBroadcast();
    }
}
