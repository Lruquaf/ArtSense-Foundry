// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {DevOpsTools} from "lib/foundry-devops/src/DevOpsTools.sol";

import {ArtSenseV2} from "../../src/ArtSenseV2Optimized.sol";
import {HelperConfig} from "../HelperConfig.s.sol";

interface IERC20 {
    function approve(address spender, uint256 amount) external returns (bool);
    function allowance(address owner, address spender) external view returns (uint256);
    function balanceOf(address who) external view returns (uint256);
}

contract Deposit is Script {
    function run() external {
        HelperConfig helperConfig = new HelperConfig();
        address account = helperConfig.getConfig().account;
        address paymentToken = helperConfig.getConfig().paymentToken;

        address nft = DevOpsTools.get_most_recent_deployment("ArtSenseV2", block.chainid);

        uint256 amount = vm.envUint("AMOUNT");

        console.log("--------------------------------------------------");
        console.log("DEPOSIT");
        console.log("ChainId:", block.chainid);
        console.log("Account:", account);
        console.log("NFT:", nft);
        console.log("PaymentToken:", paymentToken);
        console.log("Amount:", amount);

        // --- balances BEFORE ---
        uint256 ownerBefore = IERC20(paymentToken).balanceOf(account);
        uint256 contractBefore = IERC20(paymentToken).balanceOf(nft);
        uint256 allowanceBefore = IERC20(paymentToken).allowance(account, nft);

        console.log("Owner USDC before:", ownerBefore);
        console.log("Contract USDC before:", contractBefore);
        console.log("Allowance before:", allowanceBefore);

        vm.startBroadcast(account);

        // --------------------------------------------------
        // Conditional approve
        // Only approve if allowance < 2 * amount
        // --------------------------------------------------
        uint256 minAllowance = amount * 2;

        if (allowanceBefore < minAllowance) {
            console.log("Allowance insufficient, approving MAX");
            IERC20(paymentToken).approve(nft, type(uint256).max);
        } else {
            console.log("Allowance sufficient, skip approve");
        }

        // deposit
        ArtSenseV2(nft).deposit(amount);

        vm.stopBroadcast();

        // --- balances AFTER ---
        uint256 ownerAfter = IERC20(paymentToken).balanceOf(account);
        uint256 contractAfter = IERC20(paymentToken).balanceOf(nft);
        uint256 allowanceAfter = IERC20(paymentToken).allowance(account, nft);

        console.log("Owner USDC after:", ownerAfter);
        console.log("Contract USDC after:", contractAfter);
        console.log("Allowance after:", allowanceAfter);

        console.log("Owner delta:", int256(ownerAfter) - int256(ownerBefore));
        console.log("Contract delta:", int256(contractAfter) - int256(contractBefore));
        console.log("--------------------------------------------------");
    }
}
