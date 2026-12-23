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
    eyebrow: text(60).nullable().optional(), tagline: text(120).nullable().optional(), subhead: text(200).nullable().optional(),
    couponOverview: text(200).nullable().optional(), dateNote: text(120).nullable().optional(),
    claimInstruction: text(300).nullable().optional(), resultNotice: text(300).nullable().optional(),
    disclosure: text(500).nullable().optional(), privacyHint: text(200).nullable().optional(),
    // Campaign-specific wording (marketing brief). Everything is optional; without it the generic texts are used.
    headline: text(200).nullable().optional(), periodText: text(80).nullable().optional(),
    eligibilityNotes: z.array(text(240)).max(6).nullable().optional(), ctaLabel: text(40).nullable().optional(),
    endedText: text(120).nullable().optional(), termsAcceptLabel: text(160).nullable().optional(), termsContinueLabel: text(40).nullable().optional(),
    identifierLabel: text(60).nullable().optional(), identifierPlaceholder: text(60).nullable().optional(),
    verifyErrorText: text(400).nullable().optional(), alreadyJoinedText: text(160).nullable().optional(),
    winHeadlines: z.array(text(120)).max(20).nullable().optional(), noRewardMessages: z.array(text(160)).max(20).nullable().optional(),
    /** "{value}" is replaced by the reward's display value. */
    rewardLine: text(160).nullable().optional(), creditNote: text(200).nullable().optional(),
    openingSub: text(80).nullable().optional(),
    /** Replaces the campaign title on the first screen only. */
    landingTitle: text(80).nullable().optional(),
    /** Title printed inside the coupon; with it the coupon reads "<name> <value> <unit>" on one line and carries the credit note. */
    couponTitle: text(60).nullable().optional(),
    /** One fixed sentence under the thank-you title of a no-prize result. */
    noRewardSub: text(160).nullable().optional(),
    chancesText: text(80).nullable().optional(), contactLabel: text(60).nullable().optional(), contactHelpLabel: text(60).nullable().optional(),
  }).nullable().optional(),
  /** Which second factor is matched with the registered phone. Default BRAND_ID. */
  verifyBy: z.enum(['BRAND_ID', 'NICKNAME', 'PHONE']).optional(),
  /** false = the result is credited automatically: no "send a screenshot to CS" step is shown. Default true. */
  claimViaCs: z.boolean().optional(),
  /** true = csUrl is the real, confirmed contact link, so it is shown as a working link even while other values are still mock. */
  csUrlConfirmed: z.boolean().optional(),
  /** true = every committed draw is queued for the marketing collection sheet (sent only when the server has a webhook configured). */
  sheetSync: z.boolean().optional(),
  brandLogo: z.string().refine(isAllowedAsset, 'asset path not in allowlist').nullable().optional(),
  /** Smaller (stacked) logo for the corner of every screen after the first. Falls back to brandLogo. */
  brandLogoCompact: z.string().refine(isAllowedAsset, 'asset path not in allowlist').nullable().optional(),
  /** true = the version line under the terms text is not shown to customers (the version is still stored with each acceptance). */
  hideTermsVersion: z.boolean().optional(),
  /** true = a no-prize result shows only the message, without the member / reference box. */
  hideNoRewardDetails: z.boolean().optional(),
  /** The wide logo, centred, on every screen (instead of a corner logo after the first screen). */
  logoCentered: z.boolean().optional(),
  /** PHONE campaigns only: the member also types a nickname. It is stored with the member, but only the phone decides eligibility. */
  collectNickname: z.boolean().optional(),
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
