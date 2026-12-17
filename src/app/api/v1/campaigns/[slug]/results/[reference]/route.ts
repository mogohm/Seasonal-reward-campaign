import { handler } from '@/server/http';
import { ownerBundle } from '@/server/rewards/results';

export const GET = handler(async (_req, { params }) => ownerBundle(params.slug ?? '', params.reference ?? ''));
