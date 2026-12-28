// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {ERC1155} from "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @notice One transferable ERC-1155 token ID per recognition card.
/// @dev The owner commits an off-chain holder snapshot once for each ID.
/// The contract verifies delivery against that commitment, not ownership of the original NFT.
contract SquigsRecognition is ERC1155, Ownable2Step, ReentrancyGuard {
    string public constant name = "Squigs Recognition Cards";
    string public constant symbol = "UGLY";
    uint256 public constant BATCH_SIZE = 100;
    uint256 public constant CLASS_2026_CUTOFF = 1798779600; // 2027-01-01 00:00 in Toronto

    mapping(uint256 id => string) private _uris;
    mapping(uint256 id => uint256) public cap;
    mapping(uint256 id => uint256) public totalSupply;
    mapping(uint256 id => mapping(address recipient => bool)) public issued;
    mapping(uint256 id => uint256) public batchCount;
    mapping(uint256 id => mapping(uint256 index => bytes32)) public batchHash;
    mapping(uint256 id => mapping(uint256 index => uint256)) public batchMask;

    event CardRegistered(uint256 indexed id, uint256 cap, bytes32[] hashes);
    event BatchDelivered(uint256 indexed id, uint256 indexed index, uint256 mask);

    error InvalidCard();
    error SnapshotNotClosed(uint256 cutoff);
    error AlreadyRegistered(uint256 id);
    error InvalidBatch(uint256 id, uint256 index);
    error InvalidSelection(uint256 mask);
    error AlreadyDelivered(uint256 overlap);
    error InvalidRecipient(address recipient);
    error AlreadyIssued(uint256 id, address recipient);

    constructor() ERC1155("") Ownable(msg.sender) {}

    function uri(uint256 id) public view override returns (string memory) {
        return _uris[id];
    }

    /// @notice Commit immutable metadata and batches, each keccak256(abi.encode(address[])).
    /// @dev The last batch may be shorter. The cap fixes the exact length of every batch.
    function register(uint256 id, string calldata uri_, uint256 cap_, bytes32[] calldata hashes)
        external onlyOwner nonReentrant
    {
        if (id == 1 && block.timestamp < CLASS_2026_CUTOFF) revert SnapshotNotClosed(CLASS_2026_CUTOFF);
        if (cap[id] != 0) revert AlreadyRegistered(id);
        if (id == 0 || bytes(uri_).length == 0 || cap_ == 0 || hashes.length != (cap_ - 1) / BATCH_SIZE + 1) {
            revert InvalidCard();
        }
        _uris[id] = uri_;
        cap[id] = cap_;
        batchCount[id] = hashes.length;
        for (uint256 i; i < hashes.length; ++i) {
            if (hashes[i] == bytes32(0)) revert InvalidBatch(id, i);
            batchHash[id][i] = hashes[i];
        }
        emit URI(uri_, id);
        emit CardRegistered(id, cap_, hashes);
    }

    /// @notice Safely mint one copy to every address in an untouched batch.
    function distribute(uint256 id, uint256 index, address[] calldata recipients)
        external onlyOwner nonReentrant
    {
        if (recipients.length > BATCH_SIZE) revert InvalidBatch(id, index);
        _deliver(id, index, recipients, (uint256(1) << recipients.length) - 1);
    }

    /// @notice Isolate unsupported recipients or finish a partial batch without changing the list.
    /// @dev Pass the entire original batch. Set bit i to deliver to recipients[i].
    function distributeSubset(uint256 id, uint256 index, address[] calldata recipients, uint256 mask)
        external onlyOwner nonReentrant
    {
        _deliver(id, index, recipients, mask);
    }

    function _deliver(uint256 id, uint256 index, address[] calldata recipients, uint256 mask) private {
        if (index >= batchCount[id]) revert InvalidBatch(id, index);
        uint256 remainingSlots = cap[id] - index * BATCH_SIZE;
        uint256 length = remainingSlots < BATCH_SIZE ? remainingSlots : BATCH_SIZE;
        if (recipients.length != length || keccak256(abi.encode(recipients)) != batchHash[id][index]) {
            revert InvalidBatch(id, index);
        }
        if (mask == 0 || mask >> length != 0) revert InvalidSelection(mask);
        uint256 delivered = batchMask[id][index];
        if (delivered & mask != 0) revert AlreadyDelivered(delivered & mask);
        batchMask[id][index] = delivered | mask;

        // There are exactly cap[id] distinct slots, and each slot can be selected only once.
        // A rejected ERC-1155 callback rolls back the entire call, including the mask.
        for (uint256 i; i < length; ++i) {
            if ((mask & (uint256(1) << i)) == 0) continue;
            address recipient = recipients[i];
            if (recipient == address(0) || recipient == address(0xdead) || recipient == address(this)) {
                revert InvalidRecipient(recipient);
            }
            if (issued[id][recipient]) revert AlreadyIssued(id, recipient);
            issued[id][recipient] = true;
            ++totalSupply[id];
            _mint(recipient, id, 1, "");
        }
        emit BatchDelivered(id, index, mask);
    }
}
