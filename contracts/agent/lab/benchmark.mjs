// Run with node --conditions=react-server --import tsx contracts/agent/lab/benchmark.mjs
// Uses Anvil's built-in test account exclusively on loopback.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  createPublicClient,
  createWalletClient,
  http,
  keccak256,
  getAddress,
} from 'viem';
import { sepolia } from 'viem/chains';
import {
  benchmarkHash,
  scout,
  validateTerms,
} from '../../../src/server/agent-scout.ts';
import { inspectDrop } from '../../../src/server/agent-chain.ts';
import { exactMint, planFields } from '../../../src/domain/agent.ts';
import { recommend } from '../../../src/domain/competition.ts';
const artifact = JSON.parse(
  readFileSync(new URL('../benchmark.json', import.meta.url), 'utf8'),
);
const port = 21000 + (process.pid % 19000);
const child = spawn(
  new URL(
    '../node_modules/@foundry-rs/anvil-linux-amd64/bin/anvil',
    import.meta.url,
  ).pathname,
  [
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
    '--chain-id',
    '11155111',
    '--silent',
    '--accounts',
    '2',
    '--base-fee',
    '1000000',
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
  for (let i = 0; i < 50; i++) {
    try {
      if ((await c.getChainId()) === 11155111) break;
    } catch {}
    await sleep(100);
  }
  assert.equal(child.exitCode, null);
  assert.match(await c.request({ method: 'web3_clientVersion' }), /anvil/i);
  const [account, other] = (await w.getAddresses()).map((x) => getAddress(x));
  const receipt = (hash) =>
    c.waitForTransactionReceipt({ hash, pollingInterval: 25, timeout: 3000 });
  const contract = getAddress(
    (
      await receipt(
        await w.deployContract({ account, abi: [], bytecode: artifact.data }),
      )
    ).contractAddress,
  );
  assert.equal(
    keccak256(await c.getCode({ address: contract })),
    benchmarkHash,
  );
  await assert.rejects(scout(c, other, contract), /original test wallet/);
  const s = await scout(c, account, contract);
  assert.equal(s.remaining, 64);
  const plan = planFields.parse({
    contract,
    id: crypto.randomUUID(),
    nonce: 1,
    method: 'allowlist',
    proof: s.proof,
    codeHash: benchmarkHash,
    quantity: 1,
    price: '0',
    starts: Math.floor(Date.now() / 1000),
    minutes: 5,
    fee: '0.01',
    gasCeiling: '0.02',
    tip: '0.0001',
    maxBump: 50,
    budget: '0.002',
    retries: 1,
  });
  const send = (p) => w.sendTransaction({ account, ...exactMint(p, account) });
  await c.request({ method: 'evm_setAutomine', params: [false] });
  const original = await send(plan);
  const { plan: raised, tier } = recommend(
    plan,
    { base: '0.001', tip: '0.00014', fill: 70 },
    '0.002',
  );
  assert.equal(tier, 50);
  const replacement = await send(raised);
  assert.notEqual(original, replacement);
  await c.request({ method: 'evm_mine', params: [] });
  assert.equal((await receipt(replacement)).status, 'success');
  assert.equal(
    await c.request({
      method: 'eth_getTransactionReceipt',
      params: [original],
    }),
    null,
  );
  await c.request({ method: 'evm_setAutomine', params: [true] });
  for (let nonce = 2; nonce <= 50; nonce++) {
    const p = { ...plan, id: crypto.randomUUID(), nonce };
    const scan = await scout(c, account, contract);
    validateTerms(scan, p);
    assert.equal(scan.remaining, 65 - nonce);
    assert.equal(
      (await inspectDrop(c, account, p, Promise.resolve(scan))).nonce,
      nonce,
    );
    const result = await receipt(await send(p));
    assert.equal(result.status, 'success');
    assert.equal(result.logs.length, 1);
  }
  assert.equal((await scout(c, account, contract)).remaining, 14);
  console.log(
    '50 local mints passed, one same-nonce replacement settled, 14 remaining. Non-creator rejected.',
  );
} finally {
  child.kill();
}
