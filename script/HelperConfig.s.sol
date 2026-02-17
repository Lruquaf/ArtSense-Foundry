// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/Test.sol";

import {USDCMock} from "../src/USDCMock.sol";
import {ArtSenseFactory} from "../src/ArtSenseFactory.sol";

import {DevOpsTools} from "foundry-devops/src/DevOpsTools.sol";

abstract contract NetworkConstants {
    uint256 public constant SEPOLIA_CHAIN_ID = 11155111;
    uint256 public constant ANVIL_CHAIN_ID = 31337;

    address public constant SEPOLIA_USDC_REAL = address(0);
    address public constant SEPOLIA_USDC_MOCK = 0x7D9BA2B52FE55349bECFCbe9EBD26b7c4c023F30;

    uint256 public constant USDC_INITIAL_SUPPLY = 1_000_000_000_000;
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

        address multisigAdmin;
        address[4] operators;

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

        // ✅ NEW: factory address
        address factoryAddress;

        // optional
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
            // sepolia gibi hazır config + factory resolve
            NetworkConfig memory config = networkConfigs[chainId];
            config.factoryAddress = _getExistingFactoryOrZero(); // deploy etmiyoruz
            return config;
        } else if (chainId == ANVIL_CHAIN_ID) {
            return getOrCreateAnvilConfig(); // burada USDC + Factory create edebilir
        } else {
            revert HelperConfig__InvalidChainId();
        }
    }

    function getConfig() public returns (NetworkConfig memory) {
        return getConfigByChainId(block.chainid);
    }

    function getSepoliaConfig() public pure returns (NetworkConfig memory) {
        address paymentToken_ = SEPOLIA_USDC_MOCK;

        address multisig = 0x7dD935C530e0Dc017ff5b1110182296f0793f363;

        address[4] memory ops = [
            0x7dD935C530e0Dc017ff5b1110182296f0793f363,
            0x7dD935C530e0Dc017ff5b1110182296f0793f363,
            0x7dD935C530e0Dc017ff5b1110182296f0793f363,
            0x7dD935C530e0Dc017ff5b1110182296f0793f363
        ];

        return NetworkConfig({
            paymentToken: paymentToken_,
            multisigAdmin: multisig,
            operators: ops,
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
            factoryAddress: address(0), // runtime’da resolve edilecek
            nftAddress: address(0),
            account: 0x7dD935C530e0Dc017ff5b1110182296f0793f363
        });
    }

    function getOrCreateAnvilConfig() public returns (NetworkConfig memory) {
        if (anvilConfig.paymentToken != address(0)) {
            return anvilConfig;
        }

        address token = _getOrDeployAnvilUSDC();
        anvilConfig = _buildAnvilConfig(token);

        // ✅ NEW: factory’yi de anvil’de hazırla
        anvilConfig.factoryAddress = _getOrDeployAnvilFactory(anvilConfig.account);

        return anvilConfig;
    }

    /*//////////////////////////////////////////////////////////////
                            USDC (ANVIL)
    //////////////////////////////////////////////////////////////*/
    function _getOrDeployAnvilUSDC() internal returns (address token) {
        address last = address(0);

        DevOpsToolsWrapper w = new DevOpsToolsWrapper();
        try w.mostRecentDeployment("USDCMock", block.chainid) returns (address addr) {
            last = addr;
        } catch {
            last = address(0);
        }

        if (last != address(0) && last.code.length > 0) {
            console2.log("Using existing mock USDC:", last);
            return last;
        }

        console2.log("Deploying fresh mock USDC...");
        vm.startBroadcast();
        USDCMock usdc = new USDCMock("USDCMock", "MUSDC", USDC_INITIAL_SUPPLY);
        vm.stopBroadcast();

        console2.log("Mock USDC deployed:", address(usdc));
        return address(usdc);
    }

    function _buildAnvilConfig(address token) internal pure returns (NetworkConfig memory) {
        address acct = 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266;
        address multisig = acct;

        address[4] memory ops = [
            acct,
            0x70997970C51812dc3A010C7d01b50e0d17dc79C8,
            0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC,
            0x90F79bf6EB2c4f870365E785982E1f101E93b906
        ];

        return NetworkConfig({
            paymentToken: token,
            multisigAdmin: multisig,
            operators: ops,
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
            factoryAddress: address(0), // set edilecek
            nftAddress: address(0),
            account: acct
        });
    }

    /*//////////////////////////////////////////////////////////////
                            FACTORY
    //////////////////////////////////////////////////////////////*/
    function _getExistingFactoryOrZero() internal returns (address factoryAddr) {
        DevOpsToolsWrapper w = new DevOpsToolsWrapper();
        try w.mostRecentDeployment("ArtSenseFactory", block.chainid) returns (address addr) {
            if (addr != address(0) && addr.code.length > 0) return addr;
            return address(0);
        } catch {
            return address(0);
        }
    }

    function _getOrDeployAnvilFactory(address owner) internal returns (address factoryAddr) {
        // önce deployments’tan bak
        address last = _getExistingFactoryOrZero();
        if (last != address(0)) {
            console2.log("Using existing factory:", last);
            return last;
        }

        // yoksa deploy et
        console2.log("Deploying fresh ArtSenseFactory...");
        vm.startBroadcast(owner);
        ArtSenseFactory factory = new ArtSenseFactory(owner);
        vm.stopBroadcast();

        console2.log("Factory deployed:", address(factory));
        return address(factory);
    }
}
