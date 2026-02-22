// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {DevOpsTools} from "lib/foundry-devops/src/DevOpsTools.sol";
import {HelperConfig} from "../HelperConfig.s.sol";
import {ArtSenseV3} from "../../src/ArtSenseV3.sol";

contract Admin is Script {
    function run() external {
        HelperConfig helperConfig = new HelperConfig();
        HelperConfig.NetworkConfig memory cfg = helperConfig.getConfig();

        // Hangi hesapla broadcast edeceğiz?
        // - OPERATOR işleri için: cfg.operators[1] (senin standardın)
        // - DEFAULT_ADMIN işleri için: cfg.multisigAdmin
        //
        // Tek script’te kalması için env ile seçtiriyoruz:
        // ROLE=admin  => multisigAdmin
        // ROLE=op     => operators[1] (default)
        string memory role = vm.envOr("ROLE", string("op"));
        address account = (keccak256(bytes(role)) == keccak256("admin")) ? cfg.multisigAdmin : cfg.operators[1];

        address nft = DevOpsTools.get_most_recent_deployment("ArtSenseV3", block.chainid);

        string memory action = vm.envString("ACTION");
        bytes32 a = keccak256(bytes(action));

        console.log("ADMIN ACTION:", action);
        console.log("ROLE:", role);
        console.log("ChainId:", block.chainid);
        console.log("Account:", account);
        console.log("ArtSenseV3:", nft);

        vm.startBroadcast(account);

        // ---------------------------
        // OPERATOR_ROLE actions
        // ---------------------------
        if (a == keccak256("sale")) {
            bool enabled = vm.envBool("ENABLE");
            ArtSenseV3(nft).setSaleEnabled(enabled);
            console.log("setSaleEnabled:", enabled);
        } else if (a == keccak256("maxperwallet")) {
            uint256 limit = vm.envUint("LIMIT");
            ArtSenseV3(nft).setMaxPerWallet(limit);
            console.log("setMaxPerWallet:", limit);
        } else if (a == keccak256("exclude-add")) {
            address who = vm.envAddress("WHO");
            ArtSenseV3(nft).addWalletLimitExcludedWallet(who);
            console.log("addWalletLimitExcludedWallet:", who);
        } else if (a == keccak256("exclude-remove")) {
            address who = vm.envAddress("WHO");
            ArtSenseV3(nft).removeWalletLimitExcludedWallet(who);
            console.log("removeWalletLimitExcludedWallet:", who);
        } else if (a == keccak256("saleqty")) {
            uint256 q1 = vm.envUint("Q1");
            uint256 q2 = vm.envUint("Q2");
            ArtSenseV3(nft).setSaleQuantities(q1, q2);
            console.log("setSaleQuantities:", q1, q2);
        } else if (a == keccak256("saleprices")) {
            uint256 p1 = vm.envUint("P1"); // base units (Makefile converts)
            uint256 p2 = vm.envUint("P2");
            ArtSenseV3(nft).setSalePrices(p1, p2);
            console.log("setSalePrices:", p1, p2);
        } else if (a == keccak256("refundparams")) {
            uint256 bps = vm.envUint("BPS");
            ArtSenseV3(nft).setRefundParams(uint96(bps));
            console.log("setRefundParams:", bps);
        } else if (a == keccak256("contracturi")) {
            string memory uri = vm.envString("CONTRACT_URI");
            ArtSenseV3(nft).setBaseContractURI(uri);
            console.log("setBaseContractURI:", uri);
        } else if (a == keccak256("tokenuris")) {
            string memory baseUri = vm.envString("BASE_URI");
            string memory finalUri = vm.envString("FINAL_URI");
            ArtSenseV3(nft).setTokenURIs(baseUri, finalUri);
            console.log("setTokenURIs:", baseUri, finalUri);
        } else if (a == keccak256("pause")) {
            bool paused = vm.envBool("PAUSED");
            if (paused) {
                ArtSenseV3(nft).pause();
            } else {
                // V3'te unpause DEFAULT_ADMIN_ROLE ister → ROLE=admin ile çalıştır.
                ArtSenseV3(nft).unpause();
            }
            console.log("paused:", paused);

            // ---------------------------
            // DEFAULT_ADMIN_ROLE actions
            // ---------------------------
        } else if (a == keccak256("paymenttoken")) {
            address token = vm.envAddress("TOKEN");
            ArtSenseV3(nft).setPaymentToken(token);
            console.log("setPaymentToken:", token);
        } else if (a == keccak256("duedate")) {
            uint256 due = vm.envUint("DUE");
            ArtSenseV3(nft).setDueDate(due);
            console.log("setDueDate:", due);
        } else if (a == keccak256("auctionproceeds")) {
            uint256 proceeds = vm.envUint("PROCEEDS"); // base units (Makefile converts)
            ArtSenseV3(nft).setAuctionProceeds(proceeds);
            console.log("setAuctionProceeds:", proceeds);
        } else {
            revert("Unknown ACTION");
        }

        vm.stopBroadcast();
    }
}
