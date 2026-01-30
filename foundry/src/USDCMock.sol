// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title MockUSDC
 * @dev Simple ERC20 token intended for local tests. Uses 6 decimals like USDC.
 * - Owner can mint arbitrary amounts via `mint`
 * - Public `faucet` available for quick local testing (per-call cap)
 */
contract USDCMock is ERC20, Ownable {
    uint8 private constant DECIMALS = 6;
    uint256 private constant FAUCET_CAP = 1_000_000 * 10 ** DECIMALS; // 1,000,000 tokens per faucet call

    constructor(string memory name_, string memory symbol_, uint256 initialSupply_)
        ERC20(name_, symbol_)
        Ownable(msg.sender)
    {
        if (initialSupply_ > 0) {
            _mint(_msgSender(), initialSupply_);
        }
    }

    /// @notice Return token decimals (overrides ERC20 default of 18)
    function decimals() public pure override returns (uint8) {
        return DECIMALS;
    }

    /// @notice Owner-only mint for tests and deployment setup
    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }

    /// @notice Simple faucet for local tests (caps each call)
    function faucet(uint256 amount) external {
        require(amount > 0, "amount=0");
        require(amount <= FAUCET_CAP, "faucet: amount too high");
        _mint(_msgSender(), amount);
    }
}
