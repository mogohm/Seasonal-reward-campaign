import { z } from 'zod';
import { isAllowedAsset } from '@/themes/registry';

// Campaign configuration stored in campaigns.config (jsonb). Every pending business decision is a
// nullable setting here — there are NO code defaults for real values.
const text = (max: number) => z.string().trim().min(1).max(max);
const approval = z.object({ approver: text(120), date: text(40), evidence: text(500), approvedValue: z.string().max(500).optional() });

export const DECISION_IDS = ['D01', 'D02', 'D03', 'D04', 'D05', 'D06', 'D07', 'D08', 'D09', 'D10'] as const;

export const configSchema = z.object({
  mock: z.boolean().optional(),
  copy: z.object({
    tagline: text(120).nullable().optional(), subhead: text(200).nullable().optional(),
    couponOverview: text(200).nullable().optional(), dateNote: text(120).nullable().optional(),
    claimInstruction: text(300).nullable().optional(), resultNotice: text(300).nullable().optional(),
    disclosure: text(500).nullable().optional(), privacyHint: text(200).nullable().optional(),
  }).nullable().optional(),
  brandLogo: z.string().refine(isAllowedAsset, 'asset path not in allowlist').nullable().optional(),
  timezone: z.literal('Asia/Bangkok').optional(),
  defaultChances: z.number().int().min(0).max(1000).nullable().optional(),
  giftCount: z.number().int().min(5).max(7).nullable().optional(),
  referencePrefix: z.string().regex(/^[A-Z0-9]{2,6}$/).nullable().optional(),
  csUrl: z.string().url().max(500).refine((u) => u.startsWith('https://'), 'CS URL must be https').nullable().optional(),
  claimPolicy: text(2000).nullable().optional(),
  importPolicy: z.object({ sameMobileMultipleIds: z.enum(['CONFLICT', 'ALLOW']), allowZeroChances: z.boolean(), note: z.string().max(500).optional() }).nullable().optional(),
  securityPolicy: text(2000).nullable().optional(),
  peakConcurrency: z.number().int().min(1).max(1_000_000).nullable().optional(),
  retentionPolicy: text(2000).nullable().optional(),
  rewardConfigApproval: approval.nullable().optional(),
  uatApproval: approval.nullable().optional(),
  approvalEvidence: text(1000).nullable().optional(),
  decisions: z.partialRecord(z.enum(DECISION_IDS), approval.nullable()).optional(),
}).strict();

export type CampaignConfig = z.infer<typeof configSchema>;

export function parseConfig(raw: unknown): CampaignConfig {
  const r = configSchema.safeParse(raw ?? {});
  return r.success ? r.data : {};
}
