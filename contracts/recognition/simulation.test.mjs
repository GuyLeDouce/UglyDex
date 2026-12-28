import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createVM, runTx } from "@ethereumjs/vm";
import { createBlock } from "@ethereumjs/block";
import { Common, Mainnet, Hardfork } from "@ethereumjs/common";
import { createAccount, createAddressFromPrivateKey, hexToBytes } from "@ethereumjs/util";
import { createLegacyTx } from "@ethereumjs/tx";
import { AbiCoder, Interface, ZeroAddress, ZeroHash, getAddress, hexlify, keccak256, randomBytes, toUtf8Bytes } from "ethers";
import solc from "solc";

const artifact = JSON.parse(readFileSync(new URL("./SquigsRecognition.json", import.meta.url)));
const iface = new Interface(artifact.abi);
const cutoff = BigInt(Date.parse("2027-01-01T05:00:00Z") / 1000);
const uri = "ipfs://bafybeigm3wnh6yiuh24hozvmiwz5msqpbqtxk6xqmyrj6lhdqgqat5xpqu/metadata.json";
const abi = AbiCoder.defaultAbiCoder();
const commitment = list => keccak256(abi.encode(["address[]"], [list]));
const makeList = size => Array.from({ length: size }, (_, i) =>
  getAddress("0x" + keccak256(toUtf8Bytes("local-squig-" + i)).slice(26))
);
const mask = n => (1n << BigInt(n)) - 1n;
const dummy = () => {
  const key = randomBytes(32);
  return { key, address: createAddressFromPrivateKey(key), nonce: 0n };
};

// Runs solely in memory, with fresh ephemeral signers and synthetic owners.
async function environment() {
  const common = new Common({ chain: Mainnet, hardfork: Hardfork.Osaka });
  const vm = await createVM({ common });
  const admin = dummy(), collector = dummy();
  const ownerAddress = getAddress(admin.address.toString());
  const secondAddress = getAddress(collector.address.toString());
  for (const { address } of [admin, collector]) {
    await vm.stateManager.putAccount(address, createAccount({ balance: 10n ** 21n }));
  }
  const send = async (to, data, who = admin, timestamp = cutoff) => {
    const block = createBlock({ header: {
      number: 26750000n, timestamp, gasLimit: 60000000n, baseFeePerGas: 50000000n,
    } }, { common });
    const tx = createLegacyTx({
      nonce: who.nonce++, gasPrice: 1000000000n, gasLimit: 15000000n, to, data: hexToBytes(data),
    }, { common }).sign(who.key);
    return runTx(vm, { block, tx });
  };
  const creation = await send(undefined, artifact.bytecode, admin, cutoff - 3600n);
  assert.equal(creation.execResult.exceptionError, undefined);
  const contract = creation.createdAddress;
  assert.equal(hexlify(await vm.stateManager.getCode(contract)), artifact.deployedBytecode);
  assert.equal(keccak256(artifact.deployedBytecode), artifact.runtimeHash);
  async function run(method, args, { sender = admin, error, timestamp } = {}) {
    const tx = await send(contract, iface.encodeFunctionData(method, args), sender, timestamp);
    const result = tx.execResult;
    if (error) {
      assert.equal(result.exceptionError?.error, "revert", method + " must revert");
      assert.equal(iface.parseError(result.returnValue)?.name, error);
      assert.equal(result.logs.length, 0);
      return;
    }
    assert.equal(result.exceptionError, undefined, method + " failed " + hexlify(result.returnValue));
    return {
      value: iface.decodeFunctionResult(method, result.returnValue).at(0),
      gas: Number(tx.totalGasSpent),
      events: result.logs.map(([, topics, data]) => iface.parseLog({ topics: topics.map(hexlify), data: hexlify(data) })),
    };
  }
  return {
    run, send, deployGas: Number(creation.totalGasSpent), ownerAddress,
    secondAddress, collector, address: contract.toString(),
    read: async (method, ...args) => (await run(method, args)).value,
  };
}

