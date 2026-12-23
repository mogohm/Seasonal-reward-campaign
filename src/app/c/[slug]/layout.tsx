import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { publicCampaignView } from '@/server/campaigns';
import { getTheme } from '@/themes/registry';
import { LiveProvider } from './live';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const c = await publicCampaignView((await params).slug);
  return { title: c?.title ?? 'ไม่พบกิจกรรม' };
}

const PAGE_COLOR = /^#[0-9a-fA-F]{6}$/;
/** Phone browsers tint their own bars with this colour: use the theme's page colour instead of the site default. */
export async function generateViewport({ params }: { params: Promise<{ slug: string }> }): Promise<Viewport> {
  const base: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };
  const c = await publicCampaignView((await params).slug);
  const color = c ? getTheme(c.themeKey).pageColor : undefined;
  return color && PAGE_COLOR.test(color) ? { ...base, themeColor: color } : base;
}

export default async function CampaignLayout({ children, params }: { children: ReactNode; params: Promise<{ slug: string }> }) {
  const campaign = await publicCampaignView((await params).slug);
  if (!campaign) notFound(); // unknown, draft, or (in production) mock-configured campaigns
  const theme = getTheme(campaign.themeKey);
  return (
    <>
      <link rel="preload" as="image" href={theme.assets.mobileBackground} media="(max-width: 519px)" />
      {/* Area outside the stage (overscroll, safe areas, the browser toolbar on phones) in the theme's tone. The value is a validated hex colour. */}
      {theme.pageColor && PAGE_COLOR.test(theme.pageColor) ? <style>{`html, body { background: ${theme.pageColor}; }`}</style> : null}
      <LiveProvider campaign={campaign} theme={theme}>{children}</LiveProvider>
    </>
  );
}
