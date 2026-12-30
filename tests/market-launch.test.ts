import { expect, it, vi, afterEach } from 'vitest';
import { GET, POST } from '@/app/api/marketplace/route';
import { marketOpen } from '@/domain/market-launch';
vi.mock('@/server/auth', () => ({ currentSession: async () => null }));
vi.mock('@/server/drip-sync', () => ({ queueCharmRefresh: vi.fn() }));
const reset = Date.parse('2027-01-01T05:00:00Z');
const url = 'https://uglydex.com/api/marketplace';
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it('keeps the public endpoints closed until the January Toronto reset', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(reset - 1);
  expect(marketOpen()).toBe(false);
  expect((await GET(new Request(url))).status).toBe(404);
  expect((await POST(new Request(url, { method: 'POST' }))).status).toBe(404);
});
it('projects only public shelf data for visitors and never allows inventory or anonymous purchases', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(reset);
  vi.stubEnv('CHARM_CLAIM_PORTAL_ENABLED', '1');
  vi.stubEnv(
    'CHARM_CLAIM_INTERNAL_URL',
    'http://uglybot.railway.internal:8061',
  );
  vi.stubEnv('CHARM_CLAIM_SHARED_SECRET', 'x'.repeat(32));
  const fetcher = vi.fn(async () =>
    Response.json({
      items: [],
      balance: 123,
      orders: [
        {
          id: '2',
          name: 'Private',
          price: 5000,
          wallet: 'private',
          status: 'reserved',
          date: 'today',
          thread: null,
          reward: null,
          image: null,
        },
      ],
      custom: { key: 'custom', price: 1000000, remaining: 1, cap: 1 },
    }),
  );
  vi.stubGlobal('fetch', fetcher);
  expect(marketOpen()).toBe(true);
  expect((await GET(new Request(url + '?view=inventory'))).status).toBe(404);
  expect((await POST(new Request(url, { method: 'POST' }))).status).toBe(403);
  const result = await GET(new Request(url));
  expect(result.status).toBe(200);
  expect(await result.json()).toMatchObject({
    guest: true,
    items: [],
    orders: [],
    balance: null,
    wallets: [],
    custom: { price: 1000000 },
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
});
