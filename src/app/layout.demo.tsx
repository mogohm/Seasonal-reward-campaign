// DEMO TARGET ROOT (APP_TARGET=demo). Not a route in the production build.
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './fonts';
import './globals.css';
import '@/components/campaign/campaign.css';

export const metadata: Metadata = { title: 'DEMO — Seasonal Reward (simulation)', robots: { index: false, follow: false }, referrer: 'no-referrer' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#210d39' };

export default function DemoRootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="th">
      <body>{children}</body>
    </html>
  );
}
