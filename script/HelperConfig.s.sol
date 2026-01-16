// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/Test.sol";
import {USDCMock} from "../src/USDCMock.sol";
import {DevOpsTools} from "foundry-devops/src/DevOpsTools.sol";

abstract contract NetworkConstants {
    uint256 public constant SEPOLIA_CHAIN_ID = 11155111;
    uint256 public constant ANVIL_CHAIN_ID = 31337;

    address public constant SEPOLIA_USDC_REAL = address(0);
    address public constant SEPOLIA_USDC_MOCK = 0x7D9BA2B52FE55349bECFCbe9EBD26b7c4c023F30;

    uint256 public constant USDC_INITIAL_SUPPLY = 1_000_000_000_000; // 1,000,000 USDC (6 decimals)
}

contract DevOpsToolsWrapper {
    function mostRecentDeployment(string memory name, uint256 chainId) external view returns (address) {
        return DevOpsTools.get_most_recent_deployment(name, chainId);
    }
}

contract HelperConfig is Script, NetworkConstants {
    error HelperConfig__InvalidChainId();

    struct NetworkConfig {
        address paymentToken;

        uint256 maxSupply;
        uint256 reserveSupply;
        uint256 publicSupply;
        uint256 refundDuration;
        uint96 refundFeeBps;
        uint256 maxPerWallet;
        uint256 tier1quantity;
        uint256 tier2quantity;
        uint256 priceTier1;
        uint256 priceTier2;

        address nftAddress;

        address account;
    }

    NetworkConfig public anvilConfig;
    mapping(uint256 chainId => NetworkConfig config) public networkConfigs;

    constructor() {
        networkConfigs[SEPOLIA_CHAIN_ID] = getSepoliaConfig();
    }

    function getConfigByChainId(uint256 chainId) public returns (NetworkConfig memory) {
        if (networkConfigs[chainId].paymentToken != address(0)) {
            return networkConfigs[chainId];
        } else if (chainId == ANVIL_CHAIN_ID) {
            return getOrCreateAnvilConfig();
        } else {
            revert HelperConfig__InvalidChainId();
        }
    }

    function getConfig() public returns (NetworkConfig memory) {
        return getConfigByChainId(block.chainid);
    }

    function getSepoliaConfig() public pure returns (NetworkConfig memory) {
        address paymentToken_ = SEPOLIA_USDC_MOCK;

        return NetworkConfig({
            paymentToken: paymentToken_,
            maxSupply: 100,
            reserveSupply: 5,
            publicSupply: 95,
            refundDuration: 10 days,
            refundFeeBps: 500,
            maxPerWallet: 5,
            tier1quantity: 45,
            tier2quantity: 50,
            priceTier1: 10_000_000,
            priceTier2: 20_000_000,
            nftAddress: address(0),
            account: 0x7dD935C530e0Dc017ff5b1110182296f0793f363
        });
    }

    function getOrCreateAnvilConfig() public returns (NetworkConfig memory) {
        if (anvilConfig.paymentToken != address(0)) {
            console2.log("Using cached anvil mock USDC:", anvilConfig.paymentToken);
            return anvilConfig;
        }

        address last = address(0);

        // ✅ external call üzerinden try/catch
        DevOpsToolsWrapper w = new DevOpsToolsWrapper();
        try w.mostRecentDeployment("USDCMock", block.chainid) returns (address addr) {
            last = addr;
        } catch {
            last = address(0);
        }

        // ✅ “stale broadcast” koruması
        if (last != address(0) && last.code.length > 0) {
            console2.log("Using existing mock USDC from deployments:", last);
            anvilConfig = _buildAnvilConfig(last);
            return anvilConfig;
        }

        console2.log("Deploying fresh mock USDC...");
        vm.startBroadcast();
        USDCMock usdc = new USDCMock("USDCMock", "MUSDC", USDC_INITIAL_SUPPLY);
        vm.stopBroadcast();

        console2.log("Mock USDC deployed at:", address(usdc));
        anvilConfig = _buildAnvilConfig(address(usdc));
        return anvilConfig;
    }

    function _buildAnvilConfig(address token) internal pure returns (NetworkConfig memory) {
        return NetworkConfig({
            paymentToken: token,
            maxSupply: 100,
            reserveSupply: 5,
            publicSupply: 95,
            refundDuration: 10 days,
            refundFeeBps: 500,
            maxPerWallet: 5,
            tier1quantity: 45,
            tier2quantity: 50,
            priceTier1: 10_000_000,
            priceTier2: 20_000_000,
            nftAddress: address(0),
            account: 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
        });
    }
}
