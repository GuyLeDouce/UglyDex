import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  guard: vi.fn(),
  view: vi.fn(),
  run: vi.fn(),
}));
vi.mock('@/server/arcade-http', () => ({
  arcadeApiGuard: m.guard,
  arcadeJson: (body: unknown, status = 200) => Response.json(body, { status }),
}));
vi.mock('@/server/arcade-economy-test', () => ({
  economyTestView: m.view,
  runEconomyTest: m.run,
}));
vi.mock('@/server/auth', () => ({ rateLimit: async () => {} }));
import { GET, POST } from '@/app/api/arcade/admin-economy-test/route';

const url = 'https://uglydex.com/api/arcade/admin-economy-test';
const owner = { collectorId: 'fixture', discordId: '333333333333333333' };
const post = (body: unknown) =>
  new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.resetAllMocks();
  m.guard.mockResolvedValue(owner);
  m.view.mockResolvedValue({ enabled: false, status: 'not_started' });
  m.run.mockResolvedValue({ enabled: false, status: 'not_started' });
});

describe('owner economy diagnostic route', () => {
  it('never calls the service without the owner guard', async () => {
    m.guard.mockResolvedValue(new Response(null, { status: 404 }));
    expect((await GET(new Request(url))).status).toBe(404);
    expect((await POST(post({ action: 'prepare', leg: 'out' }))).status).toBe(
      404,
    );
    expect(m.view).not.toHaveBeenCalled();
    expect(m.run).not.toHaveBeenCalled();
  });
  it('rejects arbitrary amounts and destinations', async () => {
    for (const payload of [
      { action: 'prepare', leg: 'out', amount: 500 },
      { action: 'prepare', leg: 'out', recipient: 'other' },
      {
        action: 'send',
        quoteId: 'fake',
        confirmation: 'SEND 10 CHARM',
        reviewed: true,
      },
      { action: 'SPIN', amount: 10 },
    ])
      expect((await POST(post(payload))).status).toBe(400);
    expect(m.run).not.toHaveBeenCalled();
  });
  it('passes only the authenticated owner and validated command', async () => {
    const command = { action: 'prepare', leg: 'out' };
    const request = post(command);
    expect((await POST(request)).status).toBe(200);
    expect(m.guard).toHaveBeenCalledWith(request, true, 'owner');
    expect(m.run).toHaveBeenCalledWith(owner, command);
  });
  it('does not disclose arbitrary provider or credential errors', async () => {
    m.run.mockRejectedValue(Error('SECRET_PROVIDER_DETAIL'));
    const response = await POST(post({ action: 'prepare', leg: 'out' }));
    expect(await response.json()).toEqual({ error: 'DIAGNOSTIC_UNAVAILABLE' });
  });
});
