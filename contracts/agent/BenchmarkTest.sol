// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

/// Direct ERC-721 fixture. Both paths are free and restricted to the deploying tester.
contract BenchmarkTest is ERC721 {
    address public creator;
    bytes32 public merkleRoot;
    uint256 public minted;

    constructor() ERC721("Ugly Agent Benchmark", "BENCH") {
        require(block.chainid == 11155111);
        creator = msg.sender;
        bytes32 a = keccak256(abi.encodePacked(msg.sender));
        bytes32 b = bytes32(uint256(1));
        merkleRoot = keccak256(abi.encodePacked(b, a));
    }

    function mint(uint256 quantity) public {
        require(msg.sender == creator && quantity > 0 && quantity <= 3 && minted + quantity <= 64);
        for (uint256 i; i < quantity; i++) _mint(msg.sender, ++minted);
    }

    function allowlistMint(uint256 quantity, bytes32[] calldata proof) external {
        require(MerkleProof.verifyCalldata(proof, merkleRoot, keccak256(abi.encodePacked(msg.sender))));
        mint(quantity);
    }
}
