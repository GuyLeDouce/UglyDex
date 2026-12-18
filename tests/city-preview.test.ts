import { beforeEach, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({
  admin: vi.fn(),
  cookie: vi.fn(),
  origin: vi.fn(),
}));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: m.cookie }) }));
vi.mock('../src/server/admin', () => ({ adminActor: m.admin }));
vi.mock('../src/server/auth', () => ({
  requireOrigin: m.origin,
  requestAuthOrigin: () => 'https://uglydex.com',
}));
import { cityEnabled, cityCookie } from '../src/server/city';
import { POST } from '../src/app/api/admin/city/route';
const request = (mode: string) =>
  new Request('https://uglydex.com/api/admin/city', {
    method: 'POST',
    body: new URLSearchParams({ mode }),
  });
beforeEach(() => {
  vi.resetAllMocks();
  m.cookie.mockReturnValue({ value: 'classic' });
});
it('ignores a forged layout override and rejects non-admin changes', async () => {
  m.admin.mockResolvedValue(null);
  expect(await cityEnabled()).toBe(true);
  const response = await POST(request('on'));
  expect(response.status).toBe(404);
  expect(response.headers.has('set-cookie')).toBe(false);
});
it('serves Ugly City by default without an admin lookup', async () => {
  m.cookie.mockReturnValue(undefined);
  m.admin.mockResolvedValue('collector:owner');
  expect(await cityEnabled()).toBe(true);
  expect(m.admin).not.toHaveBeenCalled();
});
it('rejects cross-origin and invalid switches', async () => {
  m.admin.mockResolvedValue('collector:owner');
  m.origin.mockImplementationOnce(() => {
    throw Error('ORIGIN_REJECTED');
  });
  expect((await POST(request('on'))).status).toBe(403);
  expect((await POST(request('bad'))).status).toBe(400);
});
it('limits classic mode to the admin browser and supports returning to the city', async () => {
  m.admin.mockResolvedValue('collector:owner');
  expect(await cityEnabled()).toBe(false);
  const start = await POST(request('off'));
  expect(start.status).toBe(303);
  expect(start.headers.get('set-cookie')).toContain(cityCookie + '=classic');
  expect(start.headers.get('set-cookie')).toContain('HttpOnly');
  expect((await POST(request('on'))).headers.get('set-cookie')).toContain(
    'Max-Age=0',
  );
});
