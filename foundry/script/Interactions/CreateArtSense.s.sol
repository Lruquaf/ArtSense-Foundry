// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/Test.sol";

import {HelperConfig} from "../HelperConfig.s.sol";
import {ArtSenseFactory} from "../../src/ArtSenseFactory.sol";
import {ArtSenseV3} from "../../src/ArtSenseV3.sol";

contract CreateArtSense is Script {
    function run() external returns (address artsense, HelperConfig.NetworkConfig memory config) {
        HelperConfig helper = new HelperConfig();
        config = helper.getConfig();

        // Factory adresi config’te yoksa deployments’tan çekmeyi tercih edebilirsin.
        // Şimdilik: config.factoryAddress dolu olmalı.
        require(config.factoryAddress != address(0), "Factory address missing in config");

        ArtSenseFactory factory = ArtSenseFactory(config.factoryAddress);

        // dueDate: refundDuration’dan hesap
        uint256 dueDate = block.timestamp + config.refundDuration;

        // operators fixed-array -> dynamic memory array
        address[] memory operators = new address[](4);
        operators[0] = config.operators[0];
        operators[1] = config.operators[1];
        operators[2] = config.operators[2];
        operators[3] = config.operators[3];

        ArtSenseV3.InitParams memory p = ArtSenseV3.InitParams({
            name: "Girl with a Pearl Earring",
            symbol: "Johannes Vermeer",
            baseTokenURI: "ipfs://base-token-uri/",
            finalTokenURI: "ipfs://final-token-uri/",
            contractURI: "ipfs://contract-uri/",
            multisigAdmin: config.multisigAdmin,
            operators: operators,
            paymentToken: config.paymentToken,
            maxSupply: config.maxSupply,
            reserveSupply: config.reserveSupply,
            publicSupply: config.publicSupply,
            dueDate: dueDate,
            refundFeeBps: config.refundFeeBps,
            maxPerWallet: config.maxPerWallet,
            preSaleQty: config.tier1quantity,
            openSaleQty: config.tier2quantity,
            preSalePrice: config.priceTier1,
            openSalePrice: config.priceTier2
        });

        vm.startBroadcast(config.account);

        artsense = factory.createArtSense(p);

        vm.stopBroadcast();

        console2.log("Running on chain:", block.chainid);
        console2.log("ArtSenseV3 deployed at:", artsense);
        console2.log("Factory used:", address(factory));
        console2.log("Payment token:", config.paymentToken);
        console2.log("Refund dueDate:", dueDate);

        config.nftAddress = artsense;
    }
}
