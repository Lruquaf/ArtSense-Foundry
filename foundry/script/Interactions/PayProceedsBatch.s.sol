// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {DevOpsTools} from "lib/foundry-devops/src/DevOpsTools.sol";

import {ArtSenseV2} from "../../src/ArtSenseV2Optimized.sol";
import {HelperConfig} from "../HelperConfig.s.sol";

/**
 * @title PayProceedsBatch
 * @notice JSON dosyasındaki tokenId/onchain listesine göre ardışık payProceeds çağrıları yapar.
 *
 * Kullanım:
 *   BATCH_JSON=script/data/payproceeds_batch.json make payproceeds-batch NET=anvil
 *
 * JSON formatı:
 *   {
 *     "count": 2,
 *     "items": [
 *       { "amount": "10000000", "holder": "0x...", "name": "Ahmet Yılmaz", "onchain": true, "tokenId": "1" },
 *       { "amount": "20000000", "holder": "0x...", "name": "Ayşe Kaya", "onchain": false, "tokenId": "2" }
 *     ]
 *   }
 *   name, holder, amount: takip/doğrulama için (konsol log'da gösterilir; contract sadece tokenId ve onchain kullanır).
 *
 * Hata davranışı:
 *   - n. adımda revert olursa script durur; simülasyon fail olduğu için HİÇBİR tx broadcast edilmez.
 *   - Konsolda Step N/total, name, holder, tokenId, amount, onchain log'u ile hangi satırda kaldığını görürsün.
 */
contract PayProceedsBatch is Script {
    function run() external {
        HelperConfig helperConfig = new HelperConfig();
        address account = helperConfig.getConfig().account;
        address paymentToken = helperConfig.getConfig().paymentToken;

        address nft = DevOpsTools.get_most_recent_deployment("ArtSenseV2", block.chainid);

        string memory path = vm.envString("BATCH_JSON");
        string memory json = vm.readFile(path);
        uint256 count = vm.parseJsonUint(json, "$.count");

        console.log("--------------------------------------------------");
        console.log("PAY PROCEEDS BATCH");
        console.log("ChainId:", block.chainid);
        console.log("Account:", account);
        console.log("NFT:", nft);
        console.log("PaymentToken:", paymentToken);
        console.log("BATCH_JSON:", path);
        console.log("count:", count);

        uint256 due = ArtSenseV2(nft).dueDate();
        console.log("dueDate:", due);
        console.log("block.timestamp:", block.timestamp);
        console.log("--------------------------------------------------");

        vm.startBroadcast(account);

        for (uint256 i = 0; i < count; i++) {
            string memory keyName = string.concat("$.items[", vm.toString(i), "].name");
            string memory keyHolder = string.concat("$.items[", vm.toString(i), "].holder");
            string memory keyTokenId = string.concat("$.items[", vm.toString(i), "].tokenId");
            string memory keyAmount = string.concat("$.items[", vm.toString(i), "].amount");
            string memory keyOnchain = string.concat("$.items[", vm.toString(i), "].onchain");

            string memory name = vm.parseJsonString(json, keyName);
            address holder = vm.parseJsonAddress(json, keyHolder);
            uint256 tokenId = vm.parseJsonUint(json, keyTokenId);
            uint256 amount = vm.parseJsonUint(json, keyAmount);
            bool onchain = vm.parseJsonBool(json, keyOnchain);

            console.log("Step", i + 1, "/", count);
            console.log("  name=", name);
            console.log("  holder=", holder);
            console.log("  tokenId=", tokenId);
            console.log("  amount=", amount);
            console.log("  onchain=", onchain);

            ArtSenseV2(nft).payProceeds(tokenId, onchain);
        }

        vm.stopBroadcast();

        console.log("--------------------------------------------------");
        console.log("Done.");
    }
}
