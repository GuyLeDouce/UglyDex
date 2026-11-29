import type { MetadataRoute } from 'next';
import { readEnv } from '@/server/env';
import { canonicalTokens } from '@/domain/dex-catalog';
export const dynamic = 'force-dynamic';
export default function sitemap(): MetadataRoute.Sitemap {
  const origin = readEnv().PUBLIC_BASE_URL;
  return [
    '/',
    '/collectors',
    '/squigs',
    '/editions',
    ...canonicalTokens.map((s) => '/squig/' + s.tokenId),
  ].map((path) => ({ url: new URL(path, origin).href }));
}
