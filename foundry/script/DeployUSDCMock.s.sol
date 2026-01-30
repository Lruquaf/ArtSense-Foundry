// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "forge-std/Script.sol";
import "../src/USDCMock.sol";

contract DeployUSDCMock is Script {
    function run() external returns (USDCMock usdc) {
        require(block.chainid != 1, "USDCMock: mainnet deployment blocked");
        // ---------------------------------------------------------------------
        // Config
        // ---------------------------------------------------------------------
        string memory name = "USDC Mock";
        string memory symbol = "USDCM";

        // 100,000,000 USDC with 6 decimals
        uint256 initialMint = 100_000_000 * 1e6;
        // ---------------------------------------------------------------------

        vm.startBroadcast();

        // deploy with ZERO initial supply
        usdc = new USDCMock(name, symbol, 0);

        // mint once to owner (deployer)
        usdc.mint(msg.sender, initialMint);

        vm.stopBroadcast();
    }
}
