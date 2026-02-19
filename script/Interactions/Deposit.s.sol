// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {DevOpsTools} from "lib/foundry-devops/src/DevOpsTools.sol";

import {HelperConfig} from "../HelperConfig.s.sol";
import {ArtSenseV3} from "../../src/ArtSenseV3.sol";

interface IERC20 {
    function approve(address spender, uint256 amount) external returns (bool);
    function allowance(address owner, address spender) external view returns (uint256);
    function balanceOf(address who) external view returns (uint256);
}

contract Deposit is Script {
    function run() external {
        HelperConfig helperConfig = new HelperConfig();
        HelperConfig.NetworkConfig memory cfg = helperConfig.getConfig();

        // ROLE=admin => cfg.multisigAdmin
        // ROLE=op    => cfg.operators[1] (default)
        string memory role = vm.envOr("ROLE", string("op"));
        address account = (keccak256(bytes(role)) == keccak256("admin")) ? cfg.multisigAdmin : cfg.operators[1];

        address paymentToken = cfg.paymentToken;

        address nft = DevOpsTools.get_most_recent_deployment("ArtSenseV3", block.chainid);

        uint256 amount = vm.envUint("AMOUNT");

        console.log("--------------------------------------------------");
        console.log("DEPOSIT");
        console.log("ChainId:", block.chainid);
        console.log("ROLE:", role);
        console.log("Account:", account);
        console.log("NFT:", nft);
        console.log("PaymentToken:", paymentToken);
        console.log("Amount:", amount);

        // --- balances BEFORE ---
        uint256 ownerBefore = IERC20(paymentToken).balanceOf(account);
        uint256 contractBefore = IERC20(paymentToken).balanceOf(nft);
        uint256 allowanceBefore = IERC20(paymentToken).allowance(account, nft);

        console.log("Owner token before:", ownerBefore);
        console.log("Contract token before:", contractBefore);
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
        ArtSenseV3(nft).deposit(amount);

        vm.stopBroadcast();

        // --- balances AFTER ---
        uint256 ownerAfter = IERC20(paymentToken).balanceOf(account);
        uint256 contractAfter = IERC20(paymentToken).balanceOf(nft);
        uint256 allowanceAfter = IERC20(paymentToken).allowance(account, nft);

        console.log("Owner token after:", ownerAfter);
        console.log("Contract token after:", contractAfter);
        console.log("Allowance after:", allowanceAfter);

        console.log("Owner delta:", int256(ownerAfter) - int256(ownerBefore));
        console.log("Contract delta:", int256(contractAfter) - int256(contractBefore));
        console.log("--------------------------------------------------");
    }
}
