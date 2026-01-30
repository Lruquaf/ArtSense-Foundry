// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {DevOpsTools} from "lib/foundry-devops/src/DevOpsTools.sol";

import {ArtSenseV2} from "../../src/ArtSenseV2Optimized.sol";
import {HelperConfig} from "../HelperConfig.s.sol";

interface IERC20 {
    function balanceOf(address who) external view returns (uint256);
}

contract PayProceeds is Script {
    function run() external {
        HelperConfig helperConfig = new HelperConfig();
        address account = helperConfig.getConfig().account;
        address paymentToken = helperConfig.getConfig().paymentToken;

        address nft = DevOpsTools.get_most_recent_deployment("ArtSenseV2", block.chainid);

        uint256 tokenId = vm.envUint("TOKEN_ID");
        bool onchain = vm.envBool("ONCHAIN");

        console.log("--------------------------------------------------");
        console.log("PAY PROCEEDS");
        console.log("ChainId:", block.chainid);
        console.log("Account:", account);
        console.log("NFT:", nft);
        console.log("PaymentToken:", paymentToken);
        console.log("TOKEN_ID:", tokenId);
        console.log("ONCHAIN:", onchain);

        uint256 due = ArtSenseV2(nft).dueDate();
        console.log("dueDate:", due);

        address holder = ArtSenseV2(nft).ownerOf(tokenId);
        console.log("holder:", holder);

        // token info before
        try ArtSenseV2(nft).tokenInfo(tokenId) returns (uint256 salePrice, bool proceedsPaid) {
            console.log("tokenInfo.salePrice:", salePrice);
            console.log("tokenInfo.proceedsPaid:", proceedsPaid);
        } catch {
            console.log("tokenInfo() revert");
        }

        // balances BEFORE
        uint256 holderBefore = IERC20(paymentToken).balanceOf(holder);
        uint256 contractBefore = IERC20(paymentToken).balanceOf(nft);
        console.log("Holder USDC before:", holderBefore);
        console.log("Contract USDC before:", contractBefore);

        vm.startBroadcast(account);
        ArtSenseV2(nft).payProceeds(tokenId, onchain);
        vm.stopBroadcast();

        // balances AFTER
        address holderAfterOwner = ArtSenseV2(nft).ownerOf(tokenId);
        uint256 holderAfter = IERC20(paymentToken).balanceOf(holderAfterOwner);
        uint256 contractAfter = IERC20(paymentToken).balanceOf(nft);

        console.log("Holder after (ownerOf):", holderAfterOwner);
        console.log("Holder USDC after:", holderAfter);
        console.log("Contract USDC after:", contractAfter);

        console.log("Holder delta:", int256(holderAfter) - int256(holderBefore));
        console.log("Contract delta:", int256(contractAfter) - int256(contractBefore));

        (, bool proceedsPaidAfter) = ArtSenseV2(nft).tokenInfo(tokenId);
        console.log("proceedsPaid now:", proceedsPaidAfter);

        console.log("--------------------------------------------------");
    }
}
