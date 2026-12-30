// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

/// Sepolia-only test fixture. Only the deploying tester can change the roster or terms.
contract RaceTest is ERC721 {
    address public creator;
    uint256 public constant maxSupply = 3;
    uint256 public constant maxPerWallet = 1;
    mapping(address => bool) public tester;
    mapping(address => uint256) public mintedBy;
    uint256 public price;
    uint256 public opens;
    uint256 public minted;
    bytes32 public merkleRoot;

    constructor() ERC721("Ugly Agent Sprint", "RACE") {
        require(block.chainid == 11155111);
        creator = msg.sender;
        tester[msg.sender] = true;
        merkleRoot = keccak256(abi.encodePacked(msg.sender));
    }

    function configure(address[] calldata roster, uint256 fee, uint256 start, bytes32 root) external {
        require(msg.sender == creator && fee <= 0.0001 ether);
        for (uint256 i; i < roster.length; i++) tester[roster[i]] = true;
        price = fee;
        opens = start;
        merkleRoot = root;
    }

    function mint(uint256 quantity) public payable {
        require(tester[msg.sender] && quantity == 1 && mintedBy[msg.sender] == 0);
        require(block.timestamp >= opens && minted < maxSupply && msg.value == price);
        mintedBy[msg.sender] = 1;
        _mint(msg.sender, ++minted);
        if (msg.value > 0) payable(creator).transfer(msg.value);
    }

    function allowlistMint(uint256 quantity, bytes32[] calldata proof) external payable {
        require(MerkleProof.verifyCalldata(proof, merkleRoot, keccak256(abi.encodePacked(msg.sender))));
        mint(quantity);
    }
}
