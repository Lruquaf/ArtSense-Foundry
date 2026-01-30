// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {DevOpsTools} from "lib/foundry-devops/src/DevOpsTools.sol";
import {ArtSenseV2} from "../../src/ArtSenseV2Optimized.sol";
import {HelperConfig} from "../HelperConfig.s.sol";

/**
 * @title PurchaseWeb2Batch
 * @notice JSON dosyasındaki adres/qty listesine göre ardışık purchaseForWeb2User çağrıları yapar.
 *
 * Kullanım:
 *   BATCH_JSON=script/data/purchaseweb2_batch.json make web2purchase-batch NET=anvil
 *
 * JSON formatı (script/data/purchaseweb2_batch.json):
 *   {
 *     "count": 2,
 *     "items": [
 *       { "name": "Ahmet Yılmaz", "qty": 2, "to": "0x..." },
 *       { "name": "Ayşe Kaya", "qty": 1, "to": "0x..." }
 *     ]
 *   }
 *   name: takip için etiket (konsol log'da gösterilir; contract çağrısında kullanılmaz).
 *
 * Hata davranışı:
 *   - n. adımda revert (gas, sale kapalı, limit aşımı vb.) olursa script burada durur.
 *   - Forge önce tüm script'i simüle eder; simülasyon başarısız olursa HİÇBİR tx broadcast edilmez.
 *   - Konsolda "Step N/total | name | to=0x... qty=..." log'u sayesinde hangi kişi/adımda kaldığını görürsün.
 *   - Kalan satırlarla yeniden çalıştırmak için purchaseweb2_batch.json'u güncelleyip (count ve items'ı N'den sonrasıyla) tekrar koşabilirsin.
 */
contract PurchaseWeb2Batch is Script {
    function run() external {
        HelperConfig helperConfig = new HelperConfig();
        address account = helperConfig.getConfig().account;

        address mostRecent = DevOpsTools.get_most_recent_deployment("ArtSenseV2", block.chainid);

        // ENV: JSON dosya yolu (proje köküne göre, örn. script/data/purchaseweb2_batch.json)
        string memory path = vm.envString("BATCH_JSON");

        string memory json = vm.readFile(path);
        uint256 count = vm.parseJsonUint(json, "$.count");

        console.log("ChainId:", block.chainid);
        console.log("Using account:", account);
        console.log("ArtSenseV2Optimized:", mostRecent);
        console.log("BATCH_JSON:", path);
        console.log("count:", count);

        console.log("saleEnabled:", ArtSenseV2(mostRecent).saleEnabled());
        console.log("dueDate:", ArtSenseV2(mostRecent).dueDate());
        console.log("block.timestamp:", block.timestamp);

        vm.startBroadcast(account);

        for (uint256 i = 0; i < count; i++) {
            string memory keyName = string.concat("$.items[", vm.toString(i), "].name");
            string memory keyTo = string.concat("$.items[", vm.toString(i), "].to");
            string memory keyQty = string.concat("$.items[", vm.toString(i), "].qty");

            string memory name = vm.parseJsonString(json, keyName);
            address to = vm.parseJsonAddress(json, keyTo);
            uint256 qty = vm.parseJsonUint(json, keyQty);

            console.log("Step", i + 1, "/", count);
            console.log("  name=", name);
            console.log("  to=", to, "qty=", qty);

            ArtSenseV2(mostRecent).purchaseForWeb2User(to, qty);
        }

        vm.stopBroadcast();

        console.log("Done. publicMinted:", ArtSenseV2(mostRecent).publicMinted());
        console.log("totalSupply:", ArtSenseV2(mostRecent).totalSupply());
    }
}
