import { expect, it, vi } from 'vitest';
import { GET } from '../src/app/admin/city-v2/route';

vi.mock('@/server/admin', () => ({ adminActor: async () => null }));

it('keeps the V2 shell and map files private', async () => {
  for (let i = -1; i < 10; i++) {
    const suffix = i < 0 ? '' : '?map=' + i;
    const url = 'https://uglydex.com/admin/city-v2' + suffix;
    const response = await GET(new Request(url));
    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(await response.text()).toBe('');
  }
});
