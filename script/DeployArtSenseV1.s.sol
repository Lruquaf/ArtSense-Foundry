// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/Test.sol";
import {ArtSense} from "../src/ArtSense.sol";

contract DeployArtSenseV1 is Script {
    // Sadece local Anvil için: account[0] private key'i
    uint256 internal constant ANVIL_PRIVATE_KEY = 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80;

    function run() external returns (ArtSense nft) {
        uint256 deployerKey;

        if (block.chainid == 31337) {
            // Anvil
            deployerKey = ANVIL_PRIVATE_KEY;
            console2.log("Using Anvil default deployer (account[0])");
        } else {
            // Testnet / mainnet
            deployerKey = vm.envUint("PRIVATE_KEY");
            console2.log("Using PRIVATE_KEY from env as deployer");
        }

        vm.startBroadcast(deployerKey);

        // İstediğin parametreleri burada değiştirebilirsin
        nft = new ArtSense(
            "ArtSenseWeb2",
            "ARTS2",
            12, // MAX_SUPPLY
            2, // RESERVE_SUPPLY
            10, // PUBLIC_SUPPLY
            5, // maxPerWallet
            "https://example.com/tokenUnsettled/", // baseTokenURIUnsettled
            "https://example.com/tokenSettled/", // baseTokenURISettled
            "https://example.com/contract" // baseContractURI
        );

        console2.log("Running on chain:", block.chainid);
        console2.log("ArtSense (web2-only) deployed at:", address(nft));
        console2.log("Owner:", nft.owner());
        console2.log("Max supply:", nft.MAX_SUPPLY());

        vm.stopBroadcast();
    }

    function runInvariant() external returns (ArtSense nft) {
        // İstediğin parametreleri burada değiştirebilirsin
        vm.startBroadcast();
        nft = new ArtSense(
            "ArtSenseWeb2",
            "ARTS2",
            110, // MAX_SUPPLY
            10, // RESERVE_SUPPLY
            100, // PUBLIC_SUPPLY
            5, // maxPerWallet
            "https://example.com/tokenUnsettled/", // baseTokenURIUnsettled
            "https://example.com/tokenSettled/", // baseTokenURISettled
            "https://example.com/contract" // baseContractURI
        );
        vm.stopBroadcast();

        console2.log("Running on chain:", block.chainid);
        console2.log("ArtSense (web2-only) (for invariant test) deployed at:", address(nft));
        console2.log("Owner:", nft.owner());
        console2.log("Max supply:", nft.MAX_SUPPLY());
    }
}
