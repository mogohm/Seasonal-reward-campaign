import { dateParam, uuidOrNull } from '../params';
import { CLAIM_STATUSES, type WinnerFilters } from './service';

const STATUS = new Set<string>([...CLAIM_STATUSES, 'NOT_APPLICABLE']);
export function winnerFilters(q: URLSearchParams): WinnerFilters {
  const status = q.get('status');
  return { q: q.get('q')?.slice(0, 80) ?? null, status: status && STATUS.has(status) ? status : null, rewardId: uuidOrNull(q.get('rewardId')),
    from: dateParam(q.get('from')), to: dateParam(q.get('to')), cursor: q.get('cursor'), limit: Number(q.get('limit') ?? 50) || 50 };
}
