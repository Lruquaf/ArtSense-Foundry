// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ArtSenseV3} from "./ArtSenseV3.sol";

/// @title ArtSenseFactory
/// @notice ArtSenseV3 koleksiyonlarını deploy eden Ownable factory (struct params içinde operators array).
contract ArtSenseFactory is Ownable {
    /*//////////////////////////////////////////////////////////////
                                EVENTS
    //////////////////////////////////////////////////////////////*/
    event ArtSenseCreated(address indexed artsense, string name, string symbol, address indexed deployer);

    /*//////////////////////////////////////////////////////////////
                                ERRORS
    //////////////////////////////////////////////////////////////*/
    error Factory__ZeroAddress();

    /*//////////////////////////////////////////////////////////////
                                TYPES
    //////////////////////////////////////////////////////////////*/
    /// @notice ArtSenseV3 constructor parametrelerinin tamamı (operators dahil).
    struct ArtSenseV3Params {
        // ERC721
        string name;
        string symbol;

        // Roles
        address multisigAdmin;
        address[] operators;

        // Payment / Supply
        address paymentToken;
        uint256 maxSupply;
        uint256 reserveSupply;
        uint256 publicSupply;

        // Timing / Refund
        uint256 dueDate;
        uint96 refundFeeBps;

        // Limits
        uint256 maxPerWallet;

        // Tranches
        uint256 preSaleQty;
        uint256 openSaleQty;
        uint256 preSalePrice;
        uint256 openSalePrice;
    }

    struct ArtSenseInfo {
        address artsense;
        string name;
        string symbol;
        uint64 deployedAt;
    }

    ArtSenseInfo[] private _all;

    /// @dev indexOf[artsense] = index+1 (0 => yok)
    mapping(address => uint256) public indexOf;

    /*//////////////////////////////////////////////////////////////
                                CONSTRUCTOR
    //////////////////////////////////////////////////////////////*/
    constructor(address initialOwner) Ownable(initialOwner) {
        if (initialOwner == address(0)) revert Factory__ZeroAddress();
    }

    /*//////////////////////////////////////////////////////////////
                                VIEW
    //////////////////////////////////////////////////////////////*/
    function count() external view returns (uint256) {
        return _all.length;
    }

    function getAllArtSense() external view returns (ArtSenseInfo[] memory) {
        return _all;
    }

    function getByIndex(uint256 i) external view returns (ArtSenseInfo memory) {
        return _all[i];
    }

    function isDeployed(address artsense) public view returns (bool) {
        return indexOf[artsense] != 0;
    }

    /*//////////////////////////////////////////////////////////////
                                DEPLOY
    //////////////////////////////////////////////////////////////*/
    /// @notice Yeni bir ArtSenseV3 deploy eder.
    /// @dev onlyOwner: üretimi factory owner ile sınırlar.
    function createArtSense(ArtSenseV3Params calldata p) external onlyOwner returns (address artsense) {
        if (p.multisigAdmin == address(0)) revert Factory__ZeroAddress();
        if (p.paymentToken == address(0)) revert Factory__ZeroAddress();

        artsense = _deploy(p);
        _register(artsense, p.name, p.symbol);
    }

    function _deploy(ArtSenseV3Params calldata p) internal returns (address artsense) {
        address[] memory ops = p.operators; // calldata->memory
        ArtSenseV3 instance = new ArtSenseV3(
            p.name,
            p.symbol,
            p.multisigAdmin,
            ops,
            p.paymentToken,
            p.maxSupply,
            p.reserveSupply,
            p.publicSupply,
            p.dueDate,
            p.refundFeeBps,
            p.maxPerWallet,
            p.preSaleQty,
            p.openSaleQty,
            p.preSalePrice,
            p.openSalePrice
        );
        artsense = address(instance);
    }

    /*//////////////////////////////////////////////////////////////
                                INTERNAL
    //////////////////////////////////////////////////////////////*/
    function _register(address artsense, string calldata name_, string calldata symbol_) internal {
        if (artsense == address(0)) revert Factory__ZeroAddress();

        _all.push(ArtSenseInfo({artsense: artsense, name: name_, symbol: symbol_, deployedAt: uint64(block.timestamp)}));

        indexOf[artsense] = _all.length; // index + 1

        emit ArtSenseCreated(artsense, name_, symbol_, msg.sender);
    }
}
