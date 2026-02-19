// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {DevOpsTools} from "lib/foundry-devops/src/DevOpsTools.sol";

import {HelperConfig} from "../HelperConfig.s.sol";
import {ArtSenseV3} from "../../src/ArtSenseV3.sol";

interface IERC20 {
    function balanceOf(address who) external view returns (uint256);
}

contract Withdraw is Script {
    function run() external {
        HelperConfig helperConfig = new HelperConfig();
        HelperConfig.NetworkConfig memory cfg = helperConfig.getConfig();

        // ROLE=admin => cfg.multisigAdmin
        // ROLE=op    => cfg.operators[1] (default)
        string memory role = vm.envOr("ROLE", string("op"));
        address account = (keccak256(bytes(role)) == keccak256("admin")) ? cfg.multisigAdmin : cfg.operators[1];

        address paymentToken = cfg.paymentToken;

        address nft = DevOpsTools.get_most_recent_deployment("ArtSenseV3", block.chainid);

        address to = vm.envAddress("TO");
        uint256 amount = vm.envUint("AMOUNT");

        console.log("--------------------------------------------------");
        console.log("WITHDRAW");
        console.log("ChainId:", block.chainid);
        console.log("ROLE:", role);
        console.log("Account:", account);
        console.log("NFT:", nft);
        console.log("PaymentToken:", paymentToken);
        console.log("To:", to);
        console.log("Amount:", amount);

        // --- balances BEFORE ---
        uint256 toBefore = IERC20(paymentToken).balanceOf(to);
        uint256 contractBefore = IERC20(paymentToken).balanceOf(nft);

        console.log("Recipient token before:", toBefore);
        console.log("Contract token before:", contractBefore);

        vm.startBroadcast(account);
        ArtSenseV3(nft).withdraw(to, amount);
        vm.stopBroadcast();

        // --- balances AFTER ---
        uint256 toAfter = IERC20(paymentToken).balanceOf(to);
        uint256 contractAfter = IERC20(paymentToken).balanceOf(nft);

        console.log("Recipient token after:", toAfter);
        console.log("Contract token after:", contractAfter);

        console.log("Recipient delta:", int256(toAfter) - int256(toBefore));
        console.log("Contract delta:", int256(contractAfter) - int256(contractBefore));
        console.log("--------------------------------------------------");
    }
}
