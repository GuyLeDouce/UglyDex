// Run with node --conditions=react-server --import tsx contracts/agent/lab/phase81.mjs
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
import { benchmarkHash, scout } from '../../../src/server/agent-scout.ts';
import {
  firstValidation,
  validateAt,
} from '../../../src/server/agent-validation.ts';
import {
  alternative,
  exactMint,
  planFields,
} from '../../../src/domain/agent.ts';
import { decodeEventLog, erc721Abi, zeroAddress } from 'viem';
const artifact = JSON.parse(
  readFileSync(new URL('../benchmark.json', import.meta.url), 'utf8'),
);
const port = 21000 + (process.pid % 19000);
const child = spawn(
  new URL(
    'node_modules/@foundry-rs/anvil-linux-amd64/bin/anvil',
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
  assert.equal(await c.getChainId(), 11155111);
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

  const code = await c.getCode({ address: contract });
  const clients = [c, createPublicClient(options)];
  const receipts = new Set(),
    tokens = new Set();
  const schedule = [1, 2, 1, 2, 1];
  const send = async (tx, quantity) => {
    const r = await receipt(await w.sendTransaction({ account, ...tx }));
    assert.equal(r.status, 'success');
    assert.equal(r.logs.length, quantity);
    assert(!receipts.has(r.transactionHash));
    receipts.add(r.transactionHash);
    for (const log of r.logs) {
      const { args } = decodeEventLog({
        ...log,
        abi: erc721Abi,
        eventName: 'Transfer',
      });
      assert.equal(getAddress(log.address), contract);
      assert.equal(args.from, zeroAddress);
      assert.equal(args.to, account);
      assert(!tokens.has(args.tokenId));
      tokens.add(args.tokenId);
    }
  };
  // Match the existing test supply without writing to any public chain.
  for (let i = 0; i < 12; i++) {
    const hash = await w.writeContract({
      account,
      address: contract,
      abi: [
        {
          type: 'function',
          name: 'mint',
          stateMutability: 'nonpayable',
          inputs: [{ type: 'uint256' }],
          outputs: [],
        },
      ],
      functionName: 'mint',
      args: [3n],
    });
    assert.equal((await receipt(hash)).status, 'success');
  }
  assert.equal((await scout(c, account, contract)).remaining, 28);
  const initial = await c.getTransactionCount({ address: account });
  // Optional scarcity case. Ask for three on the final order when one remains.
  const force = process.argv.includes('--force-fallback');
  let preparedCount = 0,
    used = 0;
  for (let i = 0; i < 20; i++) {
    const scarce = force && i === 19;
    const quantity = scarce ? 3 : schedule[i % 5];
    const plan = planFields.parse({
      contract,
      id: crypto.randomUUID(),
      nonce: initial + i,
      codeHash: benchmarkHash,
      ...(i % 2
        ? { method: 'allowlist', proof: s.proof }
        : { method: 'public' }),
      quantity,
      ...(quantity > 1 ? { fallbackQuantity: 1 } : {}),
      price: '0',
      starts: Math.floor(Date.now() / 1000),
      minutes: 5,
      fee: '0.1',
      gasCeiling: '0.1',
      tip: '0.0005',
      budget: '0.002',
      retries: 1,
    });
    const small = alternative(plan);
    const prepared = {
      tx: exactMint(plan, account),
      hint: { code, prechecked: true },
    };
    const fallback = small
      ? { plan: small, tx: exactMint(small, account) }
      : undefined;
    if (fallback) preparedCount++;
    const floor = Number(await c.getBlockNumber({ cacheTime: 0 }));
    const nodes = clients.map((client, index) => ({
      client,
      host: 'local' + index,
      floor,
    }));
    const traces = [];
    const { value } = await firstValidation(nodes, traces, (node, checks) =>
      validateAt(node, checks, account, plan, prepared, fallback),
    );
    assert.equal(traces.length, 2);
    assert.equal(value.nonce, plan.nonce);
    assert.equal(value.useSmall, scarce);
    if (value.useSmall) used++;
    assert.equal(value.remaining, 28 - tokens.size);
    assert.equal(value.tx.maxFeePerGas, 100000000n);
    assert(value.gas > 0n && value.gas <= value.tx.gas);
    assert(
      value.baseFee + value.tx.maxPriorityFeePerGas <= value.tx.maxFeePerGas,
    );
    await send(value.tx, schedule[i % 5]);
  }
  assert.equal(receipts.size, 20);
  assert.equal(tokens.size, 28);
  assert.equal(preparedCount, force ? 9 : 8);
  assert.equal(used, force ? 1 : 0);
  assert.equal(await c.getTransactionCount({ address: account }), initial + 20);
  assert.equal((await scout(c, account, contract)).remaining, 0);
  for (const id of tokens)
    assert.equal(
      await c.readContract({
        address: contract,
        abi: erc721Abi,
        functionName: 'ownerOf',
        args: [id],
      }),
      account,
    );
  console.log(
    `Local Anvil only · 20 unique receipts · 28 owned NFTs · ${preparedCount} fallback options · ${used} used`,
  );
} finally {
  child.kill();
}
