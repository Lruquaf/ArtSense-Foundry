// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {DevOpsTools} from "lib/foundry-devops/src/DevOpsTools.sol";

import {HelperConfig} from "../HelperConfig.s.sol";
import {ArtSenseV3} from "../../src/ArtSenseV3.sol";

interface IERC20 {
    function balanceOf(address who) external view returns (uint256);
}

contract PayProceeds is Script {
    function run() external {
        HelperConfig helperConfig = new HelperConfig();
        HelperConfig.NetworkConfig memory cfg = helperConfig.getConfig();

        // ROLE=admin => cfg.multisigAdmin
        // ROLE=op    => cfg.operators[1] (default)
        string memory role = vm.envOr("ROLE", string("op"));
        address account = (keccak256(bytes(role)) == keccak256("admin")) ? cfg.multisigAdmin : cfg.operators[1];

        address paymentToken = cfg.paymentToken;

        address nft = DevOpsTools.get_most_recent_deployment("ArtSenseV3", block.chainid);

        uint256 tokenId = vm.envUint("TOKEN_ID");
        bool onchain = vm.envBool("ONCHAIN");

        console.log("--------------------------------------------------");
        console.log("PAY PROCEEDS");
        console.log("ChainId:", block.chainid);
        console.log("ROLE:", role);
        console.log("Account:", account);
        console.log("NFT:", nft);
        console.log("PaymentToken:", paymentToken);
        console.log("TOKEN_ID:", tokenId);
        console.log("ONCHAIN:", onchain);

        uint256 due = ArtSenseV3(nft).dueDate();
        console.log("dueDate:", due);

        address holder = ArtSenseV3(nft).ownerOf(tokenId);
        console.log("holder:", holder);

        // token info before
        try ArtSenseV3(nft).getTokenDetails(tokenId) returns (uint256 salePrice, bool proceedStatus, string memory, address) {
            console.log("tokenInfo.salePrice:", salePrice);
            console.log("tokenInfo.proceedStatus:", proceedStatus);
        } catch {
            console.log("getTokenDetails() revert");
        }

        // balances BEFORE
        uint256 holderBefore = IERC20(paymentToken).balanceOf(holder);
        uint256 contractBefore = IERC20(paymentToken).balanceOf(nft);
        console.log("Holder token before:", holderBefore);
        console.log("Contract token before:", contractBefore);

        vm.startBroadcast(account);
        ArtSenseV3(nft).payProceeds(tokenId, onchain);
        vm.stopBroadcast();

        // balances AFTER
        address holderAfterOwner = ArtSenseV3(nft).ownerOf(tokenId);
        uint256 holderAfter = IERC20(paymentToken).balanceOf(holderAfterOwner);
        uint256 contractAfter = IERC20(paymentToken).balanceOf(nft);

        console.log("Holder after (ownerOf):", holderAfterOwner);
        console.log("Holder token after:", holderAfter);
        console.log("Contract token after:", contractAfter);

        console.log("Holder delta:", int256(holderAfter) - int256(holderBefore));
        console.log("Contract delta:", int256(contractAfter) - int256(contractBefore));

        (, bool proceedStatusAfter,,) = ArtSenseV3(nft).getTokenDetails(tokenId);
        console.log("proceedStatus now:", proceedStatusAfter);

        console.log("--------------------------------------------------");
    }
}
