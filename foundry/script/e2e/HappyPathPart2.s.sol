// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {DevOpsTools} from "lib/foundry-devops/src/DevOpsTools.sol";

import {ArtSenseV2} from "../../src/ArtSenseV2Optimized.sol";
import {HelperConfig} from "../HelperConfig.s.sol";
import {USDCMock} from "../../src/USDCMock.sol";

contract HappyPath2 is Script {
    uint256 internal ADMIN_PK = uint256(0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80);
    address internal ADMIN = 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266;

    function run() external {
        HelperConfig cfg = new HelperConfig();

        address nftAddr = DevOpsTools.get_most_recent_deployment("ArtSenseV2", block.chainid);
        ArtSenseV2 nft = ArtSenseV2(nftAddr);

        address usdcAddr = cfg.getConfig().paymentToken;
        USDCMock usdc = USDCMock(usdcAddr);

        console.log("==================================================");
        console.log("HAPPY PATH 2");
        console.log("ChainId:", block.chainid);
        console.log("Admin:", ADMIN);
        console.log("NFT:", nftAddr);
        console.log("USDC:", usdcAddr);

        // must be after dueDate
        uint256 due = nft.dueDate();
        console.log("dueDate:", due);
        console.log("block.timestamp (script env):", block.timestamp);

        // If this fails, it means you didn't fast-forward enough
        require(block.timestamp > due, "NOT after dueDate - run anvil fastforward first");

        uint256 total = nft.totalSupply();
        require(total == nft.MAX_SUPPLY(), "supply not fully sold/minted");

        vm.startBroadcast(ADMIN_PK);

        // 1) setAuctionProceeds
        uint256 proceedsPerToken = 3_000_000; // 3 USDC
        nft.setAuctionProceeds(proceedsPerToken);

        // 2) deposit huge amount so onchain proceeds never fail:
        // need: proceedsPerToken * total
        uint256 needed = proceedsPerToken * total;
        // add buffer
        uint256 depositAmt = needed + 50_000_000; // +50 USDC buffer (6 decimals)
        // mint admin USDC if mock
        usdc.mint(ADMIN, depositAmt);

        // approve if needed (max approve)
        usdc.approve(nftAddr, type(uint256).max);

        // deposit
        nft.deposit(depositAmt);

        vm.stopBroadcast();

        console.log("Contract USDC after deposit:", usdc.balanceOf(nftAddr));

        // 3) Pay proceeds for every token alternating onchain/offchain
        for (uint256 tokenId = 0; tokenId < total; tokenId++) {
            bool onchain = (tokenId % 2 == 0);

            vm.startBroadcast(ADMIN_PK);
            nft.payProceeds(tokenId, onchain);
            vm.stopBroadcast();
        }

        // 4) Withdraw remaining contract balance
        uint256 contractBal = usdc.balanceOf(nftAddr);
        console.log("Contract USDC before withdraw:", contractBal);

        vm.startBroadcast(ADMIN_PK);
        nft.withdraw(ADMIN, contractBal);
        vm.stopBroadcast();

        console.log("Contract USDC after withdraw:", usdc.balanceOf(nftAddr));
        console.log("Admin USDC after withdraw:", usdc.balanceOf(ADMIN));
        console.log("==================================================");
    }
}
