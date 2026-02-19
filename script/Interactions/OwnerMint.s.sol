// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {DevOpsTools} from "lib/foundry-devops/src/DevOpsTools.sol";
import {HelperConfig} from "../HelperConfig.s.sol";
import {ArtSenseV3} from "../../src/ArtSenseV3.sol";

contract OwnerMint is Script {
    function run() external {
        HelperConfig helperConfig = new HelperConfig();
        HelperConfig.NetworkConfig memory cfg = helperConfig.getConfig();

        // ROLE=admin => cfg.multisigAdmin
        // ROLE=op    => cfg.operators[1] (default)
        string memory role = vm.envOr("ROLE", string("op"));
        address account = (keccak256(bytes(role)) == keccak256("admin")) ? cfg.multisigAdmin : cfg.operators[1];

        address nft = DevOpsTools.get_most_recent_deployment("ArtSenseV3", block.chainid);

        // ENV: TO (address), QTY (uint)
        address to = vm.envAddress("TO");
        uint256 qty = vm.envUint("QTY");

        console.log("ChainId:", block.chainid);
        console.log("ROLE:", role);
        console.log("Using account:", account);
        console.log("ArtSenseV3:", nft);
        console.log("ownerMint to:", to);
        console.log("qty:", qty);

        vm.startBroadcast(account);
        ArtSenseV3(nft).ownerMint(to, qty);
        vm.stopBroadcast();

        console.log("Done. balanceOf(to):", ArtSenseV3(nft).balanceOf(to));
        console.log("reservedMinted now:", ArtSenseV3(nft).reservedMinted());
        console.log("totalSupply now:", ArtSenseV3(nft).totalSupply());
    }
}
