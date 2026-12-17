import { handler } from '@/server/http';
import { fail } from '@/server/errors';
import { publicCampaignView } from '@/server/campaigns';

export const GET = handler(async (_req, { params }) => {
  const view = await publicCampaignView(params.slug ?? '');
  if (!view) throw fail(404, 'NOT_FOUND');
  return view;
});
