import { NextRequest, NextResponse } from 'next/server';
import {
  transitionEnabled,
  officialOrigin,
  legacyOrigin,
} from './domain/production-domains';

const publicPage =
  /^\/(?:$|(?:squig|squigs|collector|collectors|editions|sets|traits|share|thread|terms|privacy|connect)(?:\/|$))/;
const publicKeys = new Set(
  'kind entity key sets achievements ratio format template preset count tokens seed page q sort status view inspect threadPage usersPage dex rarity tier search tab'.split(
    ' ',
  ),
);

export function proxy(request: NextRequest) {
  if (request.headers.get('host') === 'play.uglydex.com') {
    const headers = {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Frame-Options': 'DENY',
    };
    if (request.nextUrl.pathname !== '/' || !['GET','HEAD'].includes(request.method)) {
      return new NextResponse(null, {status: 404, headers});
    }
    // Keep the admin session on the apex. No game data or credentials in this shell.
    return new NextResponse(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<title>UglyDex • Private preview</title>
<body style="background:#14112a;color:white;font:18px system-ui;padding:10%">
<h1 id="message">Checking admin access…</h1>
<div hidden id="help"><p>Sign in with your admin Discord account, then return here.</p>
<a style="color:cyan" href="https://uglydex.com/connect" target="_blank" rel="noopener">Open UglyDex</a>
 · <a style="color:cyan" href="/">Try again</a></div>
<script>
(async () => {
  try {
    const response = await fetch('https://uglydex.com/admin/ugly-city', {credentials:'include', redirect:'error', cache:'no-store'});
    if (!response.ok || response.headers.get('X-City-Preview') !== '09') throw new Error();
    const game = await response.text();
    document.open();
    document.write(game);
    document.close();
  } catch {
    document.getElementById('message').textContent = 'Admin access required';
    document.getElementById('help').hidden = false;
  }
})();
</script></body>`, {headers});
  }
  if (!transitionEnabled()) return NextResponse.next();
  const host = request.headers.get('host');
  const www = host === 'www.uglydex.com';
  if (!www && host !== new URL(legacyOrigin).host) return NextResponse.next();

  const { pathname, searchParams, search } = request.nextUrl;
  const published = process.env.PUBLIC_BASE_URL === officialOrigin;
  const mode = process.env.UGLYDEX_LEGACY_REDIRECT;
  const redirectOn =
    www || (published && (mode === 'temporary' || mode === 'permanent'));
  const browsing =
    ['GET', 'HEAD'].includes(request.method) &&
    !request.headers.has('authorization');
  const existingSession =
    !www &&
    ['uglydex_session', 'uglydex_wallet_challenge', 'uglydex_oauth_state'].some(
      (name) => request.cookies.has(name),
    );
  const safeQuery = Array.from(searchParams.keys()).every(
    (key) =>
      publicKeys.has(key) ||
      /^utm_(source|medium|campaign|term|content)$/.test(key),
  );
  const response =
    redirectOn &&
    browsing &&
    !existingSession &&
    publicPage.test(pathname) &&
    safeQuery
      ? NextResponse.redirect(
          officialOrigin + pathname + search,
          mode === 'permanent' && published ? 308 : 307,
        )
      : NextResponse.next();
  if (published || www) response.headers.set('X-Robots-Tag', 'noindex');
  if (response.headers.has('location'))
    response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
export const config = {
  matcher: ['/((?!api/|_next/|brand/|icons/|achievements/|card-backs/).*)'],
};