test("full 788-address rehearsal, actual deployed runtime, ERC-1155 interfaces and gas", async () => {
  const { run, read, deployGas, ownerAddress } = await environment();
  assert.equal(await read("owner"), ownerAddress);
  assert.equal(await read("name"), "Squigs Recognition Cards");
  assert.equal(await read("symbol"), "UGLY");
  assert.equal(await read("BATCH_SIZE"), 100n);
  assert.equal(await read("CLASS_2026_CUTOFF"), cutoff);
  for (const id of ["0x01ffc9a7", "0xd9b67a26", "0x0e89341c"]) assert(await read("supportsInterface", id));
  assert.equal(await read("supportsInterface", "0xffffffff"), false);
  const wallets = makeList(788);
  const batches = [];
  for (let i = 0; i < wallets.length; i += 100) batches.push(wallets.slice(i, i + 100));
  const hashes = batches.map(commitment);
  const init = await run("register", [1, uri, wallets.length, hashes]);
  assert.equal(init.events[0].name, "URI");
  assert.equal(init.events[0].args[0], uri);
  assert.equal(init.events[1].name, "CardRegistered");
  assert.deepEqual([...init.events[1].args.hashes], hashes);
  assert.equal(await read("uri", 1), uri);
  assert.equal(await read("cap", 1), 788n);
  assert.equal(await read("batchCount", 1), 8n);
  const gas = [], minted = [];
  for (const [index, list] of batches.entries()) {
    assert.equal(await read("batchHash", 1, index), hashes[index]);
    assert.equal(await read("batchMask", 1, index), 0n);
    const tx = await run("distribute", [1, index, list]);
    gas.push(tx.gas);
    assert(tx.gas < 8000000);
    assert.equal(tx.events.length, list.length + 1);
    for (const ev of tx.events.slice(0, -1)) {
      assert.equal(ev.name, "TransferSingle");
      assert.equal(ev.args.from, ZeroAddress);
      assert.equal(ev.args.id, 1n);
      assert.equal(ev.args.value, 1n);
      minted.push(ev.args.to);
    }
    assert.equal(tx.events.at(-1).name, "BatchDelivered");
    assert.equal(tx.events.at(-1).args.mask, mask(list.length));
    assert.equal(await read("batchMask", 1, index), mask(list.length));
    assert.equal(await read("totalSupply", 1), BigInt(minted.length));
    const balances = await read("balanceOfBatch", list, list.map(() => 1));
    assert.deepEqual([...balances], list.map(() => 1n));
  }
  assert.deepEqual(minted, wallets);
  await run("distribute", [1, 7, batches[7]], { error: "AlreadyDelivered" });
  assert.equal(await read("totalSupply", 1), 788n);
  const delivery = gas.reduce((sum, g) => sum + g, 0);
  console.log(JSON.stringify({ deployGas, register: init.gas, gas, delivery, total: deployGas + init.gas + delivery }));
});

test("cutoff enforced only for ID 1, owner-only operations and two-step handover", async () => {
  const { run, read, ownerAddress, secondAddress, collector } = await environment();
  const list = makeList(3);
  const card = [1, uri, 3, [commitment(list)]];
  await run("register", card, { timestamp: cutoff - 1n, error: "SnapshotNotClosed" });
  await run("register", [2, ...card.slice(1)], { timestamp: cutoff - 1n });
  assert.equal(await read("uri", 1), "");
  await run("register", card, { sender: collector, error: "OwnableUnauthorizedAccount" });
  await run("register", card, { timestamp: cutoff });
  await run("register", [1, "ipfs://other", 3, [commitment(list)]], { error: "AlreadyRegistered" });
  assert.equal(await read("uri", 1), uri);
  await run("transferOwnership", [secondAddress]);
  assert.equal(await read("pendingOwner"), secondAddress);
  assert.equal(await read("owner"), ownerAddress);
  const options = { sender: collector, error: "OwnableUnauthorizedAccount" };
  await run("distribute", [1, 0, list], options);
  await run("distributeSubset", [1, 0, list, 1], options);
  await run("acceptOwnership", [], { sender: collector });
  assert.equal(await read("owner"), secondAddress);
  await run("distribute", [1, 0, list], { error: "OwnableUnauthorizedAccount" });
  await run("distribute", [1, 0, list], { sender: collector });
  await run("distribute", [2, 0, list], { sender: collector });
  assert.equal(await read("balanceOf", list[0], 1), 1n);
  assert.equal(await read("balanceOf", list[0], 2), 1n);
});

