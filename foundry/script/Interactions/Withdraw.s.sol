// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {DevOpsTools} from "lib/foundry-devops/src/DevOpsTools.sol";

import {ArtSenseV2} from "../../src/ArtSenseV2Optimized.sol";
import {HelperConfig} from "../HelperConfig.s.sol";

interface IERC20 {
    function balanceOf(address who) external view returns (uint256);
}

contract Withdraw is Script {
    function run() external {
        HelperConfig helperConfig = new HelperConfig();
        address account = helperConfig.getConfig().account;
        address paymentToken = helperConfig.getConfig().paymentToken;

        address nft = DevOpsTools.get_most_recent_deployment("ArtSenseV2", block.chainid);

        address to = vm.envAddress("TO");
        uint256 amount = vm.envUint("AMOUNT");

        console.log("--------------------------------------------------");
        console.log("WITHDRAW");
        console.log("ChainId:", block.chainid);
        console.log("Account:", account);
        console.log("NFT:", nft);
        console.log("PaymentToken:", paymentToken);
        console.log("To:", to);
        console.log("Amount:", amount);

        // --- balances BEFORE ---
        uint256 toBefore = IERC20(paymentToken).balanceOf(to);
        uint256 contractBefore = IERC20(paymentToken).balanceOf(nft);

        console.log("Recipient USDC before:", toBefore);
        console.log("Contract USDC before:", contractBefore);

        vm.startBroadcast(account);
        ArtSenseV2(nft).withdraw(to, amount);
        vm.stopBroadcast();

        // --- balances AFTER ---
        uint256 toAfter = IERC20(paymentToken).balanceOf(to);
        uint256 contractAfter = IERC20(paymentToken).balanceOf(nft);

        console.log("Recipient USDC after:", toAfter);
        console.log("Contract USDC after:", contractAfter);

        console.log("Recipient delta:", int256(toAfter) - int256(toBefore));
        console.log("Contract delta:", int256(contractAfter) - int256(contractBefore));
        console.log("--------------------------------------------------");
    }
}
