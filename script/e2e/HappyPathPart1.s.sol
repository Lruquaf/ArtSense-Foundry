// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {DevOpsTools} from "lib/foundry-devops/src/DevOpsTools.sol";

import {ArtSenseV2} from "../../src/ArtSenseV2Optimized.sol";
import {HelperConfig} from "../HelperConfig.s.sol";
import {USDCMock} from "../../src/USDCMock.sol";

contract HappyPath1 is Script {
    // Anvil default private keys (0..9)
    uint256[10] internal PKS = [
        uint256(0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80),
        uint256(0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d),
        uint256(0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a),
        uint256(0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6),
        uint256(0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a),
        uint256(0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba),
        uint256(0x92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e),
        uint256(0x4bbbf85ce3377467afe5d46f804f221813b2bb87f24d81f60f1fcdbf7cbf4356),
        uint256(0xdbda1821b80551c9d65939329250298aa3472ba22feea921c0cf5d620ea67b97),
        uint256(0x2a871d0798f97d79848a013d4936a73bf4cc922c825d33c1cf7073dff6d409c6)
    ];

    address[10] internal ACTS;

    function run() external {
        // addresses from PKS
        for (uint256 i = 0; i < 10; i++) {
            ACTS[i] = vm.addr(PKS[i]);
        }

        // sanity check to match your anvil accounts list
        require(ACTS[0] == 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266, "acct0 mismatch");
        require(ACTS[1] == 0x70997970C51812dc3A010C7d01b50e0d17dc79C8, "acct1 mismatch");
        require(ACTS[2] == 0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC, "acct2 mismatch");
        require(ACTS[3] == 0x90F79bf6EB2c4f870365E785982E1f101E93b906, "acct3 mismatch");
        require(ACTS[4] == 0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65, "acct4 mismatch");
        require(ACTS[5] == 0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc, "acct5 mismatch");
        require(ACTS[6] == 0x976EA74026E726554dB657fA54763abd0C3a0aa9, "acct6 mismatch");
        require(ACTS[7] == 0x14dC79964da2C08b23698B3D3cc7Ca32193d9955, "acct7 mismatch");
        require(ACTS[8] == 0x23618e81E3f5cdF7f54C3d65f7FBc0aBf5B21E8f, "acct8 mismatch");
        require(ACTS[9] == 0xa0Ee7A142d267C1f36714E4a8F75612F20a79720, "acct9 mismatch");

        HelperConfig cfg = new HelperConfig();
        address admin = cfg.getConfig().account; // should be ACTS[0] on anvil
        require(admin == ACTS[0], "HelperConfig.account is not anvil acct0");

        address nftAddr = DevOpsTools.get_most_recent_deployment("ArtSenseV2", block.chainid);
        ArtSenseV2 nft = ArtSenseV2(nftAddr);

        address usdcAddr = cfg.getConfig().paymentToken;
        USDCMock usdc = USDCMock(usdcAddr);

        console.log("==================================================");
        console.log("HAPPY PATH 1");
        console.log("ChainId:", block.chainid);
        console.log("Admin:", admin);
        console.log("Excluded:", ACTS[1]);
        console.log("NFT:", nftAddr);
        console.log("USDC:", usdcAddr);

        // ----------------------------
        // Admin setup
        // ----------------------------
        vm.startBroadcast(PKS[0]);

        nft.setMaxPerWallet(10);
        nft.setWalletLimitExcludedWallet(ACTS[1], true);

        nft.setBaseContractURI("ipfs://contract-uri");
        nft.setBaseTokenURIs("ipfs://base-token-uri/", "ipfs://final-token-uri/");

        // seed USDC to users (for onchain purchases/refunds)
        // 1,000,000 USDC each
        for (uint256 i = 0; i < 10; i++) {
            usdc.mint(ACTS[i], 1_000_000e6);
        }

        // admin approve USDC to contract (for deposits later)
        usdc.approve(nftAddr, type(uint256).max);

        // reserve owner mint (RESERVE_SUPPLY) -> admin
        uint256 reserveQty = nft.RESERVE_SUPPLY();
        nft.ownerMint(admin, reserveQty);

        vm.stopBroadcast();

        // everyone approve USDC to contract for purchase()
        for (uint256 i = 1; i < 10; i++) {
            vm.startBroadcast(PKS[i]);
            usdc.approve(nftAddr, type(uint256).max);
            vm.stopBroadcast();
        }

        // ----------------------------
        // Pre-sale / web2 mints (saleEnabled NOT required)
        // ----------------------------
        vm.startBroadcast(PKS[0]);

        // excluded gets 20 via web2 mint
        nft.purchaseForWeb2User(ACTS[1], 20);

        // next 4 users get 5 each: acct2..acct5
        nft.purchaseForWeb2User(ACTS[2], 5);
        nft.purchaseForWeb2User(ACTS[3], 5);
        nft.purchaseForWeb2User(ACTS[4], 5);
        nft.purchaseForWeb2User(ACTS[5], 5);

        // open sale
        nft.setSaleEnabled(true);

        vm.stopBroadcast();

        // ----------------------------
        // Onchain purchase: next 2 untouched users acct6, acct7 buy 5 each
        // ----------------------------
        vm.startBroadcast(PKS[6]);
        nft.purchase(5);
        vm.stopBroadcast();

        vm.startBroadcast(PKS[7]);
        nft.purchase(5);
        vm.stopBroadcast();

        // ----------------------------
        // Web2 purchase: next 2 users acct8, acct9 buy 5 each via admin
        // ----------------------------
        vm.startBroadcast(PKS[0]);
        nft.purchaseForWeb2User(ACTS[8], 5);
        nft.purchaseForWeb2User(ACTS[9], 5);
        vm.stopBroadcast();

        // ----------------------------
        // Ensure refund liquidity: admin deposits enough USDC for onchain refunds
        // ----------------------------
        vm.startBroadcast(PKS[0]);
        // deposit 200,000 USDC (plenty)
        nft.deposit(200_000e6);
        vm.stopBroadcast();

        // ----------------------------
        // Refunds: users 3,4,5,6 (acct2..acct5) refund 3 each
        // - acct2,acct3 => onchain refund
        // - acct4,acct5 => web2 refund (admin)
        // ----------------------------
        _refundThreeOnchain(nft, ACTS[2], PKS[2]);
        _refundThreeOnchain(nft, ACTS[3], PKS[3]);

        vm.startBroadcast(PKS[0]);
        _refundThreeWeb2(nft, ACTS[4]);
        _refundThreeWeb2(nft, ACTS[5]);
        vm.stopBroadcast();

        // ----------------------------
        // Everyone except owner & excluded (acct2..acct9) buys 2 each
        // alternating: one onchain, next web2
        // ----------------------------
        // Pairing:
        // acct2 onchain, acct3 web2, acct4 onchain, acct5 web2, acct6 onchain, acct7 web2, acct8 onchain, acct9 web2
        vm.startBroadcast(PKS[2]);
        nft.purchase(2);
        vm.stopBroadcast();

        vm.startBroadcast(PKS[0]);
        nft.purchaseForWeb2User(ACTS[3], 2);
        vm.stopBroadcast();

        vm.startBroadcast(PKS[4]);
        nft.purchase(2);
        vm.stopBroadcast();

        vm.startBroadcast(PKS[0]);
        nft.purchaseForWeb2User(ACTS[5], 2);
        vm.stopBroadcast();

        vm.startBroadcast(PKS[6]);
        nft.purchase(2);
        vm.stopBroadcast();

        vm.startBroadcast(PKS[0]);
        nft.purchaseForWeb2User(ACTS[7], 2);
        vm.stopBroadcast();

        vm.startBroadcast(PKS[8]);
        nft.purchase(2);
        vm.stopBroadcast();

        vm.startBroadcast(PKS[0]);
        nft.purchaseForWeb2User(ACTS[9], 2);
        vm.stopBroadcast();

        // ----------------------------
        // Excluded wallet buys ALL remaining tokens onchain
        // ----------------------------
        uint256 remaining = nft.MAX_SUPPLY() - nft.totalSupply();
        console.log("Remaining before excluded sweep:", remaining);

        uint256 chunk = 20;
        while (remaining > 0) {
            uint256 buyQty = remaining > chunk ? chunk : remaining;

            vm.startBroadcast(PKS[1]);
            nft.purchase(buyQty);
            vm.stopBroadcast();

            remaining = nft.MAX_SUPPLY() - nft.totalSupply();
        }

        console.log("FINAL totalSupply():", nft.totalSupply());
        console.log("FINAL publicMinted:", nft.publicMinted());
        console.log("FINAL reservedMinted:", nft.reservedMinted());
        console.log("saleEnabled:", nft.saleEnabled());
        console.log("==================================================");
    }

    function _refundThreeOnchain(ArtSenseV2 nft, address user, uint256 userPk) internal {
        uint256[] memory ids = nft.tokensOfOwner(user);
        require(ids.length >= 3, "user has <3 tokens");

        vm.startBroadcast(userPk);

        nft.approve(address(nft), ids[0]);
        nft.refund(ids[0]);

        nft.approve(address(nft), ids[1]);
        nft.refund(ids[1]);

        nft.approve(address(nft), ids[2]);
        nft.refund(ids[2]);

        vm.stopBroadcast();
    }

    function _refundThreeWeb2(ArtSenseV2 nft, address user) internal {
        uint256[] memory ids = nft.tokensOfOwner(user);
        require(ids.length >= 3, "user has <3 tokens");

        nft.refundForWeb2User(ids[0]);
        nft.refundForWeb2User(ids[1]);
        nft.refundForWeb2User(ids[2]);
    }
}
