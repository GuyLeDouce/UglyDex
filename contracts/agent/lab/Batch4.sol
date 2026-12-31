// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;
import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

// Local race fixture. Each fresh instance represents one independent drop.
contract Batch4 is ERC721 {
    bytes32 public merkleRoot;
    uint256 public maxSupply;
    uint256 public maxPerWallet;
    uint256 public opens;
    uint256 public minted;
    uint256 public constant allowlistPrice = 0;
    mapping(address => uint256) public mintedBy;
    mapping(address => bool) public isAllowlisted;

    constructor(address agent, address rival, uint256 supply, uint256 limit, uint256 start)
        ERC721("Batch 4", "B4") {
        require(block.chainid == 11155111 && agent != rival);
        maxSupply = supply;
        maxPerWallet = limit;
        opens = start;
        isAllowlisted[agent] = isAllowlisted[rival] = true;
        bytes32 a = keccak256(abi.encodePacked(agent));
        bytes32 b = keccak256(abi.encodePacked(rival));
        merkleRoot = a < b ? keccak256(abi.encodePacked(a,b)) : keccak256(abi.encodePacked(b,a));
    }

    function allowlistMint(uint256 quantity, bytes32[] calldata proof) external {
        require(block.timestamp >= opens && block.timestamp < opens + 300, "Window");
        require(MerkleProof.verifyCalldata(proof, merkleRoot, keccak256(abi.encodePacked(msg.sender))), "Proof");
        require(quantity > 0 && mintedBy[msg.sender] + quantity <= maxPerWallet, "Limit");
        require(minted + quantity <= maxSupply, "Supply");
        mintedBy[msg.sender] += quantity;
        for (uint256 i; i < quantity; i++) _mint(msg.sender, ++minted);
    }
}
