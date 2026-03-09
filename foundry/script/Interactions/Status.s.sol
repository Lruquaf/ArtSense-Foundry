// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {DevOpsTools} from "lib/foundry-devops/src/DevOpsTools.sol";

import {ArtSenseV3} from "../../src/ArtSenseV3.sol";

interface IERC20Meta {
    function balanceOf(address who) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
    function decimals() external view returns (uint8);
    function symbol() external view returns (string memory);
}

// AccessControlEnumerable-compatible minimal interface (best-effort)
interface IAccessControlEnumerableLike {
    function DEFAULT_ADMIN_ROLE() external view returns (bytes32);
    function getRoleMember(bytes32 role, uint256 index) external view returns (address);
    function getRoleMemberCount(bytes32 role) external view returns (uint256);
}

contract Status is Script {
    function run() external view {
        address nftAddr = DevOpsTools.get_most_recent_deployment("ArtSenseV3", block.chainid);
        ArtSenseV3 nft = ArtSenseV3(nftAddr);

        address admin = _readDefaultAdminBestEffort(nftAddr);

        // Payment token (assumption: V3 returns address)
        address token = address(nft.paymentToken());

        console.log("==================================================");
        console.log("ARTSENSEV3 STATUS SNAPSHOT");
        console.log("ChainId:", block.chainid);
        console.log("NFT:", nftAddr);
        console.log("DEFAULT_ADMIN (best-effort):", admin);
        console.log("PaymentToken:", token);

        _logTokenMeta(token);

        console.log("--------------------------------------------------");
        console.log("SUPPLY / CAPS");
        // These exist in your V3? keep best-effort to avoid compile errors if some are missing.
        try nft.MAX_SUPPLY() returns (uint256 v) {
            console.log("MAX_SUPPLY:", v);
        } catch {}
        try nft.RESERVE_SUPPLY() returns (uint256 v) {
            console.log("RESERVE_SUPPLY:", v);
        } catch {}
        try nft.PUBLIC_SUPPLY() returns (uint256 v) {
            console.log("PUBLIC_SUPPLY:", v);
        } catch {}
        console.log("totalSupply():", nft.totalSupply());
        try nft.publicMinted() returns (uint256 v) {
            console.log("publicMinted:", v);
        } catch {}
        try nft.reservedMinted() returns (uint256 v) {
            console.log("reservedMinted:", v);
        } catch {}

        console.log("--------------------------------------------------");
        console.log("SALE / TRANCHE");
        try nft.saleEnabled() returns (bool v) {
            console.log("saleEnabled:", v);
        } catch {}
        try nft.preSaleQuantity() returns (uint256 v) {
            console.log("preSaleQuantity:", v);
        } catch {}
        try nft.openSaleQuantity() returns (uint256 v) {
            console.log("openSaleQuantity:", v);
        } catch {}
        try nft.preSalePrice() returns (uint256 v) {
            console.log("preSalePrice:", v);
        } catch {}
        try nft.openSalePrice() returns (uint256 v) {
            console.log("openSalePrice:", v);
        } catch {}

        try nft.currentPrice() returns (uint256 cp) {
            console.log("currentPrice():", cp);
        } catch {
            console.log("currentPrice(): <revert>");
        }

        console.log("--------------------------------------------------");
        console.log("REFUND / DUE DATE");
        try nft.dueDate() returns (uint256 v) {
            console.log("dueDate:", v);
        } catch {}
        try nft.refundFeeBps() returns (uint96 v) {
            console.log("refundFeeBps:", uint256(v));
        } catch {}
        try nft.auctionProceedsPerToken() returns (uint256 v) {
            console.log("auctionProceedsPerToken:", v);
        } catch {}

        console.log("--------------------------------------------------");
        console.log("WALLET LIMIT");
        try nft.maxPerWallet() returns (uint256 v) {
            console.log("maxPerWallet:", v);
        } catch {}

        // Optional: check excluded for WHO
        address who = _envOrZeroAddress("WHO");
        if (who != address(0)) {
            bool ex = nft.isWalletLimitExcluded(who);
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

        // Optional: dump excluded array
        bool printExcluded = _envOrBool("PRINT_EXCLUDED", false);
        if (printExcluded) {
            console.log("--------------------------------------------------");
            console.log("WALLET LIMIT EXCLUDED LIST");
            try nft.getWalletLimitExcludedAddresses() returns (address[] memory wallets) {
                console.log("excluded len:", wallets.length);
                for (uint256 i = 0; i < wallets.length; i++) {
                    console.log("  excluded:", wallets[i]);
                }
            } catch {
                console.log("getWalletLimitExcludedAddresses(): <revert>");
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
                try nft.getTokenDetails(tid) returns (uint256 salePrice, bool proceedStatus, string memory, address) {
                    console.log(" tokenId:", tid);
                    console.log("   salePrice:", salePrice);
                    console.log("   proceedStatus:", proceedStatus);
                } catch {
                    console.log(" tokenId:", tid);
                    console.log("   getTokenDetails: <revert>");
                }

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
        console.log("TOKEN BALANCES");
        // "admin" unknown olabilir; o yüzden token balance kısmını admin varsa basıyoruz
        uint256 contractBal = IERC20Meta(token).balanceOf(nftAddr);
        console.log("contract token balance:", contractBal);

        if (admin != address(0)) {
            uint256 adminBal = IERC20Meta(token).balanceOf(admin);
            console.log("admin token balance:", adminBal);

            try IERC20Meta(token).allowance(admin, nftAddr) returns (uint256 a) {
                console.log("admin->contract allowance:", a);
            } catch {
                console.log("admin->contract allowance: <revert>");
            }
        } else {
            console.log("admin token balance: <unknown (no enumerable admin)>");
        }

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

    function _readDefaultAdminBestEffort(address nftAddr) internal view returns (address) {
        // If contract is AccessControlEnumerable: read member 0 of DEFAULT_ADMIN_ROLE
        try IAccessControlEnumerableLike(nftAddr).DEFAULT_ADMIN_ROLE() returns (bytes32 role) {
            try IAccessControlEnumerableLike(nftAddr).getRoleMemberCount(role) returns (uint256 c) {
                if (c > 0) {
                    try IAccessControlEnumerableLike(nftAddr).getRoleMember(role, 0) returns (address a) {
                        return a;
                    } catch {}
                }
            } catch {}
        } catch {}
        return address(0);
    }

    function _logTokenMeta(address token) internal view {
        try IERC20Meta(token).symbol() returns (string memory sym) {
            console.log("Token symbol:", sym);
        } catch {}
        try IERC20Meta(token).decimals() returns (uint8 dec) {
            console.log("Token decimals():", uint256(dec));
        } catch {}
    }

    function _envOrZeroAddress(string memory key) internal view returns (address) {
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
