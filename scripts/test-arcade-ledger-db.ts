// Dedicated disposable PostgreSQL fixture. No external DB or DRIP credentials.
import { fixturePostgres } from './test-postgres';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { createServer as httpServer } from 'node:http';
import {
  emptyPracticeState,
  practiceRules,
} from '../src/domain/arcade-practice-ledger';
import { resolve } from 'node:path';
import { mkdir, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { integrationEnv } from '../src/integrations/registry';

const root = resolve('.data', 'arcade-ledger-' + randomUUID());
await mkdir(root, { recursive: true });
const socket = createServer();
await new Promise<void>((r) => socket.listen(0, '127.0.0.1', r));
const port = (socket.address() as { port: number }).port;
await new Promise<void>((r) => socket.close(() => r()));
const password = randomBytes(24).toString('hex');
for (const key of Object.values(integrationEnv)) process.env[key] = '';
Object.assign(process.env, {
  DATABASE_URL: `postgresql://uglydex_test:${password}@127.0.0.1:${port}/uglydex_test`,
  NODE_ENV: 'test',
  APP_ENV: 'development',
  PUBLIC_BASE_URL: 'https://localhost:3000',
  AUTH_SECRET: randomBytes(32).toString('hex'),
  SQUIGS_CONTRACT_ADDRESS: '0x8c9a02c0585200c4c65608df6b8def543d33792a',
  ADMIN_OWNER_DISCORD_ID: '',
  ADMIN_DISCORD_IDS: '333333333333333333',
  ARCADE_BRIDGE_ENABLED: '0',
  ARCADE_PERSISTENT_PRACTICE_ENABLED: '1',
  DRIP_READ_API_KEY: '',
  DRIP_REALM_ID: '',
  DRIP_REALM_POINT_ID: '',
});
const EmbeddedPostgres = await fixturePostgres(root);
const pg = new EmbeddedPostgres({
  databaseDir: resolve(root, 'cluster'),
  user: 'uglydex_test',
  password,
  port,
  persistent: true,
  postgresFlags: ['-h', '127.0.0.1', '-k', '', '-c', 'io_method=sync'],
  onLog: () => {},
  onError: () => {},
});
let started = false;
try {
  await pg.initialise();
  await pg.start();
  started = true;
  await pg.createDatabase('uglydex_test');
  const migration = spawnSync(
    process.execPath,
    ['node_modules/prisma/build/index.js', 'migrate', 'deploy'],
    { env: process.env, encoding: 'utf8' },
  );
  assert.equal(
    migration.status,
    0,
    'Additive migrations apply to a clean disposable database',
  );
  const { db } = await import('../src/server/db');
  const { applyPracticeOperation, practiceWalletView } =
    await import('../src/server/arcade-practice-ledger');
  try {
    const owner = {
      collectorId: randomUUID(),
      discordId: '333333333333333333',
    };
    assert.equal((await practiceWalletView(owner)).state.balance, 0);
    assert.equal(await db().arcadePracticeWallet.count(), 0);
    await assert.rejects(
      applyPracticeOperation(owner, { kind: 'SPIN', revision: 0, bet: 25 }),
      /Insufficient/,
    );
    assert.equal(
      await db().arcadePracticeWallet.count(),
      0,
      'Rejected first spin rolls back wallet creation',
    );
    const funding = {
      kind: 'FUND',
      revision: 0,
      amount: 1000,
      confirm: 'PRACTICE_ONLY',
    } as const;
    const [a, b] = await Promise.all([
      applyPracticeOperation(owner, funding),
      applyPracticeOperation(owner, funding),
    ]);
    assert.deepEqual(
      a,
      b,
      'Concurrent identical requests replay the committed response',
    );
    let view = await practiceWalletView(owner);
    assert.equal(view.state.balance, 1000);
    assert.equal(view.entries.length, 1);
    await assert.rejects(
      applyPracticeOperation(owner, { ...funding, amount: 999 }),
      /changed/,
    );
    await assert.rejects(
      applyPracticeOperation(owner, { kind: 'SPIN', revision: 1, bet: 25 }),
      /engine unavailable/,
    );
    view = await practiceWalletView(owner);
    assert.equal(view.state.balance, 1000, 'No debit on failed engine request');
    assert.equal(view.state.revision, 1);
    assert.equal(view.entries.length, 1);
    // Local deterministic practice-only engine response: exercise the real
    // signed bridge call and atomically settle a successful spin.
    let calls = 0;
    const grid = Array.from({ length: 5 }, () => [0, 1, 2]);
    const engine = httpServer(async (req, res) => {
      try {
        let body = '';
        for await (const chunk of req) body += chunk;
        const input = JSON.parse(body);
        assert.equal(req.url, '/internal/uglydex/v1/maw/practice/spin');
        assert.match(req.headers.authorization ?? '', /^UglyDex-Bridge v1\./);
        assert.equal(input.practice, true);
        assert.equal(input.state.revision, 1);
        assert.equal(input.bet, 25);
        assert.equal(input.portalOnly, false);
        calls++;
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            practice: true,
            bet: 25,
            free: false,
            priorCharge: 0,
            rules: practiceRules,
            state: {
              ...emptyPracticeState(),
              balance: 0,
              revision: 2,
              last: 7.125,
            },
            result: {
              initialGrid: grid,
              grid,
              finalGrid: grid,
              wins: [],
              waves: [],
              totalWin: 7.125,
              roundPayout: 7.125,
              freeAward: 0,
              charged: false,
              nextCharge: 0,
              overload: 0,
              maxWinHit: false,
              factor: 1,
              mawReel: null,
            },
          }),
        );
      } catch {
        res.writeHead(500).end();
      }
    });
    await new Promise<void>((resolve) =>
      engine.listen(0, '127.0.0.1', resolve),
    );
    try {
      Object.assign(process.env, {
        ARCADE_BRIDGE_ENABLED: '1',
        ARCADE_SERVICE_ORIGIN:
          'http://127.0.0.1:' + (engine.address() as { port: number }).port,
        ARCADE_BRIDGE_KEY_ID: 'fixture',
        ARCADE_BRIDGE_SECRET: randomBytes(32).toString('hex'),
      });
      const spin = { kind: 'SPIN', revision: 1, bet: 25 } as const;
      const [first, duplicate] = await Promise.all([
        applyPracticeOperation(owner, spin),
        applyPracticeOperation(owner, spin),
      ]);
      assert.deepEqual(first, duplicate);
      assert.equal(calls, 1);
      view = await practiceWalletView(owner);
      assert.equal(view.state.balance, 982.125);
      assert.equal(view.state.revision, 2);
      assert.equal(view.entries.length, 2);
      assert.equal(view.entries[0].stake, 25);
      assert.equal(view.entries[0].award, 7.125);
    } finally {
      await new Promise<void>((resolve) => engine.close(() => resolve()));
    }
    const mergedProfile = { ...owner, collectorId: randomUUID() };
    assert.equal(
      (await practiceWalletView(mergedProfile)).state.balance,
      982.125,
    );
    assert.equal(
      (await practiceWalletView({ ...owner, discordId: '444444444444444444' }))
        .state.balance,
      0,
    );
    process.env.ARCADE_PERSISTENT_PRACTICE_ENABLED = '0';
    await assert.rejects(
      applyPracticeOperation(owner, { ...funding, revision: 2 }),
      /disabled/,
    );
    assert.equal((await practiceWalletView(owner)).state.balance, 982.125);
    assert.equal(
      await db().charmBalance.count(),
      0,
      'No CHARM projection changed',
    );
    console.log('Arcade practice ledger PostgreSQL fixture: PASS');
  } finally {
    await db().$disconnect();
  }
} finally {
  if (started) await pg.stop();
  await rm(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
