// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {DevOpsTools} from "lib/foundry-devops/src/DevOpsTools.sol";

import {ArtSenseV2} from "../../src/ArtSenseV2Optimized.sol";

interface IERC20 {
    function balanceOf(address who) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
    function decimals() external view returns (uint8);
    function symbol() external view returns (string memory);
}

contract Status is Script {
    function run() external view {
        address nftAddr = DevOpsTools.get_most_recent_deployment("ArtSenseV2", block.chainid);
        ArtSenseV2 nft = ArtSenseV2(nftAddr);

        address owner = nft.owner();
        address token = address(nft.paymentToken());

        console.log("==================================================");
        console.log("ARTSENSEV2 STATUS SNAPSHOT");
        console.log("ChainId:", block.chainid);
        console.log("NFT:", nftAddr);
        console.log("Owner:", owner);
        console.log("PaymentToken:", token);

        // Token meta (best-effort)
        _logTokenMeta(token);

        console.log("--------------------------------------------------");
        console.log("SUPPLY / CAPS");
        console.log("MAX_SUPPLY:", nft.MAX_SUPPLY());
        console.log("RESERVE_SUPPLY:", nft.RESERVE_SUPPLY());
        console.log("PUBLIC_SUPPLY:", nft.PUBLIC_SUPPLY());
        console.log("totalSupply():", nft.totalSupply());
        console.log("publicMinted:", nft.publicMinted());
        console.log("reservedMinted:", nft.reservedMinted());

        console.log("--------------------------------------------------");
        console.log("SALE / TRANCHE");
        console.log("saleEnabled:", nft.saleEnabled());
        console.log("preSaleQuantity:", nft.preSaleQuantity());
        console.log("openSaleQuantity:", nft.openSaleQuantity());
        console.log("preSalePrice:", nft.preSalePrice());
        console.log("openSalePrice:", nft.openSalePrice());

        // currentPrice() external view
        try nft.currentPrice() returns (uint256 cp) {
            console.log("currentPrice():", cp);
        } catch {
            console.log("currentPrice(): <revert>");
        }

        console.log("--------------------------------------------------");
        console.log("REFUND / DUE DATE");
        console.log("dueDate:", nft.dueDate());
        console.log("refundFeeBps:", uint256(nft.refundFeeBps()));
        console.log("auctionProceedsPerToken:", nft.auctionProceedsPerToken());

        console.log("--------------------------------------------------");
        console.log("WALLET LIMIT");
        console.log("maxPerWallet:", nft.maxPerWallet());

        // Optional: check excluded mapping for WHO / EXCLUDED_CHECK
        address who = _envOrZeroAddress("WHO");
        if (who != address(0)) {
            bool ex = nft.walletLimitExcludedAddresses(who);
            console.log("WHO:", who);
            console.log("WHO excluded?:", ex);

            try nft.tokensOfOwner(who) returns (uint256[] memory ids) {
                console.log("tokensOfOwner(WHO) len:", ids.length);
                for (uint256 i = 0; i < ids.length; i++) {
                    console.log("  tokenId:", ids[i]);
                }
            } catch {
                console.log("tokensOfOwner(WHO): <revert>");
            }
        }

        console.log("--------------------------------------------------");
        console.log("URIs");
        try nft.contractURI() returns (string memory cUri) {
            console.log("contractURI():", cUri);
        } catch {
            console.log("contractURI(): <revert>");
        }

        // Optional: dump tokenURIs for first N tokens (default 0)
        uint256 maxTokenUri = _envOrUint("MAX_TOKEN_URI", 0);
        if (maxTokenUri > 0) {
            console.log("tokenURI dump [0..MAX_TOKEN_URI-1]");
            uint256 ts = nft.totalSupply();
            uint256 limit = maxTokenUri < ts ? maxTokenUri : ts;

            for (uint256 tid = 0; tid < limit; tid++) {
                // tokenInfo
                (uint256 salePrice, bool proceedStatus) = nft.tokenInfo(tid);
                console.log(" tokenId:", tid);
                console.log("   salePrice:", salePrice);
                console.log("   proceedStatus:", proceedStatus);

                try nft.tokenURI(tid) returns (string memory tUri) {
                    console.log("   tokenURI:", tUri);
                } catch {
                    console.log("   tokenURI: <revert (nonexistent?)>");
                }
            }
        }

        console.log("--------------------------------------------------");
        console.log("REFUNDED TOKENS (inventory)");
        try nft.getRefundedTokens() returns (uint256[] memory r) {
            console.log("getRefundedTokens len:", r.length);
            for (uint256 i = 0; i < r.length; i++) {
                console.log("  refunded tokenId:", r[i]);
            }
        } catch {
            console.log("getRefundedTokens(): <revert>");
        }

        console.log("--------------------------------------------------");
        console.log("USDC BALANCES");
        uint256 ownerUSDC = IERC20(token).balanceOf(owner);
        uint256 contractUSDC = IERC20(token).balanceOf(nftAddr);
        uint256 allowance = IERC20(token).allowance(owner, nftAddr);
        console.log("owner token balance:", ownerUSDC);
        console.log("contract token balance:", contractUSDC);
        console.log("owner->contract allowance:", allowance);

        console.log("--------------------------------------------------");
        console.log("OPTIONAL: ALL OWNERS DUMP");
        bool printOwners = _envOrBool("PRINT_OWNERS", false);
        if (printOwners) {
            try nft.getAllOwners() returns (address[] memory owners) {
                console.log("getAllOwners len:", owners.length);
                for (uint256 i = 0; i < owners.length; i++) {
                    console.log("  tokenId:", i);
                    console.log("   owner:", owners[i]);
                }
            } catch {
                console.log("getAllOwners(): <revert>");
            }
        }

        console.log("==================================================");
    }

    // ---------------- helpers ----------------

    function _logTokenMeta(address token) internal view {
        try IERC20(token).symbol() returns (string memory sym) {
            console.log("Token symbol:", sym);
        } catch {}
        try IERC20(token).decimals() returns (uint8 dec) {
            console.log("Token decimals():", uint256(dec));
        } catch {}
        // Contract already stores paymentTokenDecimals; also print it:
        // (we'll read it from nft in main if you want, but token.decimals() is enough)
    }

    function _envOrZeroAddress(string memory key) internal view returns (address) {
        // vm.envAddress reverts if missing; so use envOr by try/catch (ffi not needed)
        // Unfortunately Script has no "envOrAddress" in older forge-std versions.
        // We'll use envBytes + decode trick.
        try vm.envAddress(key) returns (address a) {
            return a;
        } catch {
            return address(0);
        }
    }

    function _envOrUint(string memory key, uint256 fallbackNum) internal view returns (uint256) {
        try vm.envUint(key) returns (uint256 v) {
            return v;
        } catch {
            return fallbackNum;
        }
    }

    function _envOrBool(string memory key, bool fallbackNum) internal view returns (bool) {
        try vm.envBool(key) returns (bool v) {
            return v;
        } catch {
            return fallbackNum;
        }
    }
}
