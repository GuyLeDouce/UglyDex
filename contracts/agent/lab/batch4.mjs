// Run with node --conditions=react-server --import tsx contracts/agent/lab/batch4.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import solc from 'solc';
import {
  createPublicClient,
  createWalletClient,
  http,
  encodeFunctionData,
  keccak256,
  getAddress,
  parseEventLogs,
  parseGwei,
} from 'viem';
import { sepolia } from 'viem/chains';
import { raceDetails } from '../../../src/server/agent-race.ts';
import {
  scout,
  validateTerms,
  chooseOrder,
} from '../../../src/server/agent-scout.ts';
import { inspectDrop } from '../../../src/server/agent-chain.ts';
import { exactMint, nextOrder, planFields } from '../../../src/domain/agent.ts';
const file = (p) => new URL(p, import.meta.url);
const read = (p) => readFileSync(file(p), 'utf8');
const build = JSON.parse(
  solc.compile(
    JSON.stringify({
      language: 'Solidity',
      sources: { 'Batch4.sol': { content: read('Batch4.sol') } },
      settings: {
        evmVersion: 'cancun',
        optimizer: { enabled: true, runs: 200 },
        metadata: { bytecodeHash: 'none' },
        outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } },
      },
    }),
    { import: (p) => ({ contents: read('node_modules/' + p) }) },
  ),
);
assert.ok(build.contracts, JSON.stringify(build.errors));
const { abi, evm } = build.contracts['Batch4.sol'].Batch4;
const port = 20000 + (process.pid % 20000);
const node = spawn(
  file('node_modules/@foundry-rs/anvil-linux-amd64/bin/anvil').pathname,
  [
    '--port',
    String(port),
    '--host',
    '127.0.0.1',
    '--chain-id',
    '11155111',
    '--silent',
    '--accounts',
    '4',
    '--base-fee',
    '1000000',
    '--order',
    'fifo',
  ],
  { stdio: 'ignore' },
);
try {
  const options = {
    chain: sepolia,
    transport: http('http://127.0.0.1:' + port, { retryCount: 0 }),
    cacheTime: 0,
  };
  const c = createPublicClient(options),
    w = createWalletClient(options);
  for (let i = 0; i < 60; i++) {
    try {
      if ((await c.getChainId()) === 11155111) break;
    } catch {}
    await sleep(100);
  }
  assert.equal(node.exitCode, null);
  assert.match(await c.request({ method: 'web3_clientVersion' }), /anvil/i);
  assert.equal(await c.getChainId(), 11155111);
  const [deployer, agent, rival, stranger] = (await w.getAddresses()).map((x) =>
    getAddress(x),
  );
  const receipt = (hash) =>
    c.waitForTransactionReceipt({ hash, pollingInterval: 30, timeout: 5000 });
  const mine = async (time) => {
    await c.request({ method: 'evm_setNextBlockTimestamp', params: [time] });
    await c.request({ method: 'evm_mine', params: [] });
  };
  const start = Number((await c.getBlock()).timestamp) + 120;
  // FIFO makes the ordering deterministic. These are scenarios, not measured win rates.
  const queue = [];
  const nonce = await c.getTransactionCount({ address: agent });
  const balance = await c.getBalance({ address: agent });
  // Last two races exercise a loss after validation and a sellout before dispatch.
  const rounds = [
    [1, 1],
    [2, 3],
    [3, 3],
    [2, 2],
    [1, 1],
  ];
  for (const [quantity, supply] of rounds) {
    const starts = start + queue.length * 360;
    const contract = getAddress(
      (
        await receipt(
          await w.deployContract({
            account: deployer,
            abi,
            bytecode: '0x' + evm.bytecode.object,
            args: [
              agent,
              rival,
              BigInt(supply),
              BigInt(quantity),
              BigInt(starts),
            ],
          }),
        )
      ).contractAddress,
    );
    const s = await scout(c, agent, contract);
    assert.equal(s.remaining, supply);
    assert.equal(s.limit, quantity);
    const draft = {
      contract,
      method: 'allowlist',
      proof: [keccak256(rival)],
      quantity,
      price: '0',
      starts,
      minutes: 5,
      fee: '0.1',
      budget: '0.002',
      retries: 0,
      maxBump: 0,
    };
    validateTerms(s, draft);
    await inspectDrop(c, agent, draft);
    await assert.rejects(inspectDrop(c, stranger, draft), /Proof/);
    if (supply > quantity)
      assert.throws(
        () => validateTerms(s, { ...draft, quantity: quantity + 1 }),
        /Wallet limit/,
      );
    const plan = planFields.parse({
      ...draft,
      nonce: nextOrder(queue, draft, nonce, balance),
      codeHash: s.codeHash,
      id: crypto.randomUUID(),
      tip: '0.0001',
      gasCeiling: '0.1',
    });
    await assert.rejects(
      c.call({
        account: agent,
        to: contract,
        data: exactMint(plan, agent).data,
      }),
      /Window/,
    );
    queue.push(plan);
  }
  await c.request({ method: 'evm_setAutomine', params: [false] });
  for (const [i, p] of queue.entries()) {
    const tx = exactMint(p, agent);
    assert.equal(tx.maxFeePerGas, parseGwei('0.1'));
    const compete = () =>
      w.sendTransaction({
        account: rival,
        to: p.contract,
        gas: 1500000n,
        maxFeePerGas: tx.maxFeePerGas,
        maxPriorityFeePerGas: tx.maxPriorityFeePerGas,
        data: encodeFunctionData({
          abi,
          functionName: 'allowlistMint',
          args: [1n, [keccak256(agent)]],
        }),
      });
    if (i === 4) {
      const winner = await compete();
      await mine(p.starts);
      assert.equal((await receipt(winner)).status, 'success');
      const sold = await scout(c, agent, p.contract);
      assert.throws(() => validateTerms(sold, p), /Sold out/);
      assert.equal(await c.getTransactionCount({ address: agent }), p.nonce);
      console.log('5: Sold out before dispatch. No agent submission.');
      continue;
    }
    await mine(p.starts);
    const live = await scout(c, agent, p.contract);
    validateTerms(live, p);
    await inspectDrop(c, agent, p);
    await c.call({ account: agent, to: p.contract, data: tx.data });
    if (i === 1)
      await assert.rejects(
        c.call({
          account: agent,
          to: p.contract,
          data: exactMint({ ...p, quantity: 3 }, agent).data,
        }),
        /Limit/,
      );
    if (i === 3) {
      const snapshot = await c.request({ method: 'evm_snapshot', params: [] });
      const first = await compete();
      await mine(p.starts + 12);
      assert.equal((await receipt(first)).status, 'success');
      const now = await scout(c, agent, p.contract);
      const flexible = planFields.parse({ ...p, fallbackQuantity: 1 });
      assert.throws(
        () => chooseOrder(now, { ...flexible, supplyBuffer: 1 }),
        /buffer/,
      );
      const selected = chooseOrder(now, flexible);
      assert.equal(selected.quantity, 1);
      const alternate = exactMint(selected, agent);
      assert.equal(alternate.nonce, tx.nonce);
      await c.estimateGas({ account: agent, ...alternate });
      const smaller = await w.sendTransaction({ account: agent, ...alternate });
      await mine(p.starts + 24);
      const result = await receipt(smaller);
      assert.equal(result.status, 'success');
      assert.equal(
        await c.readContract({
          address: p.contract,
          abi,
          functionName: 'ownerOf',
          args: [2n],
        }),
        agent,
      );
      console.log(
        '4 replay: buffer protected, approved fallback secured token 2.',
      );
      assert.equal(
        await c.request({ method: 'evm_revert', params: [snapshot] }),
        true,
      );
    }
    let competitor;
    if (i === 3) competitor = await compete();
    const ours = await w.sendTransaction({ account: agent, ...tx });
    if (i !== 3) competitor = await compete();
    await mine(p.starts + 12);
    const [a, b] = await Promise.all([receipt(ours), receipt(competitor)]);
    assert.equal(a.transactionIndex, i === 3 ? 1 : 0);
    assert.equal(a.blockNumber, b.blockNumber);
    const race = await raceDetails(
      c,
      p.contract,
      agent,
      p.starts,
      a.blockHash,
      ours,
      a.transactionIndex,
    );
    assert.equal(race.inclusion, 12);
    assert.equal(race.ahead, i === 3 ? 1 : 0);
    assert.equal(race.others, i === 1 || i === 3 ? 1 : 0);
    assert.equal(a.status, i === 3 ? 'reverted' : 'success');
    assert.equal(b.status, i === 1 || i === 3 ? 'success' : 'reverted');
    const ids = parseEventLogs({
      abi,
      logs: a.logs,
      eventName: 'Transfer',
    }).map((e) => {
      assert.equal(e.args.to, agent);
      return Number(e.args.tokenId);
    });
    assert.equal(ids.length, i === 3 ? 0 : p.quantity);
    assert.equal(await c.getTransactionCount({ address: agent }), p.nonce + 1);
    for (const id of ids)
      assert.equal(
        await c.readContract({
          address: p.contract,
          abi,
          functionName: 'ownerOf',
          args: [BigInt(id)],
        }),
        agent,
      );
    const after = await scout(c, agent, p.contract);
    assert.equal(after.remaining, i === 3 ? 1 : 0);
    assert.throws(() => validateTerms(after, p), /Sold out|insufficient/);
    console.log(i + 1, {
      quantity: p.quantity,
      agent: a.status,
      rival: b.status,
      ids,
      gas: a.gasUsed,
      remaining: after.remaining,
    });
  }
} finally {
  node.kill();
}
