// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";

/// Isolated Sepolia rehearsal. No admin transfer or spending permissions.
contract UglyAgentDrop is ERC721 {
    address public creator;
    uint256 public opens;
    uint256 public closes;
    uint256 public minted;
    uint256 public constant SUPPLY = 24;
    uint256 public constant PRICE = 0.0001 ether;
    mapping(bytes32 => bool) public used;

    constructor() ERC721("Ugly Agent Field Test", "UGLYTEST") {
        require(block.chainid == 11155111, "Only Sepolia");
        creator = msg.sender;
        opens = block.timestamp + 60;
        closes = opens + 30 days;
    }

    function mint(uint256 quantity, uint256 starts, uint256 expires, bytes32 order) external payable {
        require(block.chainid == 11155111 && msg.sender == creator, "Not on list");
        require(block.timestamp >= opens && block.timestamp >= starts, "Too early");
        require(block.timestamp < closes && block.timestamp < expires, "Closed");
        require(expires > starts && expires-starts <= 1 hours, "Bad window");
        require(!used[order] && quantity > 0 && quantity <= 3, "Invalid order");
        require(minted + quantity <= SUPPLY, "Sold out");
        require(msg.value == PRICE * quantity, "Price mismatch");
        used[order] = true;
        for (uint256 i; i < quantity; ++i) _mint(msg.sender, ++minted);
        // Return the test payment to the buyer. Only gas is spent.
        (bool ok,) = payable(msg.sender).call{value:msg.value}("");
        require(ok, "Refund failed");
    }

    function tokenURI(uint256 id) public view override returns (string memory) {
        _requireOwned(id);
        return "data:application/json,%7B%22name%22%3A%22Ugly%20Agent%20Field%20Test%22%7D";
    }
}
