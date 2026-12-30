// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";

contract WalletCheck1155 is ERC1155 {
    constructor(address recipient) ERC1155("data:application/json,%7B%22name%22%3A%22Ugly%20Wallet%20Test%20Edition%22%7D") {
        _mint(recipient, 1, 3, "");
    }
}

contract WalletCheck is ERC721 {
    constructor() ERC721("Ugly Wallet Test", "UGTEST") {
        require(block.chainid == 11155111, "Sepolia only");
        _mint(msg.sender, 1);
        new WalletCheck1155(msg.sender);
    }

    function tokenURI(uint256 id) public view override returns (string memory) {
        _requireOwned(id);
        return "data:application/json,%7B%22name%22%3A%22Ugly%20Wallet%20Test%20Original%22%7D";
    }
}
