// SPDX-License-Identifier: MIT

pragma solidity ^0.8.20;

import {Test, console} from "forge-std/Test.sol";
import {StdInvariant} from "forge-std/StdInvariant.sol";
import {ArtSense} from "../../src/ArtSense.sol";
import {DeployArtSenseV1} from "../../script/DeployArtSenseV1.s.sol";
import {Handler} from "./Handler.t.sol";

contract Invariant is StdInvariant, Test {
    Handler handler;
    DeployArtSenseV1 deploy;
    ArtSense nft;

    address owner;
    address[] public userAddresses;

    function setUp() public {
        deploy = new DeployArtSenseV1();
        nft = deploy.runInvariant();
        owner = nft.owner();

        for (uint256 i = 0; i < 30; i++) {
            address user = makeAddr(string.concat("user_", vm.toString(i)));
            userAddresses.push(user);
        }

        console.log("NEDEN DURDUK?");

        handler = new Handler(nft, userAddresses);
        bytes4[] memory selectors = new bytes4[](2);
        selectors[0] = handler.mintForWeb2.selector;
        selectors[1] = handler.refundForWeb2.selector;
        targetSelector(FuzzSelector({addr: address(handler), selectors: selectors}));
        targetContract(address(handler));

        console.log("OWNER: ", nft.owner());

        vm.startPrank(owner);
        nft.ownerMint(owner, nft.RESERVE_SUPPLY());
        vm.stopPrank();
    }

    function invariant_refundPurchaseProcessWorksCorrectly() public view {
        assertEq(handler.actualTotalSupply(), handler.expectedTotalSupply());
        assertEq(handler.actualPublicMinted(), handler.expectedPublicMinted());
        assertEq(handler.actualRefundedTokens(), handler.expectedRefundedTokens());
    }
}
