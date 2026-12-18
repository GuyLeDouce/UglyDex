// Dedicated disposable PostgreSQL fixture. No external DB or DRIP credentials.
import { fixturePostgres } from './test-postgres';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:net';

import { emptyPracticeState } from '../src/domain/arcade-practice-ledger';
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
  const originalFetch = globalThis.fetch;
  try {
    const { hash } = await import('../src/domain/events');
    const realm = 'a'.repeat(24);
    const currency = 'b'.repeat(24);
    const member = 'c'.repeat(24);
    const treasury = 'd'.repeat(24);
    const commit = 'f'.repeat(40);

    Object.assign(process.env, {
      APP_COMMIT: commit,
      DRIP_REALM_ID: realm,
      DRIP_REALM_POINT_ID: currency,
      DRIP_READ_API_KEY: 'fixture-read-key',
      ARCADE_ECONOMY_TEST_RECIPIENT_DRIP_ID: treasury,
      ARCADE_MAW_CHARM_PILOT_ENABLED: '1',
      ARCADE_TREASURY_TOP_UP_ENABLED: '1',
      ARCADE_MAW_PILOT_RESERVE_CHARM: '22220',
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
    const refillBudget = () =>
      db().dripSyncState.update({
        where: { realmId: realm },
        data: { nextRequestAt: new Date(0) },
      });
    const uglyBotDiscord = '987654321098765432';

    process.env.UGLYBOT_BOT_DISCORD_ID = uglyBotDiscord;
    let remoteTreasury = 0;
    globalThis.fetch = async (input, init) => {
      assert.equal(init?.method, 'GET');
      assert.match(String(input), /members\/search/);
      return Response.json({
        data: [
          {
            id: treasury,
            credentials: [
              { oauthProvider: 'discord', oauthAccountId: uglyBotDiscord },
            ],
            balances: [
              { currencyId: currency, balance: String(remoteTreasury) },
            ],
          },
        ],
      });
    };
    const collector = await db().collector.create({
      data: { slug: 'winner-real', discordTrackingConsent: true },
    });
    const first = {
      collectorId: collector.id,
      discordId: '555555555555555555',
      practiceId: 'w' + 'b'.repeat(19),
    };
    await db().dripIdentity.create({
      data: {
        collectorId: collector.id,
        realmId: realm,
        dripMemberId: member,
        status: 'RESOLVED',
        firstObservedAt: new Date(0),
      },
    });
    const { openHolderRealWallet } =
      await import('../src/server/arcade-maw-pilot');
    assert.ok(await openHolderRealWallet(first));
    // Closed synthetic week, entirely on loopback Postgres and the fixture DRIP reader.
    const { runArcadePrizes } = await import('../src/server/arcade-prizes');
    const { createHash } = await import('node:crypto');
    const reset = new Date('2025-03-10T00:00:00Z');
    const finished = new Date(+reset - 1);
    const connected = await db().collector.create({
      data: { slug: 'prize-player', discordTrackingConsent: true },
    });
    const discord = '666666666666666666';
    const practiceKey =
      'w' +
      createHash('sha256')
        .update(connected.id)
        .digest('base64url')
        .slice(0, 19);
    for (const [collectorId, externalId] of [
      [connected.id, discord],
      [first.collectorId, first.discordId],
    ]) {
      await db().externalIdentity.create({
        data: {
          collectorId,
          provider: 'DISCORD',
          externalId,
          linkedAt: finished,
          authenticatedAt: finished,
        },
      });
    }
    await db().dripIdentity.create({
      data: {
        collectorId: connected.id,
        realmId: realm,
        dripMemberId: '6'.repeat(24),
        status: 'RESOLVED',
        firstObservedAt: finished,
      },
    });
    const disconnected = 'w' + 'a'.repeat(19);
    for (const ownerId of [practiceKey, disconnected]) {
      await db().arcadePracticeWallet.create({
        data: { ownerId, gameState: emptyPracticeState(), units: 8000n },
      });
    }
    for (const ownerId of [practiceKey, disconnected, first.discordId]) {
      const practice = ownerId !== first.discordId;
      await db().arcadeMinefieldRound.create({
        data: {
          ownerId,
          id: randomUUID(),
          practice,
          entryUnits: 80n,
          awardUnits: 160n,
          maxAwardUnits: 200n,
          hazards: 3,
          targetBps: 9500,
          status: 'CASHED_OUT',
          board: {},
          commitment: 'e'.repeat(64),
          createdAt: finished,
          closedAt: finished,
        },
      });
    }
    await db().arcadePrizeSchedule.update({
      where: { id: 1 },
      data: { nextReset: reset },
    });
    Object.assign(process.env, {
      ARCADE_REAL_HOLDERS_ENABLED: '1',
      ARCADE_HOLDER_RESERVE_CHARM: '10000000',
    });
    await refillBudget();
    remoteTreasury = 0;
    const batch = await runArcadePrizes();
    assert.equal(batch.paid, 1);
    assert.equal(batch.reset.toISOString(), '2025-03-17T00:00:00.000Z');
    assert.equal(
      (
        await db().arcadePracticeWallet.findUniqueOrThrow({
          where: { ownerId: disconnected },
        })
      ).units,
      16000n,
    );
    assert.equal(
      await db().arcadeWeeklyPrize.count({ where: { paidAt: null } }),
      2,
    );
    remoteTreasury = 20000000;
    await refillBudget();
    await db().arcadeWeeklyPrize.updateMany({
      where: { paidAt: null },
      data: { retryAt: finished },
    });
    const retries = await Promise.all([runArcadePrizes(), runArcadePrizes()]);
    assert.equal(retries[0].paid + retries[1].paid, 2);
    assert.equal(
      (
        await db().arcadeMawPilotWallet.findUniqueOrThrow({
          where: { ownerId: discord },
        })
      ).units,
      25000n,
    );
    assert.equal(
      (
        await db().arcadeMawPilotWallet.findUniqueOrThrow({
          where: { ownerId: first.discordId },
        })
      ).units,
      200000n,
    );
    assert.equal(
      (
        await db().arcadePracticeWallet.findUniqueOrThrow({
          where: { ownerId: practiceKey },
        })
      ).units,
      8000n,
    );
    assert.equal(
      await db().arcadeWeeklyPrize.count({ where: { resetAt: reset } }),
      3,
    );

    console.log(
      'Weekly split, verified new wallet, backing and concurrent prize retries: PASS',
    );
    const { weeklyArcadeLeaderboards, personalArcadePrizes } =
      await import('../src/server/arcade-leaderboards');
    // Crossing the fall DST change must not skip the final hour.
    const fall = new Date('2025-11-03T01:00:00Z');
    const last = new Date(+fall - 1);
    const access = { ...first, practiceId: disconnected };
    const entrants = Array.from(
      { length: 11 },
      (_, i) => 'w' + String(i).padStart(19, '0'),
    );
    await db().arcadePracticeWallet.createMany({
      data: entrants.map((ownerId) => ({
        ownerId,
        gameState: emptyPracticeState(),
      })),
    });
    await db().arcadePracticeQuizRun.createMany({
      data: [...entrants, entrants[0], disconnected].map((ownerId, i) => ({
        ownerId,
        id: randomUUID(),
        stakeUnits: 80n,
        state: {
          questions: [{ correct: 1 }, { correct: 0 }],
          answers: i === 12 ? [1, 0] : [1],
        },
        createdAt: last,
        closedAt: i === 12 ? fall : last,
      })),
    });
    await db().arcadePracticeEntry.create({
      data: {
        ownerId: disconnected,
        revision: 2,
        kind: 'SPIN',
        stakeUnits: 8n,
        awardUnits: 80n,
        balanceUnits: 16000n,
        request: {},
        response: {},
        createdAt: last,
      },
    });
    await db().arcadePracticeWallet.update({
      where: { ownerId: disconnected },
      data: { revision: 2 },
    });
    const practiceBoard = await weeklyArcadeLeaderboards(
      access,
      'practice',
      last,
    );
    assert.equal(
      practiceBoard.entries.filter((row) => row.game === 'quiz').length,
      11,
    );
    assert.equal(practiceBoard.resetsAt, fall.toISOString());
    await db().arcadePrizeSchedule.update({
      where: { id: 1 },
      data: { nextReset: fall },
    });
    assert.equal((await runArcadePrizes()).paid, 12);
    const quiz = await db().arcadeWeeklyPrize.findMany({
      where: { game: 'quiz', resetAt: fall },
    });
    assert.equal(quiz.length, 11);
    assert.ok(
      quiz.every(
        (p) =>
          p.tied === 11 && p.paidAt && (p.units === 1454n || p.units === 1455n),
      ),
    );
    assert.equal(
      quiz.reduce((sum, p) => sum + p.units, 0n),
      16000n,
    );
    const mine = await personalArcadePrizes(access, true);
    assert.equal(mine.length, 2);
    assert.equal(mine[0].game, 'maw');
    assert.equal(mine[0].units, 16000n);
    assert.equal(
      (await runArcadePrizes()).paid,
      1,
      'exact cutoff belongs to the next week',
    );
    assert.equal(
      (await runArcadePrizes()).paid,
      0,
      'an empty week creates no payouts',
    );
    console.log(
      'Eleven-way tie, exact boundary, empty weeks and private receipts: PASS',
    );
  } finally {
    globalThis.fetch = originalFetch;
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
