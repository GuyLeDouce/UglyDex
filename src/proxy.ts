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
    if (
      request.nextUrl.pathname !== '/' ||
      !['GET', 'HEAD'].includes(request.method)
    )
      return new NextResponse(null, { status: 404 });
    const target = request.nextUrl.clone();
    target.pathname = '/city-release.html';
    target.search = '';
    const response = NextResponse.rewrite(target);
    response.headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
    return response;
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
