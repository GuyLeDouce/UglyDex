import { beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  names: vi.fn(),
  evidence: vi.fn(),
}));
vi.mock('../src/server/db', () => ({
  db: () => ({
    $transaction: async (run: (tx: unknown) => unknown) =>
      run({ $queryRaw: mocks.query, collector: { findMany: mocks.names } }),
  }),
}));
vi.mock('../src/server/sharing', () => ({ shareCard: vi.fn() }));
vi.mock('../src/server/wallet-field-guide', () => ({
  publicWalletEvidence: mocks.evidence,
}));
import { topCollectors, headquartersStandings } from '../src/server/community';
beforeEach(() => {
  vi.resetAllMocks();
  mocks.query.mockResolvedValue(
    Array.from({ length: 25 }, (_, i) => ({
      id: String(i),
      slug: 'collector-' + String(i).padStart(2, '0'),
      avatar: null,
      overall: i,
      discovered: i,
      unclaimed: false,
      pending: i < 7,
    })),
  );
  mocks.evidence.mockResolvedValue(
    Array.from({ length: 25 }, (_, i) => ({
      collectorId: String(i),
      currentIds: [i + 1],
      historyIds: [i + 1],
    })),
  );
  mocks.names.mockResolvedValue([]);
});
it.each([NaN, Infinity, -2, 1.5])(
  'normalizes invalid page %s',
  async (page) => {
    expect(await topCollectors(page)).toMatchObject({
      page: 1,
      pages: 2,
      total: 25,
      pending: 7,
    });
  },
);
it('ranks globally before pagination and keeps updating profiles visible', async () => {
  const first = await topCollectors();
  const last = await topCollectors(999);
  expect(first.collectors[0].slug).toBe('collector-24');
  expect(last).toMatchObject({ page: 2, pages: 2, total: 25, pending: 7 });
  expect(last.collectors[0]).toMatchObject({
    slug: 'collector-00',
    pending: true,
    rank: 25,
  });
});
it('excludes unclaimed wallets with or without snapshots before paging and counting jobs', async () => {
  const rows = await mocks.query();
  Object.assign(rows[24], { unclaimed: true, pending: true });
  Object.assign(rows[0], { unclaimed: true, discovered: null });
  const result = await topCollectors(2);
  expect(result).toMatchObject({ page: 1, pages: 1, total: 23, pending: 6 });
  expect(result.collectors[0]).toMatchObject({ slug: 'collector-23', rank: 1 });
  expect(result.collectors.at(-1)).toMatchObject({
    slug: 'collector-01',
    rank: 23,
  });
  expect(result.collectors[0]).not.toHaveProperty('id');
});

it('excludes zero-held and missing ownership evidence before ranking and pagination', async () => {
  mocks.evidence.mockResolvedValue(
    Array.from({ length: 24 }, (_, i) => ({
      collectorId: String(i),
      currentIds: i === 23 ? [] : [i + 1],
      historyIds: [i + 1],
    })),
  );
  const result = await topCollectors(999);
  expect(result).toMatchObject({ page: 1, pages: 1, total: 23 });
  expect(result.collectors).toHaveLength(23);
  expect(result.collectors[0]).toMatchObject({ slug: 'collector-22', rank: 1 });
  expect(result.collectors.every((c) => c.owned > 0)).toBe(true);
});
it('re-ranks the leaderboard and profile standings after claims and wallet changes', async () => {
  const rows = await mocks.query();
  rows[24].unclaimed = true;
  const evidence = await mocks.evidence();
  async function verify(first: string, rank: number) {
    const result = await topCollectors();
    expect(result.collectors[0].slug).toBe('collector-' + first);
    expect(result.collectors.find((c) => c.slug === 'collector-23')?.rank).toBe(
      rank,
    );
    const standings = await headquartersStandings();
    expect(standings.rows[0]).toMatchObject({ id: first, rank: 1 });
    expect(standings.rows.find((r) => r.id === '23')?.rank).toBe(rank);
  }
  await verify('23', 1);
  rows[24].unclaimed = false;
  await verify('24', 2);
  evidence[24].currentIds = [];
  await verify('23', 1);
  evidence[24].currentIds = [125];
  await verify('24', 2);
});

vi.mock('../src/server/collector-avatar', () => ({
  collectorAvatar: async () => null,
}));
