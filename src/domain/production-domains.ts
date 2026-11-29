export const officialOrigin = 'https://uglydex.com';
export const legacyOrigin = 'https://uglydex-production.up.railway.app';

export function transitionEnabled() {
  return (
    process.env.APP_ENV === 'production' &&
    process.env.UGLYDEX_DOMAIN_TRANSITION === 'true' &&
    [officialOrigin, legacyOrigin].includes(process.env.PUBLIC_BASE_URL ?? '')
  );
}

// Railway terminates TLS. Match the HTTP Host to an explicit configured origin.
export function authenticationOrigin(request: Request, primary: string) {
  if (!transitionEnabled()) return new URL(primary).origin;
  const host = request.headers.get('host') ?? new URL(request.url).host;
  const origins = [officialOrigin, legacyOrigin];
  const origin = origins.find(
    (value) => new URL(value).host === host.toLowerCase(),
  );
  if (!origin) throw new Error('ORIGIN_REJECTED');
  return origin;
}
