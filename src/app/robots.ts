import type { MetadataRoute } from 'next';
import { readEnv } from '@/server/env';
export const dynamic = 'force-dynamic';
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [
        '/api/',
        '/admin/',
        '/settings/',
        '/me/',
        '/onboarding',
        '/work-login',
      ],
    },
    sitemap: new URL('/sitemap.xml', readEnv().PUBLIC_BASE_URL).href,
  };
}
