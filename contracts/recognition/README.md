# Squigs Recognition Cards

One transferable ERC-1155 token ID represents one edition. The contract directly mints one copy to each approved address. It accepts no payments, requires no token approvals from recipients, has no proxy or metadata edit path and has no public mint function.

## Build and test

From this directory with Node 22.12 or Node 24, run the following.

```sh
npm ci --ignore-scripts
npm test
npm run verify:input
```

The test rebuilds the artifact and checks for differences. It then runs an offline EthereumJS VM simulation using the Osaka rules with generated test identities. The 788-recipient case checks the emitted mints, final balances, supply and full masks. These tests cover the bytecode and sample receiver behavior. They do not validate a live snapshot, predict every smart wallet’s behavior, or constitute an independent audit.

The last command writes a self-contained Solidity standard JSON input for source verification and confirms that it reproduces the deployment bytecode. Select Solidity 0.8.39+commit.ce47f2c8, contract SquigsRecognition.sol:SquigsRecognition, no constructor arguments. The checked-in SquigsRecognition.json contains the ABI, deployment bytecode, runtime bytecode and runtime hash. After any deliberate source change, run `npm run build`, review the diff and retest before using the new artifact.

## Ownership and snapshot

- Deploy directly from the intended owner wallet. The constructor sets the caller as owner. Using a deployment factory would make the factory the owner.
- Check that the deployed code matches the artifact and that `owner()` returns the expected address. The owner controls registration and delivery. Moving ownership requires the new owner to accept. Renouncing ownership permanently disables further registration and delivery, including unfinished batches.
- Edition 1 can only be registered from midnight in Toronto on January 1, 2027 (05:00 UTC). It can be deployed earlier. The intended snapshot includes the last finalized Ethereum block strictly before that instant. Other IDs have no date gate.
- The owner is responsible for source collection, snapshot block, exclusions, deduplication, metadata and pinning. The contract verifies commitments, and does not query the underlying collection. Retain the reviewed manifest including the exact addresses in order, snapshot block and block hash, final URI and token ID. The addresses cannot be recovered from unserved commitments alone.
- Confirm public access to the metadata and both media URLs before registration. Neither the registered URI nor recipients can be changed for an ID. Changing content at a mutable web URL would still change what collectors see.

## Delivery and recovery

1. Split the ordered list into groups of exactly 100 addresses except the final group, which may be smaller. Each commitment is `keccak256(abi.encode(address[]))`, using dynamic-array ABI encoding including its offset. Use a positive token ID, the complete metadata URI, the exact address count as cap and the ordered commitment list in `register`.
2. Verify `uri`, `cap`, `batchCount` and each `batchHash` on chain against the manifest. Simulate before submitting each batch. For a fresh batch, call `distribute(id, index, recipients)`. Indexing starts at zero.
3. A failed call rolls back all its mints. If a receiver cannot accept ERC-1155s, call `distributeSubset(id, index, recipients, mask)` with the **entire** original array and only the desired undelivered bits. Bit zero selects the first address, bit one the second, and so on. For example, mask 5 selects the first and third addresses. Unsupported addresses remain reserved for a later retry and can never be replaced.
4. Check `batchMask` again after each confirmed transaction. A full group has mask `(1n << BigInt(recipients.length)) - 1n`. Never resubmit a completed position. If a wallet transfers its copy later, `issued` remains true. Secondary transfers can give someone multiple copies. No recipient can receive two initial mints of the same ID.
5. Reconcile `totalSupply` against `cap` and the on-chain masks. Count only confirmed, delivered positions. The zero address, 0x000000000000000000000000000000000000dEaD, and the card contract itself are never valid mint recipients.

[ERC-1155 specification](https://eips.ethereum.org/EIPS/eip-1155) · [OpenZeppelin ERC-1155](https://docs.openzeppelin.com/contracts/5.x/api/token/erc1155) · [OpenZeppelin ownership](https://docs.openzeppelin.com/contracts/5.x/api/access)
