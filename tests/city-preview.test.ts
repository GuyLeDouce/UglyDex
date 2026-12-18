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
import { cityPreview, cityCookie } from '../src/server/city';
import { POST } from '../src/app/api/admin/city/route';
const request = (mode: string) =>
  new Request('https://uglydex.com/api/admin/city', {
    method: 'POST',
    body: new URLSearchParams({ mode }),
  });
beforeEach(() => {
  vi.resetAllMocks();
  m.cookie.mockReturnValue({ value: 'on' });
});
it('denies a copied preview cookie to any non-admin', async () => {
  m.admin.mockResolvedValue(null);
  expect(await cityPreview()).toBe(false);
  const response = await POST(request('on'));
  expect(response.status).toBe(404);
  expect(response.headers.has('set-cookie')).toBe(false);
});
it('leaves the default experience alone until the admin opts in', async () => {
  m.cookie.mockReturnValue(undefined);
  m.admin.mockResolvedValue('collector:owner');
  expect(await cityPreview()).toBe(false);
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
it('limits the preview to the current browser and supports exiting', async () => {
  m.admin.mockResolvedValue('collector:owner');
  expect(await cityPreview()).toBe(true);
  const start = await POST(request('on'));
  expect(start.status).toBe(303);
  expect(start.headers.get('set-cookie')).toContain(cityCookie + '=on');
  expect(start.headers.get('set-cookie')).toContain('HttpOnly');
  expect((await POST(request('off'))).headers.get('set-cookie')).toContain(
    'Max-Age=0',
  );
});
