import { z } from 'zod';
import { ApiError } from './errors';

export function dateParam(v: string | null): string | null {
  if (!v) return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new ApiError(422, 'VALIDATION', 'Invalid date.');
  return d.toISOString();
}
export const reason = z.string().trim().min(3, 'A reason is required.').max(500);
export const uuidOrNull = (v: string | null): string | null => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : null);
