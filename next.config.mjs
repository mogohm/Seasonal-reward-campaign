// Two build targets share one codebase:
//   production (default): customer site + admin + /api/v1. Files named *.demo.ts(x) are NOT routes.
//   demo (APP_TARGET=demo): ONLY *.demo.ts(x) routes, separate output dir, no database code.
// This keeps forced-outcome/demo code out of the production artifact (see scripts/verify-artifact.mjs).
const target = process.env.APP_TARGET === 'demo' ? 'demo' : 'production';
const dev = process.env.NODE_ENV !== 'production';

// Short customer links (24 Dec 2026): SHORT_LINKS="rewards=n8th-secret-santa" serves that campaign at /rewards
// (and its steps at /rewards/<step>). Nothing is short-linked unless the variable is set; /c/<slug> keeps working.
const RESERVED = new Set(['admin', 'api', 'c', 'themes', '_next']);
const shortLinks = target === 'demo' ? [] : (process.env.SHORT_LINKS ?? '').split(',').map((p) => p.trim().split('='))
  .filter(([path, slug]) => /^[a-z0-9-]{2,40}$/.test(path ?? '') && /^[a-z0-9-]{2,80}$/.test(slug ?? '') && !RESERVED.has(path));

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${dev ? ' ws: wss:' : ''}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), interest-cohort=()' },
  ...(dev ? [] : [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]),
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: target === 'demo' ? '.next-demo' : '.next',
  pageExtensions: target === 'demo' ? ['demo.tsx', 'demo.ts'] : ['tsx', 'ts'],
  // Each target type-checks against its own generated route types.
  typescript: { tsconfigPath: target === 'demo' ? 'tsconfig.demo.json' : 'tsconfig.json' },
  poweredByHeader: false,
  devIndicators: false, // no framework badge on screen while developing (it showed up in recorded videos)
  reactStrictMode: true,
  serverExternalPackages: ['pg', 'exceljs'],
  env: { NEXT_PUBLIC_APP_TARGET: target, NEXT_PUBLIC_SHORT_LINKS: shortLinks.map((p) => p.join('=')).join(',') },
  // The site root goes to the first short link, when one is configured (temporary redirect: it follows the setting).
  async redirects() {
    return shortLinks.length ? [{ source: '/', destination: `/${shortLinks[0][0]}`, permanent: false }] : [];
  },
  async rewrites() {
    return shortLinks.flatMap(([path, slug]) => [
      { source: `/${path}`, destination: `/c/${slug}` },
      { source: `/${path}/:step`, destination: `/c/${slug}/:step` },
    ]);
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // PII-bearing surfaces must never be cached by browsers or intermediaries.
      { source: '/c/:path*', headers: [{ key: 'Cache-Control', value: 'no-store' }] },
      ...shortLinks.map(([path]) => ({ source: `/${path}/:path*`, headers: [{ key: 'Cache-Control', value: 'no-store' }] })),
      { source: '/admin/:path*', headers: [{ key: 'Cache-Control', value: 'no-store' }] },
      { source: '/api/:path*', headers: [{ key: 'Cache-Control', value: 'no-store' }] },
      { source: '/themes/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=86400' }] },
    ];
  },
};
export default nextConfig;
