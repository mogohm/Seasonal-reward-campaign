import type { Metadata } from 'next';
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

export default async function CampaignLayout({ children, params }: { children: ReactNode; params: Promise<{ slug: string }> }) {
  const campaign = await publicCampaignView((await params).slug);
  if (!campaign) notFound(); // unknown, draft, or (in production) mock-configured campaigns
  const theme = getTheme(campaign.themeKey);
  return (
    <>
      <link rel="preload" as="image" href={theme.assets.mobileBackground} media="(max-width: 519px)" />
      <LiveProvider campaign={campaign} theme={theme}>{children}</LiveProvider>
    </>
  );
}
