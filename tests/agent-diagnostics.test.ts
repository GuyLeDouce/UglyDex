import { it, expect, vi } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fastest, prepare } from '@/server/agent-relay';
import { keccak256, type Hex } from 'viem';
import fixture from '../contracts/agent/benchmark.json';
import { benchmarkHash } from '@/server/agent-scout';
it('pins the benchmark creation and runtime hashes', () => {
  expect(keccak256(fixture.data as Hex)).toBe(
    '0xe9c88ad5f712d604e65e69caca0e6a3547a0682441ca67a3bc632f21b3a5b108',
  );
  expect(keccak256(fixture.runtime as Hex)).toBe(benchmarkHash);
});
it('only ranks healthy Sepolia nodes at the most recent observed height', async () => {
  const probes: import('@/server/agent-relay').Probe[] = [];
  const nodes = [1, 11155111, 11155111, 11155111].map((id, i) => ({
    host: 'rpc' + i,
    getChainId: async () => id,
    height: () => (i === 2 ? 12 : 13),
    healthy: async () => i !== 1,
    send: vi.fn(),
  }));
  await Promise.all(prepare(nodes, (p) => probes.push(p)));
  expect(probes).toHaveLength(4);
  expect(fastest(probes)).toBe('rpc3');
  expect(
    fastest([
      ...probes.map((p) => ({ ...p, ms: 50 })),
      { host: 'better', ok: true, block: 13, ms: 4 },
    ]),
  ).toBe('better');
  expect(fastest([])).toBeUndefined();
});
it('retains distinct armed and completion receipts while preserving the job version, including missed delivery', async () => {
  const pg = new PGlite();
  try {
    for (const migration of [
      '1_ugly_agent',
      '2_agent_queue',
      '3_agent_missions',
      '4_agent_watch',
      '5_agent_diagnostics',
    ])
      await pg.exec(
        readFileSync(
          'prisma/migrations/20261230000' + migration + '/migration.sql',
          'utf8',
        ),
      );
    await pg.exec(`INSERT INTO "AgentProfile"(address,actor,name,enabled,ceiling,"updatedAt","alertDiscord","alertSince") VALUES('a','owner','test',true,'0.002',now(),'123','2026-12-30');
INSERT INTO "AgentJob"(id,address,actor,plan,"txHash",status,note,starts,expires,"nextCheck","updatedAt") VALUES('j','a','owner','{"nonce":0}','hash','armed','',now(),now(),now(),'2026-12-30');`);
    const sql = Array.from(
      readFileSync('src/server/agent-notices.ts', 'utf8').matchAll(
        /\$executeRaw`([^`]+)`/g,
      ),
      (m) => {
        let i = 0;
        return m[1].replace(/\$\{[^}]+\}/g, () => '$' + ++i);
      },
    );
    const claim = (event: string, prior: string | null) =>
      pg.query(sql[0], [
        event,
        JSON.stringify([{ key: event, status: 'unconfirmed' }]),
        'j',
        event,
        prior,
        '2026-12-30',
        'a',
        '123',
        '2026-12-30',
      ]);
    expect((await claim('armed', null)).affectedRows).toBe(1);
    expect((await claim('armed', null)).affectedRows).toBe(0);
    await pg.exec(`UPDATE "AgentJob" SET status='minted'`);
    expect((await claim('minted', 'armed')).affectedRows).toBe(1);
    await pg.query(sql[1], ['armed', '{"status":"delivered"}', 'j']);
    const rows = (await pg.query('SELECT deliveries FROM "AgentJob"')).rows;
    expect(rows).toEqual([
      {
        deliveries: [
          { key: 'armed', status: 'delivered' },
          { key: 'minted', status: 'unconfirmed' },
        ],
      },
    ]);
    await pg.query(sql[1], ['minted', '{"status":"delivered"}', 'j']);
    expect((await pg.query('SELECT deliveries FROM "AgentJob"')).rows).toEqual([
      {
        deliveries: [
          { key: 'armed', status: 'delivered' },
          { key: 'minted', status: 'delivered' },
        ],
      },
    ]);
    const raw = readFileSync('src/app/api/admin/agent/route.ts', 'utf8').match(
      /WITH recent AS[^`]+/,
    )![0];
    let param = 0;
    const query = raw.replace(/\$\{[^}]+\}/g, () => '$' + ++param);
    await pg.query(
      `INSERT INTO "AgentJob"(id,address,actor,plan,"txHash",status,note,starts,expires,"nextCheck","updatedAt","releasedAt")
 SELECT 'b'||i,'a','owner',jsonb_build_object('codeHash',$1::text),'h'||i,'minted','',now()+i*interval '1 second',now(),now(),now(),now()+i*interval '1 second'+i*interval '1 millisecond' FROM generate_series(1,51) i`,
      [benchmarkHash],
    );
    expect(
      (await pg.query(query, ['a', 'owner', benchmarkHash])).rows[0],
    ).toEqual({
      count: 50,
      samples: 50,
      confirmed: 50,
      median: 26.5,
      p95: 49,
      under50: 48,
      replacements: 0,
    });
    // The new window excludes legacy, cancelled, non-Rush and open jobs.
    const trial = readFileSync(
      'src/app/api/admin/agent/route.ts',
      'utf8',
    ).match(/WITH trial AS[^`]+/)![0];
    param = 0;
    const statement = trial.replace(/\$\{[^}]+\}/g, () => '$' + ++param);
    const read = async () =>
      (await pg.query(statement, ['a', 'owner', benchmarkHash])).rows[0];
    expect(await read()).toMatchObject({ count: 0, median: null });
    await pg.exec(`UPDATE "AgentJob" SET timing='{"version":"7.2"}',strategy='Ugly Rush',watch='Simulation passed',deliveries='[{"event":"armed","status":"delivered"},{"event":"minted","status":"delivered"}]' WHERE id LIKE 'b%';
    UPDATE "AgentJob" SET status='cancelled' WHERE id='b51';
    UPDATE "AgentJob" SET strategy='Watcher' WHERE id='b50';
    UPDATE "AgentJob" SET status='armed' WHERE id='b49';
    UPDATE "AgentJob" SET status='blocked',timing='{"version":"7.2.1"}',note='Earlier order did not submit.',watch=NULL,deliveries='[]',"releasedAt"=NULL WHERE id='b48';`);
    expect(await read()).toMatchObject({ count: 0, mean: null });
    await pg.exec(
      `UPDATE "AgentJob" SET timing='{"version":"8.1","usedFallback":true,"race":{"inclusion":12}}', plan=plan||'{"quantity":1}'::jsonb WHERE id LIKE 'b%' AND id<>'b1';`,
    );
    expect(await read()).toEqual({
      count: 20,
      mean: 38,
      measured: 19,
      inclusion: 12,
      tokens: 19,
      retries: 0,
      fallbacks: 19,
      samples: 19,
      prevented: 1,
      dependent: 1,
      confirmed: 19,
      preflight: 19,
      notified: 19,
      median: 38,
      p95: 47,
      outliers: 0,
    });
  } finally {
    await pg.close();
  }
}, 30000);
