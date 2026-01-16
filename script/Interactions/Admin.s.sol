// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {DevOpsTools} from "lib/foundry-devops/src/DevOpsTools.sol";
import {HelperConfig} from "../HelperConfig.s.sol";
import {ArtSenseV2} from "../../src/ArtSenseV2Optimized.sol";

contract Admin is Script {
    function run() external {
        HelperConfig helperConfig = new HelperConfig();
        address account = helperConfig.getConfig().account;

        address nft = DevOpsTools.get_most_recent_deployment("ArtSenseV2", block.chainid);

        string memory action = vm.envString("ACTION");

        console.log("ADMIN ACTION:", action);
        console.log("ChainId:", block.chainid);
        console.log("Account:", account);
        console.log("NFT:", nft);

        bytes32 a = keccak256(bytes(action));

        vm.startBroadcast(account);

        if (a == keccak256("sale")) {
            bool enabled = vm.envBool("ENABLE");
            ArtSenseV2(nft).setSaleEnabled(enabled);
            console.log("setSaleEnabled:", enabled);
        } else if (a == keccak256("maxperwallet")) {
            uint256 limit = vm.envUint("LIMIT");
            ArtSenseV2(nft).setMaxPerWallet(limit);
            console.log("setMaxPerWallet:", limit);
        } else if (a == keccak256("exclude")) {
            address who = vm.envAddress("WHO");
            bool ex = vm.envBool("EXCLUDED");
            ArtSenseV2(nft).setWalletLimitExcludedWallet(who, ex);
            console.log("setWalletLimitExcludedWallet:", who, ex);
        } else if (a == keccak256("paymenttoken")) {
            address token = vm.envAddress("TOKEN");
            ArtSenseV2(nft).setPaymentToken(token);
            console.log("setPaymentToken:", token);
        } else if (a == keccak256("saleqty")) {
            uint256 q1 = vm.envUint("Q1");
            uint256 q2 = vm.envUint("Q2");
            ArtSenseV2(nft).setSaleQuantities(q1, q2);
            console.log("setSaleQuantities:", q1, q2);
        } else if (a == keccak256("saleprices")) {
            uint256 p1 = vm.envUint("P1"); // base units (Makefile converts)
            uint256 p2 = vm.envUint("P2");
            ArtSenseV2(nft).setSalePrices(p1, p2);
            console.log("setSalePrices:", p1, p2);
        } else if (a == keccak256("refundparams")) {
            uint256 bps = vm.envUint("BPS");
            ArtSenseV2(nft).setRefundParams(uint96(bps));
            console.log("setRefundParams:", bps);
        } else if (a == keccak256("duedate")) {
            uint256 due = vm.envUint("DUE");
            ArtSenseV2(nft).setDueDate(due);
            console.log("setDueDate:", due);
        } else if (a == keccak256("auctionproceeds")) {
            uint256 proceeds = vm.envUint("PROCEEDS"); // base units (Makefile converts)
            ArtSenseV2(nft).setAuctionProceeds(proceeds);
            console.log("setAuctionProceeds:", proceeds);
        } else if (a == keccak256("contracturi")) {
            string memory uri = vm.envString("CONTRACT_URI");
            ArtSenseV2(nft).setBaseContractURI(uri);
            console.log("setBaseContractURI:", uri);
        } else if (a == keccak256("tokenuris")) {
            string memory baseUri = vm.envString("BASE_URI");
            string memory finalUri = vm.envString("FINAL_URI");
            ArtSenseV2(nft).setBaseTokenURIs(baseUri, finalUri);
            console.log("setBaseTokenURIs:", baseUri, finalUri);
        } else if (a == keccak256("pause")) {
            bool paused = vm.envBool("PAUSED");
            if (paused) ArtSenseV2(nft).pause();
            else ArtSenseV2(nft).unpause();
            console.log("paused:", paused);
        } else {
            revert("Unknown ACTION");
        }

        vm.stopBroadcast();
    }
}
