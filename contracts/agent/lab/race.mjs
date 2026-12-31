// Run with node --conditions=react-server --import tsx contracts/agent/lab/race.mjs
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
  zeroHash,
  parseGwei,
} from 'viem';
import { sepolia } from 'viem/chains';
import { scout, validateTerms } from '../../../src/server/agent-scout.ts';
import { inspectDrop } from '../../../src/server/agent-chain.ts';
import { gasQuote } from '../../../src/domain/mission.ts';
const file = (p) => new URL(p, import.meta.url);
const read = (p) => readFileSync(file(p), 'utf8');
const build = JSON.parse(
  solc.compile(
    JSON.stringify({
      language: 'Solidity',
      sources: { 'RaceTest.sol': { content: read('../RaceTest.sol') } },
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
const { abi, evm } = build.contracts['RaceTest.sol'].RaceTest;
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
    '33',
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
  const [account, ...roster] = await w.getAddresses();
  const receipt = (hash) =>
    c.waitForTransactionReceipt({ hash, timeout: 10000, pollingInterval: 50 });
  const address = (
    await receipt(
      await w.deployContract({
        account,
        abi,
        bytecode: '0x' + evm.bytecode.object,
      }),
    )
  ).contractAddress;
  const set = async (price, start, root) =>
    assert.equal(
      (
        await receipt(
          await w.writeContract({
            account,
            address,
            abi,
            functionName: 'configure',
            args: [roster, price, start, root],
          }),
        )
      ).status,
      'success',
    );
  const p = {
    method: 'public',
    contract: address,
    starts: Number((await c.getBlock()).timestamp) + 100,
    minutes: 5,
    quantity: 1,
    price: '0',
    fee: '1',
    budget: '0.002',
    retries: 0,
  };
  const s = await scout(c, account, address);
  await inspectDrop(c, account, p);
  assert.equal(s.remaining, 3);
  await set(1n, 0n, zeroHash);
  const changed = await scout(c, account, address);
  assert.throws(() => validateTerms(changed, p), /price/);
  await assert.rejects(
    inspectDrop(c, account, { ...p, method: 'allowlist', proof: [] }),
    /Proof/,
  );
  await set(0n, BigInt(p.starts + 5), keccak256(account));
  const delayed = await scout(c, account, address);
  assert.throws(() => validateTerms(delayed, p), /window/);
  await set(0n, 0n, keccak256(account));
  await inspectDrop(c, account, { ...p, method: 'allowlist', proof: [] });
  await c.request({ method: 'evm_setAutomine', params: [false] });
  const data = encodeFunctionData({ abi, functionName: 'mint', args: [1n] });
  const snapshot = await c.request({ method: 'evm_snapshot', params: [] });
  const tx = {
    account,
    to: address,
    gas: 300000n,
    data,
    nonce: await c.getTransactionCount({ address: account }),
    maxFeePerGas: parseGwei('2'),
    maxPriorityFeePerGas: 400000n,
  };
  const original = await w.sendTransaction(tx);
  const raised = await w.sendTransaction({
    ...tx,
    maxFeePerGas: parseGwei('2.5'),
    maxPriorityFeePerGas: 500000n,
  });
  await c.request({ method: 'evm_mine', params: [] });
  assert.equal((await receipt(raised)).status, 'success');
  assert.equal(
    await c.request({
      method: 'eth_getTransactionReceipt',
      params: [original],
    }),
    null,
  );
  assert.equal(
    await c.request({ method: 'evm_revert', params: [snapshot] }),
    true,
  );
  const ids = await Promise.all(
    roster.map((account) =>
      w.sendTransaction({
        account,
        to: address,
        gas: 300000n,
        data,
        maxFeePerGas: parseGwei('5'),
        maxPriorityFeePerGas: 1000000n,
      }),
    ),
  );
  await c.request({ method: 'evm_mine', params: [] });
  const results = await Promise.all(ids.map(receipt));
  assert.equal(new Set(results.map((r) => r.blockNumber)).size, 1);
  assert.equal(results.filter((r) => r.status === 'success').length, 3);
  const sold = await scout(c, account, address);
  assert.throws(() => validateTerms(sold, p), /Sold out/);
  assert.throws(() => gasQuote(parseGwei('2'), 1n, '1'), /cap/);
  await c.request({ method: 'anvil_setCode', params: [address, '0x6000f4'] });
  await assert.rejects(
    inspectDrop(c, account, { ...p, codeHash: s.codeHash }),
    /changed/,
  );
  await assert.rejects(scout(c, account, address), /Proxy/);
  console.log(
    'Sepolia simulation passed. 32 contenders in one block, 3 winners, 29 reverts. Price, proof, delay, sellout, gas and code checks passed.',
  );
} finally {
  node.kill();
}
