// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/Test.sol";

import {HelperConfig} from "./HelperConfig.s.sol";
import {ArtSenseV3} from "../src/ArtSenseV3.sol";

contract DeployArtSenseV3Direct is Script {
    function run() external returns (ArtSenseV3 nft, HelperConfig.NetworkConfig memory config) {
        HelperConfig helper = new HelperConfig();
        config = helper.getConfig();

        // dueDate’i config’ten gelen refundDuration ile dinamik hesaplıyoruz
        uint256 dueDate = block.timestamp + config.refundDuration;

        // operators fixed-array -> dynamic memory array (constructor address[] istiyor)
        address[] memory operators = new address[](4);
        operators[0] = config.operators[0];
        operators[1] = config.operators[1];
        operators[2] = config.operators[2];
        operators[3] = config.operators[3];

        vm.startBroadcast(config.account);

        nft = new ArtSenseV3(
            "ArtSense", // name
            "ARTS", // symbol
            config.multisigAdmin, // multisig admin (DEFAULT_ADMIN_ROLE)
            operators, // operators (OPERATOR_ROLE)
            config.paymentToken, // payment token (USDC mock/real)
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

        vm.stopBroadcast();

        console2.log("Running on chain:", block.chainid);
        console2.log("ArtSenseV3 deployed at:", address(nft));
        console2.log("Payment token:", config.paymentToken);
        console2.log("Refund dueDate:", dueDate);
        console2.log("Max supply:", config.maxSupply);
        console2.log("Multisig admin:", config.multisigAdmin);
        console2.log("Operator[0]:", operators[0]);
        console2.log("Operator[1]:", operators[1]);
        console2.log("Operator[2]:", operators[2]);
        console2.log("Operator[3]:", operators[3]);

        config.nftAddress = address(nft);
    }
}