test("rejects malformed editions, altered lists and invalid masks", async () => {
  const { run, read, address } = await environment();
  const list = makeList(3);
  const hashes = [commitment(list)];
  for (const args of [[0, uri, 3, hashes], [1, "", 3, hashes], [1, uri, 0, hashes],
                      [1, uri, 1, []], [1, uri, 101, hashes], [1, uri, 3, hashes.concat(hashes)]]) {
    await run("register", args, { error: "InvalidCard" });
  }
  const bad = { error: "InvalidBatch" };
  await run("register", [1, uri, 3, [ZeroHash]], bad);
  await run("distribute", [1, 0, list], bad);
  await run("register", [1, uri, 3, hashes]);
  for (const input of [[], [...list].reverse(), list.slice(0,2), makeList(101), makeList(256)]) {
    await run("distribute", [1, 0, input], bad);
  }
  await run("distribute", [1, 1, list], bad);
  await run("distributeSubset", [1, 0, list.slice(1), 2], bad);
  for (const bits of [0, 8, 9, 1n << 255n]) {
    await run("distributeSubset", [1, 0, list, bits], { error: "InvalidSelection" });
  }
  assert.equal(await read("totalSupply", 1), 0n);
  let id = 2;
  for (const to of [ZeroAddress, "0x000000000000000000000000000000000000dead", address]) {
    const invalid = [list[0], to];
    await run("register", [id, uri, 2, [commitment(invalid)]]);
    await run("distribute", [id, 0, invalid], { error: "InvalidRecipient" });
    assert.equal(await read("totalSupply", id), 0n);
    assert.equal(await read("batchMask", id, 0), 0n);
    assert.equal(await read("issued", id, list[0]), false);
    id++;
  }
});

test("deduplicates original recipients across batches even after transfer", async () => {
  const { run, read, ownerAddress, secondAddress } = await environment();
  const list = [ownerAddress, ...makeList(99)];
  const duplicate = [ownerAddress];
  await run("register", [1, uri, 101, [commitment(list), commitment(duplicate)]]);
  await run("distributeSubset", [1, 0, list, 1n | (1n << 99n)]);
  assert.equal(await read("issued", 1, list[99]), true);
  await run("safeTransferFrom", [ownerAddress, secondAddress, 1, 1, "0x"]);
  assert.equal(await read("balanceOf", ownerAddress, 1), 0n);
  assert.equal(await read("balanceOf", secondAddress, 1), 1n);
  assert.equal(await read("issued", 1, secondAddress), false);
  assert.equal(await read("issued", 1, ownerAddress), true);
  await run("distribute", [1, 1, duplicate], { error: "AlreadyIssued" });
  await run("distributeSubset", [1, 0, list, 3], { error: "AlreadyDelivered" });
  assert.equal(await read("totalSupply", 1), 2n);
  const doubled = [ownerAddress, ownerAddress];
  await run("register", [2, uri, 2, [commitment(doubled)]]);
  await run("distribute", [2, 0, doubled], { error: "AlreadyIssued" });
  assert.equal(await read("batchMask", 2, 0), 0n);
});

test("a declining receiver rolls back the batch, other recipients can be paid safely and the skipped slot retried", async () => {
  const { run, read, send } = await environment();
  const source = `// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;
contract Wallet {
    bool public accepts;
    function enable() external { accepts = true; }
    function onERC1155Received(address,address,uint256,uint256,bytes calldata) external view returns (bytes4) {
        return accepts ? this.onERC1155Received.selector : bytes4(0);
    }
}`;
  const { abi, evm } = JSON.parse(solc.compile(JSON.stringify({
    language: "Solidity", sources: { "Wallet.sol": { content: source } },
    settings: { evmVersion: "cancun", outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } } },
  }))).contracts["Wallet.sol"].Wallet;
  const wallet = (await send(undefined, "0x" + evm.bytecode.object)).createdAddress;
  const list = makeList(3);
  list[1] = wallet.toString();
  await run("register", [1, uri, 3, [commitment(list)]]);
  await run("distribute", [1, 0, list], { error: "ERC1155InvalidReceiver" });
  assert.equal(await read("totalSupply", 1), 0n);
  assert.equal(await read("balanceOf", list[0], 1), 0n);
  assert.equal(await read("issued", 1, list[0]), false);
  await run("distributeSubset", [1, 0, list, 5]);
  assert.equal(await read("batchMask", 1, 0), 5n);
  assert.equal(await read("totalSupply", 1), 2n);
  await run("distribute", [1, 0, list], { error: "AlreadyDelivered" });
  const enable = await send(wallet, new Interface(abi).encodeFunctionData("enable", []));
  assert.equal(enable.execResult.exceptionError, undefined);
  await run("distributeSubset", [1, 0, list, 2]);
  assert.equal(await read("batchMask", 1, 0), 7n);
  assert.equal(await read("totalSupply", 1), 3n);
  assert.equal(await read("balanceOf", list[1], 1), 1n);
});
