import type { NextConfig } from 'next';
const config: NextConfig = {
  poweredByHeader: false,
  outputFileTracingIncludes: {
    '/admin/machine': [
      './assets/private/machine/*.webp',
      './assets/private/machine/*.mp3',
    ],
    '/admin/ugly-city': ['./assets/private/city.enc'],
    '/api/arcade/music/*': ['./assets/arcade/music/*.enc'],
    '/api/share': ['./assets/fonts/*.ttf'],
    '/privacy': ['./PRIVACY.md'],
    '/terms': ['./TERMS.md'],
  },
  images: {
    // Protected badge routes must never pass through the shared image cache.
    localPatterns: [
      { pathname: '/achievements/**', search: '' },
      { pathname: '/achievement-art/*.webp', search: '' },
      { pathname: '/brand/**', search: '' },
      { pathname: '/arcade/**/*.webp', search: '' },
    ],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'gateway.pinata.cloud',
        pathname: '/ipfs/**',
      },
      {
        protocol: 'https',
        hostname: 'i.imgur.com',
        pathname: '/**',
      },
    ],
    minimumCacheTTL: 86400,
    maximumRedirects: 0,
  },
  serverExternalPackages: ['pg', '@prisma/client', '@prisma/adapter-pg'],
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
        ],
      },
    ];
  },
};
export default config;
