import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  queue: vi.fn(),
}));
vi.mock('@/server/arcade-http', () => ({
  arcadeApiGuard: mocks.guard,
  arcadeJson: (body: unknown, status = 200) =>
    Response.json(body, { status }),
}));
vi.mock('@/server/drip-sync', () => ({ queueCharmRefresh: mocks.queue }));

import { POST } from '@/app/api/arcade/wallet/refresh/route';

function request(body = '{}') {
  return new Request('https://uglydex.com/api/arcade/wallet/refresh', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.guard.mockResolvedValue({ collectorId: 'verified-owner' });
  mocks.queue.mockResolvedValue(true);
});

describe('Arcade read-only wallet refresh', () => {
  it('requires the owner guard and queues only their own collector', async () => {
    const req = request();
    const response = await POST(req);
    expect(response.status).toBe(202);
    expect(mocks.guard).toHaveBeenCalledWith(req, true);
    expect(mocks.queue).toHaveBeenCalledWith('verified-owner', true);
  });

  it('does not queue unauthorized requests', async () => {
    mocks.guard.mockResolvedValue(new Response(null, { status: 404 }));
    expect((await POST(request())).status).toBe(404);
    expect(mocks.queue).not.toHaveBeenCalled();
  });

  it.each(['{"collectorId":"other"}', '[]', 'null', '{'])(
    'rejects invalid input %s',
    async (body) => {
      expect((await POST(request(body))).status).toBe(400);
      expect(mocks.queue).not.toHaveBeenCalled();
    },
  );

  it('honors consent or cooldown denial', async () => {
    mocks.queue.mockResolvedValue(false);
    expect((await POST(request())).status).toBe(409);
  });

  it('fails closed if the refresh queue is unavailable', async () => {
    mocks.queue.mockRejectedValue(Error('unavailable'));
    expect((await POST(request())).status).toBe(503);
  });
});
