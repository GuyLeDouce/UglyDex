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
import { setTimeout as delay } from 'node:timers/promises';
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
        const free = calls === 1;
        assert.equal(input.state.revision, free ? 3 : 1);
        assert.equal(input.bet, 25);
        assert.equal(input.portalOnly, free);
        calls++;
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            practice: true,
            bet: 25,
            free,
            priorCharge: 0,
            rules: practiceRules,
            state: {
              ...emptyPracticeState(),
              balance: 0,
              revision: free ? 4 : 2,
              free: free ? 2 : 0,
              roundPaid: free ? 7.125 : 0,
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
              mawReel: free ? 2 : null,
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
      const buy = {
        kind: 'BUY_BONUS',
        revision: 2,
        bet: 25,
        confirm: 'PRACTICE_ONLY',
      } as const;
      await assert.rejects(
        applyPracticeOperation(owner, { ...buy, bet: 100 }),
        /Insufficient/,
      );
      assert.equal((await practiceWalletView(owner)).state.balance, 982.125);
      const [purchase, retry] = await Promise.all([
        applyPracticeOperation(owner, buy),
        applyPracticeOperation(owner, buy),
      ]);
      assert.deepEqual(purchase, retry);
      view = await practiceWalletView(owner);
      assert.equal(view.state.free, 3);
      assert.equal(view.state.balance, 482.125);
      assert.equal(view.entries[0].kind, 'BUY_BONUS');
      assert.equal(view.entries[0].stake, 500);
      assert.equal(calls, 1, 'Purchase does not force an engine outcome');
      await assert.rejects(
        applyPracticeOperation(owner, { ...buy, revision: 3 }),
        /Finish/,
      );
      await applyPracticeOperation(owner, {
        kind: 'SPIN',
        revision: 3,
        bet: 25,
      });
      view = await practiceWalletView(owner);
      assert.equal(view.state.balance, 489.25);
      assert.equal(view.state.free, 2);
      assert.deepEqual(view.state.archive, [0, 1, 2]);
      assert.equal(view.entries[0].stake, 0);
      assert.equal(view.statistics.spins, 2);
      assert.equal(view.statistics.purchases, 1);
      assert.equal(view.statistics.spent, 525);
      assert.equal(view.statistics.won, 14.25);
      assert.equal(view.statistics.best.length, 2);
      // Historical free-spin records can restore archive for a pre-upgrade wallet.
      const {
        archive: savedArchive,
        balance: savedBalance,
        revision: savedRevision,
        ...legacyState
      } = view.state;
      assert.deepEqual(savedArchive, [0, 1, 2]);
      assert.equal(savedBalance, 489.25);
      assert.equal(savedRevision, 4);
      await db().arcadePracticeWallet.update({
        where: { ownerId: owner.discordId },
        data: { gameState: legacyState },
      });
      assert.deepEqual(
        (await practiceWalletView(owner)).state.archive,
        [0, 1, 2],
      );
      const { openPracticeWallet } =
        await import('../src/server/arcade-practice-bank');
      const resetOwner = { ...owner, discordId: '334455667788990011' };
      await Promise.all([
        openPracticeWallet(resetOwner),
        openPracticeWallet(resetOwner),
      ]);
      assert.equal((await practiceWalletView(resetOwner)).state.balance, 1000);
      assert.equal((await practiceWalletView(resetOwner)).entries.length, 1);
      await db().arcadePracticeWallet.update({
        where: { ownerId: resetOwner.discordId },
        data: { units: 80n },
      });
      await openPracticeWallet(resetOwner);
      assert.equal((await practiceWalletView(resetOwner)).state.balance, 10);
      await db().arcadePracticeWallet.update({
        where: { ownerId: resetOwner.discordId },
        data: { units: 200n },
      });
      const [refilledSpin, replayedSpin] = await Promise.all([
        applyPracticeOperation(resetOwner, spin),
        applyPracticeOperation(resetOwner, spin),
      ]);
      assert.deepEqual(refilledSpin, replayedSpin);
      assert.ok(
        refilledSpin &&
          typeof refilledSpin === 'object' &&
          'state' in refilledSpin,
      );
      const refilledState = refilledSpin.state;
      assert.ok(
        refilledState &&
          typeof refilledState === 'object' &&
          'balance' in refilledState,
      );
      assert.equal(refilledState.balance, 1000);
      const resetView = await practiceWalletView(resetOwner);
      assert.deepEqual(
        resetView.entries.map((e) => e.kind),
        ['RESET', 'SPIN', 'RESET'],
      );
      assert.equal(resetView.entries[1].balance, 7.125);
      assert.equal(calls, 3);
    } finally {
      await new Promise<void>((resolve) => engine.close(() => resolve()));
    }
    const mergedProfile = { ...owner, collectorId: randomUUID() };
    assert.equal(
      (await practiceWalletView(mergedProfile)).state.balance,
      489.25,
    );
    assert.equal(
      (await practiceWalletView({ ...owner, discordId: '444444444444444444' }))
        .state.balance,
      0,
    );
    process.env.ARCADE_PERSISTENT_PRACTICE_ENABLED = '0';
    await assert.rejects(
      applyPracticeOperation(owner, { ...funding, revision: 4 }),
      /disabled/,
    );
    assert.equal((await practiceWalletView(owner)).state.balance, 489.25);
    assert.equal(
      await db().charmBalance.count(),
      0,
      'No CHARM projection changed',
    );
    const { hash } = await import('../src/domain/events');
    const {
      canReconcileMawDeposit,
      mawPilotView,
      reconcileMawDeposit,
      settleMawPilotRound,
    } = await import('../src/server/arcade-maw-pilot');
    const realm = 'a'.repeat(24);
    const currency = 'b'.repeat(24);
    const member = 'c'.repeat(24);
    const treasury = 'd'.repeat(24);
    const commit = 'f'.repeat(40);
    const transactionId = 'e'.repeat(24);
    Object.assign(process.env, {
      APP_COMMIT: commit,
      DRIP_REALM_ID: realm,
      DRIP_REALM_POINT_ID: currency,
      DRIP_READ_API_KEY: 'fixture-read-key',
      ARCADE_ECONOMY_TEST_RECIPIENT_DRIP_ID: treasury,
      ARCADE_MAW_CHARM_PILOT_ENABLED: '0',
      ARCADE_MAW_PILOT_RESERVE_CHARM: '22220',
    });
    const pilotOwner = await db().collector.create({
      data: { slug: 'maw-pilot-owner', discordTrackingConsent: true },
    });
    const pilotAccess = { ...owner, collectorId: pilotOwner.id };
    const roundInput = {
      requestId: randomUUID(),
      revision: 0,
      bet: 5,
      portalBoost: false,
      buyBonus: false,
    } as const;

    assert.equal(await mawPilotView(pilotAccess), null);
    await assert.rejects(
      settleMawPilotRound(pilotAccess, roundInput),
      /unavailable/,
    );
    process.env.ARCADE_MAW_CHARM_PILOT_ENABLED = '1';
    await db().dripIdentity.create({
      data: {
        collectorId: pilotOwner.id,
        realmId: realm,
        dripMemberId: member,
        status: 'RESOLVED',
      },
    });
    const alignment = {
      realmHash: hash(realm),
      currencyHash: hash(currency),
      uglyBotRealm: true,
      uglyBotCurrency: true,
      gauntletRealm: true,
      gauntletCurrency: true,
      readOnly: true,
      currencyActive: true,
    };
    await db().dripSyncState.create({
      data: {
        realmId: realm,
        currencyId: currency,
        alignment,
        alignmentHash: hash(alignment),
        alignmentCommit: commit,
        month: new Date().toISOString().slice(0, 7),
      },
    });
    assert.equal(await canReconcileMawDeposit(pilotAccess), false);
    await assert.rejects(reconcileMawDeposit(pilotAccess), /receipt/);
    const subject = 'arcade-economy-test-v1:' + realm + ':' + currency;
    const actor = 'collector:' + pilotOwner.id;
    const arm = await db().operationalAudit.create({
      data: {
        subject,
        actor,
        action: 'ECONOMY_TEST_ARM_OUT',
        detail: {
          leg: 'out',
          ownerDiscord: owner.discordId,
          ownerMember: member,
          recipientMember: treasury,
          realm,
          currency,
          commit: '1'.repeat(40),
          ownerBalance: '100',
          recipientBalance: '0',
          expiresAt: new Date().toISOString(),
        },
      },
    });
    await db().operationalAudit.create({
      data: {
        subject,
        actor,
        action: 'ECONOMY_TEST_DASHBOARD_REVIEW_OUT',
        detail: {
          transactionId,
          source: 'OWNER_REVIEWED_DRIP_DASHBOARD',
          armedAt: arm.createdAt.toISOString(),
          amount: 10,
          direction: 'OWNER_TO_TREASURY',
          senderMember: member,
          recipientMember: treasury,
          currency,
          realm,
        },
      },
    });
    assert.equal(await canReconcileMawDeposit(pilotAccess), true);
    assert.equal(await canReconcileMawDeposit(owner), false);
    let reads = 0;
    let treasuryBalance = '22229';
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      assert.match(String(input), /members\/search/);
      assert.ok(!init?.method || init.method === 'GET');
      reads++;
      return Response.json({
        data: [
          { id: member, balances: [{ currencyId: currency, balance: '90' }] },
          {
            id: treasury,
            balances: [{ currencyId: currency, balance: treasuryBalance }],
          },
        ],
      });
    };
    try {
      await assert.rejects(
        reconcileMawDeposit(pilotAccess),
        /deposit and reserve/,
      );
      assert.equal(await db().arcadeMawPilotWallet.count(), 0);
      treasuryBalance = '22230';
      await db().dripSyncState.update({
        where: { realmId: realm },
        data: { nextRequestAt: new Date(0) },
      });
      const reconciled = await reconcileMawDeposit(pilotAccess);
      assert.deepEqual(reconciled, {
        balanceUnits: 1000,
        availableBackingUnits: 2_222_000,
        revision: 0,
      });
      assert.deepEqual(await reconcileMawDeposit(pilotAccess), reconciled);
      assert.equal(reads, 2);
    } finally {
      globalThis.fetch = originalFetch;
    }
    assert.equal(
      await db().operationalAudit.count({
        where: { action: 'MAW_PILOT_DEPOSIT_RECONCILED' },
      }),
      1,
    );
    assert.equal(await mawPilotView(owner), null);
    await assert.rejects(
      settleMawPilotRound(pilotAccess, { ...roundInput, bet: 10 }),
      /reserve/,
    );
    await assert.rejects(
      settleMawPilotRound(pilotAccess, { ...roundInput, buyBonus: true }),
      /Insufficient/,
    );

    const [settled, replayed] = await Promise.all([
      settleMawPilotRound(pilotAccess, roundInput),
      settleMawPilotRound(pilotAccess, roundInput),
    ]);
    assert.deepEqual(settled, replayed);
    const saved = await db().arcadeMawPilotRound.findFirstOrThrow();
    assert.equal(await db().arcadeMawPilotRound.count(), 1);
    assert.equal(saved.stakeUnits, 500n);
    assert.ok(saved.awardUnits >= 0n && saved.awardUnits <= 2_222_000n);
    assert.equal(saved.balanceUnits, 500n + saved.awardUnits);
    assert.equal((await mawPilotView(pilotAccess))?.revision, 1);
    await assert.rejects(
      settleMawPilotRound(pilotAccess, { ...roundInput, portalBoost: true }),
      /already used/,
    );
    await assert.rejects(
      settleMawPilotRound(pilotAccess, {
        ...roundInput,
        requestId: randomUUID(),
      }),
      /balance changed/,
    );
    const { advanceMawExchange, applyMawExchange, mawExchangeView } =
      await import('../src/server/arcade-maw-exchange');
    Object.assign(process.env, {
      ARCADE_MAW_CHARM_EXCHANGE_ENABLED: '1',
      ARCADE_ECONOMY_TEST_ENABLED: '0',
      ARCADE_ECONOMY_TEST_WRITE_API_KEY: 'fixture-write-key',
    });
    await db().arcadeMawPilotWallet.update({
      where: { ownerId: pilotAccess.discordId },
      data: { units: 480n },
    });
    const refillBudget = () =>
      db().dripSyncState.update({
        where: { realmId: realm },
        data: { nextRequestAt: new Date(0) },
      });
    const uglyBotDiscord = '987654321098765432';
    let treasuryDiscord = uglyBotDiscord;
    let treasuryLookupId = treasury;
    let exchangeMember = member;
    let remoteOwner = 90;
    let remoteTreasury = 22230;
    let writes = 0;
    let providerReply:
      'confirmed' | 'created' | 'ambiguous' | 'denied' | 'unchanged' =
      'confirmed';
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      if (init?.method === 'GET') {
        assert.match(url, /members\/search/);
        if (new URL(url).searchParams.get('type') === 'discord-id') {
          return Response.json({
            data: [
              {
                id: treasury,
                credentials: [
                  { oauthProvider: 'discord', oauthAccountId: treasuryDiscord },
                ],
                balances: [
                  { currencyId: currency, balance: String(remoteTreasury) },
                ],
              },
            ],
          });
        }
        return Response.json({
          data: [
            {
              id: exchangeMember,
              balances: [
                { currencyId: currency, balance: String(remoteOwner) },
              ],
            },
            {
              id: treasuryLookupId,
              balances: [
                { currencyId: currency, balance: String(remoteTreasury) },
              ],
            },
          ],
        });
      }
      assert.equal(init?.method, 'PATCH');
      writes++;
      const { amount, recipientId, currencyId } = JSON.parse(
        String(init?.body),
      );
      const senderId = recipientId === treasury ? exchangeMember : treasury;
      assert.equal(
        url,
        `https://api.drip.re/api/v1/realms/${realm}/members/${senderId}/transfer`,
      );
      assert.equal(currencyId, currency);
      assert.equal(amount, 1);
      if (providerReply === 'denied') return Response.json({}, { status: 403 });
      if (providerReply !== 'unchanged') {
        remoteOwner += recipientId === treasury ? -amount : amount;
        remoteTreasury += recipientId === treasury ? amount : -amount;
      }
      if (providerReply === 'ambiguous')
        return Response.json({ success: true });
      if (providerReply === 'created')
        return Response.json({ success: true }, { status: 201 });
      return Response.json({
        id: 'fixture-provider-balance',
        amount,
        senderId,
        recipientId,
        currencyId,
        balance: remoteTreasury,
      });
    };

    try {
      assert.equal(await mawExchangeView(owner), null);
      const request = (direction: 'BUY' | 'SELL', amount = 1) => ({
        action: 'start' as const,
        id: randomUUID(),
        direction,
        amount,
      });
      await assert.rejects(
        applyMawExchange(pilotAccess, request('SELL', 5)),
        /cannot cover/,
      );
      await db().arcadeMawExchange.create({
        data: {
          ownerId: pilotAccess.discordId,
          direction: 'BUY',
          amount: 1,
          revision: 1,
          release: commit,
          ownerBefore: '90',
          treasuryBefore: '22230',
          expiresAt: new Date(Date.now() + 120_000),
        },
      });
      await advanceMawExchange(pilotAccess);
      assert.equal(writes, 0, 'An old quote never authorizes a transfer');
      const buy = request('BUY');
      await refillBudget();
      assert.equal(
        (await applyMawExchange(pilotAccess, buy)).operation.status,
        'QUOTED',
      );
      assert.equal(
        (await applyMawExchange(pilotAccess, buy)).operation.status,
        'QUOTED',
      );
      assert.equal((await mawExchangeView(pilotAccess))?.pending?.id, buy.id);
      assert.equal(writes, 0);
      await assert.rejects(
        settleMawPilotRound(pilotAccess, {
          ...roundInput,
          requestId: randomUUID(),
          revision: 1,
        }),
        /awaiting confirmation/,
      );
      await refillBudget();
      await Promise.all([
        advanceMawExchange(pilotAccess),
        advanceMawExchange(pilotAccess),
      ]);
      assert.equal(
        (await applyMawExchange(pilotAccess, buy)).operation.status,
        'CONFIRMED',
      );
      assert.equal(writes, 1);
      assert.equal(remoteOwner, 89);
      assert.equal((await mawPilotView(pilotAccess))?.balanceUnits, 580);
      assert.equal(
        (await db().arcadeMawPilotWallet.findFirstOrThrow()).backingUnits,
        2_223_100n,
      );

      const sell = request('SELL');
      await refillBudget();
      await applyMawExchange(pilotAccess, sell);
      await refillBudget();
      await advanceMawExchange(pilotAccess);
      assert.equal(
        (await applyMawExchange(pilotAccess, sell)).operation.status,
        'CONFIRMED',
      );
      assert.equal(writes, 2);
      assert.equal(remoteOwner, 90);
      assert.equal((await mawPilotView(pilotAccess))?.balanceUnits, 480);

      const rejected = request('BUY');
      providerReply = 'denied';
      await refillBudget();
      await applyMawExchange(pilotAccess, rejected);
      await refillBudget();
      await advanceMawExchange(pilotAccess);
      assert.equal(
        (await applyMawExchange(pilotAccess, rejected)).operation.status,
        'REJECTED',
      );
      assert.equal((await mawPilotView(pilotAccess))?.balanceUnits, 480);

      const ambiguous = request('BUY');
      providerReply = 'ambiguous';
      await refillBudget();
      await applyMawExchange(pilotAccess, ambiguous);
      await refillBudget();
      await advanceMawExchange(pilotAccess);
      assert.equal(
        (await applyMawExchange(pilotAccess, ambiguous)).operation.status,
        'CONFIRMED',
        'Both balance deltas verify a transfer whose acknowledgment was incomplete',
      );
      assert.equal((await mawPilotView(pilotAccess))?.balanceUnits, 580);
      assert.equal(writes, 4);

      const unchanged = request('BUY');
      providerReply = 'unchanged';
      await refillBudget();
      await applyMawExchange(pilotAccess, unchanged);
      await refillBudget();
      await advanceMawExchange(pilotAccess);
      assert.equal(
        (await applyMawExchange(pilotAccess, unchanged)).operation.status,
        'REVIEW',
        'A complete acknowledgment cannot credit the wallet without the balance change',
      );
      assert.equal((await mawPilotView(pilotAccess))?.balanceUnits, 580);
      await advanceMawExchange(pilotAccess);
      assert.equal(writes, 5, 'Verification never repeats the transfer');
      await db().arcadeMawExchange.update({
        where: { id: unchanged.id },
        data: { authorizedAt: null },
      });
      remoteOwner--;
      remoteTreasury++;
      assert.equal(
        (await mawExchangeView(pilotAccess))?.pending?.status,
        'ARMED',
      );
      await refillBudget();
      await advanceMawExchange(pilotAccess);
      assert.equal(
        (await mawExchangeView(pilotAccess))?.latest?.status,
        'CONFIRMED',
      );
      assert.equal((await mawPilotView(pilotAccess))?.balanceUnits, 680);
      assert.equal(
        writes,
        5,
        'A legacy review checks the original exchange and does not resend it',
      );
      const { applyQuizCredits, quizCreditsView } =
        await import('../src/server/insquigniation-credits');
      assert.equal(await quizCreditsView(pilotAccess), null);
      Object.assign(process.env, {
        ARCADE_QUIZ_REAL_CREDITS_ENABLED: '1',
        ARCADE_QUIZ_RESERVE_CHARM: '30',
      });
      await db().arcadeMawPilotWallet.update({
        where: { ownerId: pilotAccess.discordId },
        data: { units: 10_000n },
      });
      const beforeQuiz = await db().arcadeMawPilotWallet.findFirstOrThrow();
      const quizId = randomUUID();
      const enter = {
        action: 'start',
        id: quizId,
        revision: beforeQuiz.revision,
        bet: 10,
      } as const;
      await refillBudget();
      await assert.rejects(
        applyQuizCredits(pilotAccess, enter),
        /treasury cannot cover this payout/,
      );
      assert.equal(await db().arcadeQuizReserve.count(), 0);
      remoteTreasury += 30;
      await refillBudget();
      const started = await applyQuizCredits(pilotAccess, enter);
      assert.equal(started.balanceUnits, 9000);
      assert.equal(started.run?.phase, 'question');
      assert.deepEqual(Object.keys(started.run!.question!).sort(), [
        'category',
        'options',
        'prompt',
      ]);
      const run = await db().arcadeQuizRun.findUniqueOrThrow({
        where: { id: quizId },
      });
      const questions = (run.state as { questions: { correct: number }[] })
        .questions;
      assert.equal(questions.length, 8);
      assert.equal(
        (await applyQuizCredits(pilotAccess, enter)).balanceUnits,
        9000,
      );
      await assert.rejects(
        applyMawExchange(pilotAccess, request('SELL')),
        /Finish your Real Credits quiz/,
      );
      assert.equal(
        (await mawPilotView(pilotAccess))?.availableBackingUnits,
        Number(beforeQuiz.backingUnits - beforeQuiz.units),
      );
      for (const [index, question] of questions.entries()) {
        const answer = {
          action: 'answer',
          id: quizId,
          index,
          option: question.correct,
        } as const;
        const replies = await Promise.all([
          applyQuizCredits(pilotAccess, answer),
          applyQuizCredits(pilotAccess, answer),
        ]);
        assert.equal(replies[0].run?.correct, index + 1);
        assert.equal(replies[1].run?.correct, index + 1);
        if (index < 7) {
          assert.equal(replies[0].run?.feedback?.correct, true);
          assert.equal(replies[0].balanceUnits, 9000);
          await applyQuizCredits(pilotAccess, {
            action: 'next',
            id: quizId,
            index,
          });
        }
      }
      const won = await quizCreditsView(pilotAccess);
      assert.equal(won?.run?.phase, 'result');
      assert.equal(won?.run?.award, 25);
      assert.equal(won?.balanceUnits, 11_500);
      const afterQuiz = await db().arcadeMawPilotWallet.findFirstOrThrow();
      const quizPool = await db().arcadeQuizReserve.findFirstOrThrow();
      assert.equal(
        afterQuiz.backingUnits - afterQuiz.units,
        beforeQuiz.backingUnits - beforeQuiz.units,
      );
      assert.equal(
        afterQuiz.backingUnits + quizPool.units,
        beforeQuiz.backingUnits + 3000n,
      );
      assert.equal(quizPool.units, 1500n);

      const timed = await applyQuizCredits(pilotAccess, {
        action: 'start',
        id: randomUUID(),
        revision: afterQuiz.revision,
        bet: 10,
      });
      const timedId = timed.run!.id;
      await assert.rejects(
        applyQuizCredits(owner, { action: 'leave', id: timedId }),
        /wallet unavailable/,
      );
      const timedRun = await db().arcadeQuizRun.findUniqueOrThrow({
        where: { id: timedId },
      });
      await db().arcadeQuizRun.update({
        where: { id: timedId },
        data: {
          state: {
            ...(timedRun.state as Record<string, string>),
            deadline: Date.now() - 1,
          },
        },
      });
      const expired = await applyQuizCredits(pilotAccess, {
        action: 'answer',
        id: timedId,
        index: 0,
        option: 0,
      });
      assert.equal(expired.run?.feedback?.selected, null);
      assert.equal(expired.run?.correct, 0);
      process.env.ARCADE_QUIZ_REAL_CREDITS_ENABLED = '0';
      assert.equal((await quizCreditsView(pilotAccess))?.run?.id, timedId);
      const left = await applyQuizCredits(pilotAccess, {
        action: 'leave',
        id: timedId,
      });
      assert.equal(left.run?.left, true);
      assert.equal(left.run?.award, 0);
      assert.equal(left.balanceUnits, 10_500);
      assert.equal(await quizCreditsView(pilotAccess), null);
      assert.equal(writes, 5, 'Quiz settlement does not transfer CHARM');
      Object.assign(process.env, {
        ARCADE_QUIZ_REAL_CREDITS_ENABLED: '1',
        ARCADE_TREASURY_TOP_UP_ENABLED: '1',
        UGLYBOT_BOT_DISCORD_ID: uglyBotDiscord,
      });
      const beforeHigherBet = (await quizCreditsView(pilotAccess))!;
      assert.deepEqual(beforeHigherBet.availableBets, [10, 25, 50, 100]);
      const highBet = {
        action: 'start',
        id: randomUUID(),
        revision: beforeHigherBet.revision,
        bet: 100,
      } as const;
      await refillBudget();
      await assert.rejects(
        applyQuizCredits(pilotAccess, highBet),
        /treasury cannot cover this payout/,
      );
      assert.equal((await quizCreditsView(pilotAccess))?.balanceUnits, 10_500);
      remoteTreasury = 999_996_819_367;
      treasuryDiscord = '777777777777777777';
      await refillBudget();
      await assert.rejects(
        applyQuizCredits(pilotAccess, highBet),
        /verify UglyBot/,
      );
      assert.equal((await quizCreditsView(pilotAccess))?.balanceUnits, 10_500);
      treasuryDiscord = uglyBotDiscord;
      await refillBudget();
      const higherBet = await applyQuizCredits(pilotAccess, highBet);
      assert.equal(higherBet.run?.bet, 100);
      assert.equal(higherBet.balanceUnits, 500);
      assert.equal(
        (await db().arcadeQuizReserve.findFirstOrThrow()).units,
        25_000n,
      );
      await assert.rejects(
        applyQuizCredits(pilotAccess, { ...highBet, bet: 25 }),
        /different bet/,
      );
      await applyQuizCredits(pilotAccess, { action: 'leave', id: highBet.id });
      await db().arcadeMawPilotWallet.update({
        where: { ownerId: pilotAccess.discordId },
        data: { units: 10_000n },
      });
      const higherMaw = (await mawPilotView(pilotAccess))!;
      await refillBudget();
      await settleMawPilotRound(pilotAccess, {
        requestId: randomUUID(),
        revision: higherMaw.revision,
        bet: 10,
        portalBoost: false,
        buyBonus: false,
      });
      const afterHigherMaw = await db().arcadeMawPilotWallet.findFirstOrThrow();
      assert.ok(afterHigherMaw.backingUnits > beforeQuiz.backingUnits);
      assert.equal(
        (await db().arcadeQuizReserve.findFirstOrThrow()).units,
        25_000n,
      );
      const { quizPayout } =
        await import('../src/domain/insquigniation-credits');
      assert.equal(quizPayout(25, 8), 62.5);
      assert.equal(quizPayout(50, 8), 125);
      assert.equal(quizPayout(100, 8), 250);
      assert.equal(writes, 5, 'Treasury backing does not transfer CHARM');
      const activity = (await mawExchangeView(pilotAccess))!.activity;
      const confirmed = await db().arcadeMawExchange.findMany({
        where: { ownerId: pilotAccess.discordId, status: 'CONFIRMED' },
      });
      assert.equal(
        activity.filter((entry) => entry.id.startsWith('exchange-')).length,
        confirmed.length,
      );
      assert.ok(
        activity.some(
          (entry) =>
            entry.action === 'Bought credits' && entry.creditUnits === 100,
        ),
      );
      assert.ok(
        activity.some(
          (entry) =>
            entry.action === 'Sold credits' && entry.debitUnits === 100,
        ),
      );
      assert.ok(
        activity.some(
          (entry) =>
            entry.action === 'Initial CHARM deposit' &&
            entry.creditUnits === 1000,
        ),
      );
      assert.ok(
        activity.some(
          (entry) =>
            entry.action === 'Enter the Maw · Spin' &&
            entry.debitUnits === 1000,
        ),
      );
      assert.ok(
        activity.some(
          (entry) =>
            entry.id === 'quiz-' + quizId &&
            entry.debitUnits === 1000 &&
            entry.creditUnits === 2500,
        ),
      );
      assert.ok(
        activity.some(
          (entry) =>
            entry.id === 'quiz-' + highBet.id &&
            entry.debitUnits === 10_000 &&
            entry.creditUnits === 0 &&
            !entry.inProgress,
        ),
      );
      assert.ok(
        activity.every(
          (entry, index) =>
            index === 0 || activity[index - 1].startedAt >= entry.startedAt,
        ),
      );
      assert.equal(
        await mawExchangeView(owner),
        null,
        'Non-owner cannot read real activity',
      );
      const { applyMinefield, minefieldView, saveMinefieldSettings } =
        await import('../src/server/arcade-minefield');
      const {
        defaultSettings,
        boardMessage,
        minefieldPayout,
        minefieldRewards,
      } = await import('../src/domain/arcade-minefield');
      const { createHash } = await import('node:crypto');
      await db().arcadeMawPilotWallet.update({
        where: { ownerId: pilotAccess.discordId },
        data: { units: 25_000n },
      });
      const mineBefore = await minefieldView(pilotAccess, 'real');
      const mine = {
        action: 'start',
        id: randomUUID(),
        mode: 'real',
        entry: 100,
        hazards: 3,
        revision: mineBefore.revision,
      } as const;
      await assert.rejects(
        applyMinefield(pilotAccess, { ...mine, hazards: 10 }),
        /payout limit/,
      );
      const initialRemote = remoteTreasury;
      // A Discord search can lack the bot credential on a legacy account. The
      // exact DRIP member bound to the wallet still has to match.
      treasuryDiscord = '777777777777777777';
      treasuryLookupId = '9'.repeat(24);
      await refillBudget();
      await assert.rejects(
        applyMinefield(pilotAccess, mine),
        /could not verify the Arcade treasury balance/,
      );
      assert.equal((await minefieldView(pilotAccess, 'real')).balance, 250);
      assert.equal((await minefieldView(pilotAccess, 'real')).round, null);
      treasuryLookupId = treasury;
      remoteTreasury = 10;
      await refillBudget();
      await assert.rejects(applyMinefield(pilotAccess, mine), /cannot cover/);
      assert.equal((await minefieldView(pilotAccess, 'real')).balance, 250);
      remoteTreasury = initialRemote;
      await refillBudget();
      const enteredMine = await applyMinefield(pilotAccess, mine);
      assert.equal(enteredMine.balance, 150);
      assert.equal(enteredMine.round?.proof, null);
      assert.deepEqual(enteredMine.round?.discoveries, []);
      assert.equal((await applyMinefield(pilotAccess, mine)).balance, 150);
      assert.equal(
        (await minefieldView(pilotAccess, 'real')).round?.commitment,
        enteredMine.round?.commitment,
      );
      assert.equal((await minefieldView(owner, 'real')).round, null);
      await assert.rejects(
        applyMinefield(owner, {
          action: 'dig',
          id: mine.id,
          index: 0,
          step: 0,
        }),
        /Round unavailable/,
      );
      await assert.rejects(
        applyMawExchange(pilotAccess, request('SELL')),
        /Portal Hunt/,
      );
      await assert.rejects(
        settleMawPilotRound(pilotAccess, {
          requestId: randomUUID(),
          revision: enteredMine.revision,
          bet: 5,
          portalBoost: false,
          buyBonus: false,
        }),
        /Portal Hunt/,
      );
      await assert.rejects(
        applyQuizCredits(pilotAccess, {
          action: 'start',
          id: randomUUID(),
          revision: enteredMine.revision,
          bet: 10,
        }),
        /Portal Hunt/,
      );

      const record = await db().arcadeMinefieldRound.findUniqueOrThrow({
        where: { id: mine.id },
      });
      const committed =
        record.board as import('../src/domain/arcade-minefield').MinefieldProof;
      const hidden = committed.hazards;
      const safe = Array.from({ length: 25 }, (_, index) => index).filter(
        (index) => !hidden.includes(index),
      );
      assert.equal(hidden.length, 3);
      assert.equal(new Set(hidden).size, 3);
      const dig = (index: number, step: number) =>
        applyMinefield(pilotAccess, {
          action: 'dig',
          id: mine.id,
          index,
          step,
        });
      const retries = await Promise.all([dig(safe[0], 0), dig(safe[0], 0)]);
      assert.ok(
        retries.every(
          (reply) =>
            reply.round?.opened.length === 1 &&
            !reply.round.proof &&
            reply.round.discoveries.length === 1,
        ),
      );
      await saveMinefieldSettings(pilotAccess, {
        ...defaultSettings,
        enabled: false,
        targetBps: 7000,
      });
      let mined = retries[0];
      for (let step = 1; step < safe.length; step++)
        mined = await dig(safe[step], step);
      const revealed = mined.round!.discoveries;
      assert.equal(revealed.length, safe.length);
      assert.deepEqual(
        revealed.map((item) => item.index),
        safe,
      );
      const adjustment = committed.squigs!.reduce(
        (total, squig) => total + minefieldRewards[squig.tier].adjustment,
        0,
      );
      const expected = minefieldPayout(
        10_000n,
        3,
        safe.length,
        9500,
        adjustment,
      );
      assert.ok(expected <= record.maxAwardUnits);
      assert.equal(
        Math.round(revealed.reduce((sum, item) => sum + item.added, 0) * 100),
        Number(expected),
      );
      assert.equal(mined.round?.status, 'CLEARED');
      assert.equal(mined.round?.award, Number(expected) / 100);
      assert.equal(mined.balance, 150 + Number(expected) / 100);
      assert.equal(
        (await dig(safe.at(-1)!, safe.length - 1)).balance,
        mined.balance,
      );
      const proof = mined.round!.proof!;
      assert.equal(
        createHash('sha256')
          .update(
            boardMessage(mine.id, proof.nonce, proof.hazards, proof.squigs),
          )
          .digest('hex'),
        enteredMine.round?.commitment,
      );
      const mineHistory = (await mawExchangeView(pilotAccess))!.activity;
      assert.ok(
        mineHistory.some(
          (entry) =>
            entry.id === 'mine-' + mine.id &&
            entry.debitUnits === 10_000 &&
            entry.creditUnits === Number(expected),
        ),
      );
      await assert.rejects(
        applyMinefield(pilotAccess, {
          ...mine,
          id: randomUUID(),
          revision: mined.revision,
        }),
        /paused/,
      );
      await saveMinefieldSettings(pilotAccess, defaultSettings);

      process.env.ARCADE_PERSISTENT_PRACTICE_ENABLED = '1';
      const practiceBefore = await minefieldView(pilotAccess, 'practice');
      await applyPracticeOperation(pilotAccess, {
        kind: 'FUND',
        revision: practiceBefore.revision,
        amount: 500,
        confirm: 'PRACTICE_ONLY',
      });
      const practiceFunded = await minefieldView(pilotAccess, 'practice');
      const practiceMine = {
        ...mine,
        mode: 'practice',
        id: randomUUID(),
        entry: 25,
        hazards: 5,
        revision: practiceFunded.revision,
      } as const;
      await assert.rejects(
        applyMinefield(pilotAccess, practiceMine),
        /Finish the current Maw Practice bonus/,
      );
      await db().arcadePracticeWallet.update({
        where: { ownerId: pilotAccess.discordId },
        data: { gameState: emptyPracticeState() },
      });
      await applyMinefield(pilotAccess, practiceMine);
      const practiceRecord = await db().arcadeMinefieldRound.findUniqueOrThrow({
        where: { id: practiceMine.id },
      });
      const practiceHazards = (practiceRecord.board as { hazards: number[] })
        .hazards;
      await assert.rejects(
        applyMinefield(pilotAccess, {
          action: 'cashout',
          id: practiceMine.id,
          step: 0,
        }),
        /Find a Squig/,
      );
      const hit = await applyMinefield(pilotAccess, {
        action: 'dig',
        id: practiceMine.id,
        step: 0,
        index: practiceHazards[0],
      });
      assert.equal(hit.round?.status, 'HAZARD');
      assert.equal(hit.round?.award, 0);
      assert.equal(hit.balance, practiceFunded.balance - 25);
      const second = {
        ...practiceMine,
        id: randomUUID(),
        revision: hit.revision,
      };
      await applyMinefield(pilotAccess, second);
      const secondRow = await db().arcadeMinefieldRound.findUniqueOrThrow({
        where: { id: second.id },
      });
      const blockedTiles = (secondRow.board as { hazards: number[] }).hazards;
      const safeIndex = Array.from({ length: 25 }, (_, index) => index).find(
        (index) => !blockedTiles.includes(index),
      )!;
      const practiced = await applyMinefield(pilotAccess, {
        action: 'dig',
        id: second.id,
        step: 0,
        index: safeIndex,
      });
      const secure = { action: 'cashout', id: second.id, step: 1 } as const;
      const paid = await Promise.all([
        applyMinefield(pilotAccess, secure),
        applyMinefield(pilotAccess, secure),
      ]);
      assert.ok(
        paid.every(
          (reply) =>
            reply.round?.status === 'CASHED_OUT' &&
            reply.balance === practiced.balance + practiced.round!.payout,
        ),
      );
      assert.equal(
        (await minefieldView(pilotAccess, 'real')).balance,
        mined.balance,
      );
      assert.equal(
        writes,
        5,
        'Minefield payouts use the local Arcade wallet and do not call a DRIP write',
      );
      console.log(
        'Malformed Minefield Real Credits and Practice PostgreSQL fixture: PASS',
      );
      const { applyHigher, higherView, saveHigherSettings } =
        await import('../src/server/arcade-higher');
      const { defaultHigherSettings, higherProof, higherState } =
        await import('../src/domain/arcade-higher');
      const prepareHigher = async (id: string, next: number) => {
        const row = await db().arcadeHigherRound.findUniqueOrThrow({
          where: { id },
        });
        const state = higherState.parse(row.state);
        const nonce = 'ab'.repeat(32);
        const hash = createHash('sha256')
          .update(higherProof(id, row.deckId, 0, 1, next, nonce))
          .digest('hex');
        await db().arcadeHigherRound.update({
          where: { id },
          data: {
            state: {
              ...state,
              initial: 1,
              current: 1,
              pending: { id: next, nonce, hash },
            },
            encountered: [1],
          },
        });
        return hash;
      };
      const beforeHigher = await higherView(pilotAccess, 'real');
      const startHigher = {
        action: 'start',
        mode: 'real',
        id: randomUUID(),
        entry: 10,
        revision: beforeHigher.revision,
      } as const;
      const entriesHigher = await Promise.all([
        applyHigher(pilotAccess, startHigher),
        applyHigher(pilotAccess, startHigher),
      ]);
      assert.ok(
        entriesHigher.every(
          (reply) => reply.balance === beforeHigher.balance - 10,
        ),
      );
      const commitment = await prepareHigher(startHigher.id, 4);
      const inspectedHigher = await higherView(pilotAccess, 'real');
      assert.equal(inspectedHigher.round?.commitment, commitment);
      assert.deepEqual(inspectedHigher.round?.history, []);
      assert.equal(inspectedHigher.archive.count, 1);
      assert.equal((await higherView(owner, 'real')).round, null);
      await assert.rejects(
        applyHigher(owner, {
          action: 'predict',
          id: startHigher.id,
          step: 0,
          direction: 'lower',
        }),
        /unavailable/,
      );
      await assert.rejects(
        applyMawExchange(pilotAccess, request('SELL')),
        /Higher or Uglier/,
      );
      await assert.rejects(
        applyMinefield(pilotAccess, {
          ...mine,
          id: randomUUID(),
          revision: inspectedHigher.revision,
        }),
        /Higher or Uglier/,
      );
      await assert.rejects(
        applyHigher(pilotAccess, {
          action: 'collect',
          id: startHigher.id,
          step: 0,
        }),
        /correct prediction/,
      );
      await saveHigherSettings(pilotAccess, {
        ...defaultHigherSettings,
        enabled: false,
        predictions: 1,
      });
      const choice = {
        action: 'predict',
        id: startHigher.id,
        step: 0,
        direction: 'lower',
      } as const;
      const reveals = await Promise.all([
        applyHigher(pilotAccess, choice),
        applyHigher(pilotAccess, choice),
      ]);
      const earned = reveals[0].round!.gross;
      assert.equal(
        earned,
        inspectedHigher.round!.options.find((op) => op.direction === 'lower')
          ?.gross,
      );
      assert.ok(
        reveals.every(
          (reply) =>
            reply.round?.history.length === 1 &&
            reply.round.history[0].hash === commitment &&
            reply.round.current.tokenId === 4 &&
            reply.round.status === 'ACTIVE' &&
            reply.round.limit === 20,
        ),
      );
      const collectHigher = {
        action: 'collect',
        id: startHigher.id,
        step: 1,
      } as const;
      const settledHigher = await Promise.all([
        applyHigher(pilotAccess, collectHigher),
        applyHigher(pilotAccess, collectHigher),
      ]);
      assert.ok(
        settledHigher.every(
          (reply) =>
            reply.round?.award === earned &&
            reply.balance ===
              Math.round((beforeHigher.balance - 10 + earned) * 100) / 100,
        ),
      );
      const higherActivity = (await mawExchangeView(
        pilotAccess,
      ))!.activity.find((item) => item.id === 'higher-' + startHigher.id);
      assert.equal(higherActivity?.debitUnits, 1000);
      assert.equal(higherActivity?.creditUnits, Math.round(earned * 100));

      await saveHigherSettings(pilotAccess, defaultHigherSettings);
      const practiceHigher = await higherView(pilotAccess, 'practice');
      const practiceEntry = {
        ...startHigher,
        id: randomUUID(),
        mode: 'practice',
        revision: practiceHigher.revision,
      } as const;
      await applyHigher(pilotAccess, practiceEntry);
      await prepareHigher(practiceEntry.id, 69);
      const auto = await applyHigher(pilotAccess, {
        action: 'predict',
        id: practiceEntry.id,
        step: 0,
        direction: 'higher',
      });
      assert.equal(auto.round?.status, 'LIMIT');
      assert.equal(auto.round?.current.legendary, true);
      assert.ok(auto.round!.award > 0);
      assert.equal(auto.archive.legendary, 1);
      assert.equal(
        auto.balance,
        practiceHigher.balance - 10 + auto.round!.award,
      );
      const lossEntry = {
        ...practiceEntry,
        id: randomUUID(),
        revision: auto.revision,
      };
      await applyHigher(pilotAccess, lossEntry);
      await prepareHigher(lossEntry.id, 4);
      const lostHigher = await applyHigher(pilotAccess, {
        action: 'predict',
        id: lossEntry.id,
        step: 0,
        direction: 'higher',
      });
      assert.equal(lostHigher.round?.status, 'LOST');
      assert.equal(lostHigher.round?.award, 0);
      assert.equal(lostHigher.balance, auto.balance - 10);
      await saveHigherSettings(pilotAccess, {
        ...defaultHigherSettings,
        entries: [1, 10],
        payoutLimit: 11,
      });
      const cappedEntry = {
        ...practiceEntry,
        id: randomUUID(),
        revision: lostHigher.revision,
      };
      await applyHigher(pilotAccess, cappedEntry);
      await prepareHigher(cappedEntry.id, 4);
      const cappedQuote = await higherView(pilotAccess, 'practice');
      assert.equal(
        cappedQuote.round?.options.find(
          (option) => option.direction === 'higher',
        )?.gross,
        null,
      );
      const capped = await applyHigher(pilotAccess, {
        action: 'predict',
        id: cappedEntry.id,
        step: 0,
        direction: 'lower',
      });
      assert.equal(capped.round?.status, 'LIMIT');
      assert.equal(
        capped.round?.award,
        cappedQuote.round?.options.find(
          (option) => option.direction === 'lower',
        )?.gross,
      );
      assert.equal(
        capped.balance,
        lostHigher.balance - 10 + capped.round!.award,
      );
      assert.equal(
        (await higherView(pilotAccess, 'real')).balance,
        settledHigher[0].balance,
      );
      assert.equal(
        writes,
        5,
        'Higher or Uglier uses local Credits and only reads DRIP for backing',
      );
      await saveHigherSettings(pilotAccess, defaultHigherSettings);
      const { openPracticeWallet } =
        await import('../src/server/arcade-practice-bank');
      const { applyQuizPractice, quizPracticeView } =
        await import('../src/server/insquigniation-credits');
      const crossPlayer = { ...owner, discordId: '334455667788990022' };
      const setPracticeThreshold = () =>
        db().arcadePracticeWallet.update({
          where: { ownerId: crossPlayer.discordId },
          data: { units: 80n },
        });
      await openPracticeWallet(crossPlayer);
      await setPracticeThreshold();
      const startPracticeQuiz = {
        action: 'start',
        id: randomUUID(),
        bet: 10,
        revision: (await practiceWalletView(crossPlayer)).state.revision,
      } as const;
      const openedQuiz = await applyQuizPractice(
        crossPlayer,
        startPracticeQuiz,
      );
      assert.equal(openedQuiz?.balanceUnits, 0);
      assert.equal(openedQuiz?.run?.phase, 'question');
      await openPracticeWallet(crossPlayer);
      assert.equal(
        (await practiceWalletView(crossPlayer)).state.balance,
        0,
        'An active quiz defers the reset',
      );
      assert.equal(
        (await quizPracticeView(crossPlayer))?.run?.id,
        startPracticeQuiz.id,
      );
      await assert.rejects(
        applyPracticeOperation(crossPlayer, {
          kind: 'SPIN',
          bet: 5,
          revision: openedQuiz!.revision,
        }),
        /Practice interview/,
      );
      const leaveQuiz = { action: 'leave', id: startPracticeQuiz.id } as const;
      const quizSettled = await Promise.all([
        applyQuizPractice(crossPlayer, leaveQuiz),
        applyQuizPractice(crossPlayer, leaveQuiz),
      ]);
      assert.ok(quizSettled.every((reply) => reply?.balanceUnits === 100000));
      const quizWinId = randomUUID();
      const quizWin = await applyQuizPractice(crossPlayer, {
        action: 'start',
        id: quizWinId,
        bet: 10,
        revision: quizSettled[0]!.revision,
      });
      const quizRow = await db().arcadePracticeQuizRun.findUniqueOrThrow({
        where: { id: quizWinId },
      });
      const answers = (quizRow.state as { questions: { correct: number }[] })
        .questions;
      assert.equal(quizWin?.balanceUnits, 99000);
      for (const [index, question] of answers.entries()) {
        await applyQuizPractice(crossPlayer, {
          action: 'answer',
          id: quizWinId,
          index,
          option: question.correct,
        });
        if (index < answers.length - 1)
          await applyQuizPractice(crossPlayer, {
            action: 'next',
            id: quizWinId,
            index,
          });
      }
      assert.equal((await quizPracticeView(crossPlayer))?.run?.award, 25);
      assert.equal((await practiceWalletView(crossPlayer)).state.balance, 1015);

      await setPracticeThreshold();
      const resetMine = {
        ...practiceMine,
        id: randomUUID(),
        entry: 10,
        hazards: 3,
        revision: (await practiceWalletView(crossPlayer)).state.revision,
      };
      await applyMinefield(crossPlayer, resetMine);
      assert.equal((await practiceWalletView(crossPlayer)).state.balance, 0);
      const leftMine = await applyMinefield(crossPlayer, {
        action: 'leave',
        id: resetMine.id,
        step: 0,
      });
      assert.equal(leftMine.balance, 1000);
      await setPracticeThreshold();
      const resetHigher = {
        ...practiceEntry,
        id: randomUUID(),
        revision: leftMine.revision,
      };
      await applyHigher(crossPlayer, resetHigher);
      assert.equal((await practiceWalletView(crossPlayer)).state.balance, 0);
      const leftHigher = await applyHigher(crossPlayer, {
        action: 'leave',
        id: resetHigher.id,
        step: 0,
      });
      assert.equal(leftHigher.balance, 1000);
      assert.equal(
        (await practiceWalletView(crossPlayer)).entries.filter(
          (entry) => entry.kind === 'RESET',
        ).length,
        4,
      );
      assert.equal(
        (await higherView(pilotAccess, 'real')).balance,
        settledHigher[0].balance,
      );
      const nudge = {
        kind: 'MAW_ROUND',
        requestId: randomUUID(),
        revision: leftHigher.revision,
        bet: 5,
        portalBoost: true,
        buyBonus: false,
      } as const;
      const [firstNudge, repeatedNudge] = await Promise.all([
        applyPracticeOperation(crossPlayer, nudge),
        applyPracticeOperation(crossPlayer, nudge),
      ]);
      assert.deepEqual(
        firstNudge,
        repeatedNudge,
        'A repeated nudge request cannot debit twice',
      );
      const afterNudge = await practiceWalletView(crossPlayer);
      assert.equal(afterNudge.state.revision, leftHigher.revision + 1);
      assert.equal(afterNudge.entries[0].kind, 'MAW_ROUND');
      assert.equal(afterNudge.entries[0].stake, 6.25);
      assert.equal(
        (await minefieldView(crossPlayer, 'practice')).balance,
        afterNudge.state.balance,
      );
      assert.equal(
        (await higherView(pilotAccess, 'real')).balance,
        settledHigher[0].balance,
      );
      await assert.rejects(
        applyPracticeOperation(crossPlayer, {
          ...nudge,
          requestId: randomUUID(),
        }),
        /wallet changed/i,
      );
      console.log(
        'Current Maw cabinet Practice settlement, replay and isolation: PASS',
      );
      console.log(
        'Shared 1,000-Credit Practice reset across all four games: PASS',
      );
      console.log(
        'Higher or Uglier settlement, proof, privacy and both wallets: PASS',
      );
      console.log('InSquigniation Real Credits PostgreSQL fixture: PASS');
      const { openHolderRealWallet } =
        await import('../src/server/arcade-maw-pilot');
      const { assertArcadeCoverage, arcadeLiabilities } =
        await import('../src/server/arcade-treasury');
      const holderAccesses = [];
      for (const [index, holderMember] of [
        '4'.repeat(24),
        '5'.repeat(24),
      ].entries()) {
        const holder = await db().collector.create({
          data: {
            slug: 'arcade-holder-fixture-' + index,
            discordTrackingConsent: true,
          },
        });
        await db().dripIdentity.create({
          data: {
            collectorId: holder.id,
            realmId: realm,
            dripMemberId: holderMember,
            status: 'RESOLVED',
          },
        });
        holderAccesses.push({
          collectorId: holder.id,
          discordId: '55555555555555555' + index,
          practiceId: 'fixture-holder-' + index,
        });
      }
      const [first, other] = holderAccesses;
      const [firstWallet, otherWallet] = await Promise.all(
        holderAccesses.map(openHolderRealWallet),
      );
      assert.equal(firstWallet?.backingUnits, 0n);
      assert.equal(otherWallet?.units, 0n);
      assert.equal((await mawExchangeView(first))?.balanceUnits, 0);
      exchangeMember = firstWallet!.memberId;
      remoteOwner = 100;
      remoteTreasury = 20_000_000;
      providerReply = 'created';
      await refillBudget();
      assert.equal((await mawExchangeView(first, true))?.charmBalance, '100');
      await refillBudget();
      const firstBuy = request('BUY');
      await applyMawExchange(first, firstBuy);
      assert.equal((await mawExchangeView(other))?.treasuryStatus, 'settling');
      await assert.rejects(
        applyMawExchange(other, request('BUY')),
        /treasury.*settling/i,
      );
      const providerWrites = writes;
      await refillBudget();
      const firstAdvance = advanceMawExchange(first);
      for (let pass = 0; pass < 15; pass++) {
        await delay(50);
        await refillBudget();
      }
      await firstAdvance;
      assert.equal(writes, providerWrites + 1);
      const settledPurchase = await db().arcadeMawExchange.findUniqueOrThrow({
        where: { id: firstBuy.id },
      });
      assert.equal(settledPurchase.providerStatus, 201);
      assert.equal(settledPurchase.responseId, null);
      assert.equal(settledPurchase.status, 'CONFIRMED');
      assert.equal((await mawExchangeView(other))?.treasuryStatus, 'ready');
      assert.equal((await mawExchangeView(first))?.balanceUnits, 100);
      assert.equal((await mawExchangeView(other))?.balanceUnits, 0);
      assert.equal(
        (await arcadeLiabilities(db(), firstWallet!)).deposits,
        100n,
      );
      await assert.rejects(
        db().$transaction((tx) =>
          assertArcadeCoverage(
            tx,
            firstWallet!,
            101n,
            BigInt(remoteTreasury) * 10n ** 18n,
            100n,
          ),
        ),
        /holder Arcade payout reserve/,
      );
      await assert.rejects(
        applyMawExchange(first, {
          action: 'reconcile',
          id: firstBuy.id,
          transactionId: 'e'.repeat(24),
          reviewed: true,
        }),
        /review unavailable/,
      );
      const withdrawal = { ...first, practiceId: 'withdrawal' };
      await assert.rejects(
        applyMawExchange(withdrawal, request('BUY')),
        /require Arcade access/,
      );
      const sale = request('SELL');
      providerReply = 'confirmed';
      await refillBudget();
      await applyMawExchange(withdrawal, sale);
      await refillBudget();
      await advanceMawExchange(withdrawal);
      assert.equal(writes, providerWrites + 2);
      assert.equal(remoteOwner, 100);
      assert.equal((await mawExchangeView(first))?.balanceUnits, 0);
      assert.equal((await arcadeLiabilities(db(), firstWallet!)).deposits, 0n);
      console.log(
        'Holder Arcade wallet isolation, reserve cap and exchange settlement: PASS',
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
    const { weeklyArcadeLeaderboards } =
      await import('../src/server/arcade-leaderboards');
    const leaderboardPlayer = {
      ...owner,
      discordId: '777777777777777777',
    };
    await db().arcadePracticeWallet.create({
      data: {
        ownerId: leaderboardPlayer.discordId,
        gameState: emptyPracticeState(),
      },
    });
    const cutoff = new Date('2025-11-03T01:00:00Z');
    const previousWeek = new Date(cutoff.getTime() - 1);
    const nextWeek = new Date('2025-11-10T01:00:00Z');
    const springCutoff = new Date('2025-03-10T00:00:00Z');
    const quizState = {
      questions: [{ correct: 0 }, { correct: 2 }, { correct: 1 }],
      answers: [0, 2, null],
    };
    await db().arcadePracticeQuizRun.createMany({
      data: [
        { closedAt: previousWeek, state: quizState },
        { closedAt: cutoff, state: quizState },
        { closedAt: cutoff, state: { ...quizState, answers: [0] } },
        { closedAt: null, state: { ...quizState, answers: [0, 2, 1] } },
      ].map((run) => ({
        id: randomUUID(),
        ownerId: leaderboardPlayer.discordId,
        stakeUnits: 40n,
        createdAt: previousWeek,
        ...run,
      })),
    });
    await db().arcadePracticeEntry.create({
      data: {
        ownerId: leaderboardPlayer.discordId,
        revision: 1,
        kind: 'SPIN',
        stakeUnits: 40n,
        awardUnits: 160n,
        balanceUnits: 160n,
        request: { kind: 'SPIN' },
        response: {},
        createdAt: cutoff,
      },
    });
    const hunt = {
      ownerId: leaderboardPlayer.discordId,
      practice: true,
      entryUnits: 40n,
      awardUnits: 150n,
      maxAwardUnits: 200n,
      hazards: 3,
      targetBps: 9500,
      status: 'CASHED_OUT',
      board: {},
      commitment: 'e'.repeat(64),
      createdAt: previousWeek,
      closedAt: cutoff,
    };
    await db().arcadeMinefieldRound.create({
      data: { ...hunt, id: randomUUID() },
    });
    const deck = await db().arcadeHigherDeck.findFirstOrThrow();
    await db().arcadeHigherRound.create({
      data: {
        id: randomUUID(),
        ownerId: leaderboardPlayer.discordId,
        practice: true,
        entryUnits: 40n,
        maxAwardUnits: 200n,
        status: 'LOST',
        correct: 4,
        attempts: 5,
        encountered: [1, 2, 3, 4, 5, 6],
        state: {},
        deckId: deck.id,
        createdAt: previousWeek,
        closedAt: cutoff,
      },
    });
    const previous = await weeklyArcadeLeaderboards(
      leaderboardPlayer,
      'practice',
      previousWeek,
    );
    assert.equal(previous.resetsAt, cutoff.toISOString());
    assert.deepEqual(
      previous.entries.map(({ game, score }) => [game, score]),
      [['quiz', 2]],
    );
    const current = await weeklyArcadeLeaderboards(
      leaderboardPlayer,
      'practice',
      cutoff,
    );
    assert.equal(current.resetsAt, nextWeek.toISOString());
    assert.deepEqual(
      current.entries.map(({ game, score }) => [game, score]),
      [
        ['higher', 4],
        ['hunt', 3.75],
        ['maw', 20],
        ['quiz', 2],
      ],
    );
    assert.ok(
      current.entries.every(
        (entry) => entry.rank === 1 && entry.viewer && entry.name === null,
      ),
    );
    assert.deepEqual(
      (await weeklyArcadeLeaderboards(leaderboardPlayer, 'real', cutoff))
        .entries,
      [],
    );
    assert.equal(
      (
        await weeklyArcadeLeaderboards(
          leaderboardPlayer,
          'practice',
          new Date(springCutoff.getTime() - 1),
        )
      ).resetsAt,
      springCutoff.toISOString(),
    );
    console.log('Weekly Arcade rankings and Eastern DST cutoffs: PASS');
    console.log('Arcade two-way CHARM exchange PostgreSQL fixture: PASS');
    console.log('Arcade CHARM pilot PostgreSQL fixture: PASS');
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
