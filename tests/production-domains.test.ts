import { afterEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  authenticationOrigin,
  officialOrigin,
  legacyOrigin,
} from '@/domain/production-domains';
import { proxy } from '@/proxy';

afterEach(() => vi.unstubAllEnvs());
function enable() {
  vi.stubEnv('APP_ENV', 'production');
  vi.stubEnv('PUBLIC_BASE_URL', officialOrigin);
  vi.stubEnv('UGLYDEX_DOMAIN_TRANSITION', 'true');
  vi.stubEnv('UGLYDEX_LEGACY_REDIRECT', 'temporary');
}
function req(
  path: string,
  init: { method?: string; headers?: Record<string, string> } = {},
) {
  return new NextRequest(legacyOrigin + path, {
    ...init,
    headers: { host: new URL(legacyOrigin).host, ...init.headers },
  });
}
it('selects only exact production authentication hosts during transition', () => {
  enable();
  expect(authenticationOrigin(req('/'), officialOrigin)).toBe(legacyOrigin);
  expect(
    authenticationOrigin(
      req('/', { headers: { host: 'uglydex.com' } }),
      officialOrigin,
    ),
  ).toBe(officialOrigin);
  expect(() =>
    authenticationOrigin(
      req('/', {
        headers: {
          host: 'untrusted.example',
          'x-forwarded-host': 'uglydex.com',
        },
      }),
      officialOrigin,
    ),
  ).toThrow();
});
it('temporarily forwards an anonymous public card with its full query', () => {
  enable();
  const path = '/share?kind=squig&entity=123&format=trading-card';
  const res = proxy(req(path));
  expect(res.status).toBe(307);
  expect(res.headers.get('location')).toBe(officialOrigin + path);
});
it('keeps integrations, auth material and established sessions on their host', () => {
  enable();
  for (const path of [
    '/api/internal/sync',
    '/api/auth/discord/callback?code=x',
    '/settings/identity/merge',
    '/share?code=x',
  ]) {
    expect(proxy(req(path)).headers.has('location')).toBe(false);
  }
  const cases: Parameters<typeof req>[1][] = [
    { method: 'POST' },
    { headers: { cookie: 'uglydex_session=example' } },
    { headers: { authorization: 'Bearer example' } },
  ];
  for (const init of cases) {
    expect(proxy(req('/squig/1', init)).headers.has('location')).toBe(false);
  }
});
it('keeps staging isolated and only promotes redirects by explicit configuration', () => {
  enable();
  vi.stubEnv('UGLYDEX_LEGACY_REDIRECT', 'permanent');
  expect(proxy(req('/squig/1')).status).toBe(308);
  vi.stubEnv('APP_ENV', 'staging');
  expect(proxy(req('/squig/1')).headers.has('location')).toBe(false);
});
