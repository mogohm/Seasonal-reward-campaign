import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './fonts';
import './globals.css';
import '@/components/campaign/campaign.css';

export const metadata: Metadata = { title: 'Seasonal Reward Campaign', robots: { index: false, follow: false }, referrer: 'no-referrer' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#210d39' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="th">
      <body>{children}</body>
    </html>
  );
}
