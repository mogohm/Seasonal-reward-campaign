// Internal demo entry: the studio is rendered only for a valid signed demo session.
import mockCampaign from '@config/campaign.mock.json';
import { demoConfigured, hasDemoSession } from '@/demo/auth';
import { DemoLogin, DemoStudio } from '@/demo/studio';
import { getTheme } from '@/themes/registry';

export const dynamic = 'force-dynamic';

export default async function DemoPage() {
  if (!(await hasDemoSession())) return <DemoLogin configured={demoConfigured()} />;
  return <DemoStudio theme={getTheme(mockCampaign.themeKey)} />;
}
