// View models shared by the customer UI, the production API gateway and the isolated demo gateway.
// Nothing here carries weights, stock or other draw internals.
export type PublicState = 'COMING_SOON' | 'ACTIVE' | 'ENDED' | 'MAINTENANCE';

export interface CampaignCopy {
  /** Small line above the campaign title on the landing screen. */
  eyebrow?: string | null;
  tagline?: string | null;
  subhead?: string | null;
  couponOverview?: string | null;
  dateNote?: string | null;
  claimInstruction?: string | null;
  resultNotice?: string | null;
  disclosure?: string | null;
  privacyHint?: string | null;
  /** Campaign-specific wording from the marketing brief. All optional. */
  headline?: string | null;
  periodText?: string | null;
  eligibilityNotes?: string[] | null;
  ctaLabel?: string | null;
  endedText?: string | null;
  termsAcceptLabel?: string | null;
  termsContinueLabel?: string | null;
  identifierLabel?: string | null;
  identifierPlaceholder?: string | null;
  verifyErrorText?: string | null;
  alreadyJoinedText?: string | null;
  winHeadlines?: string[] | null;
  noRewardMessages?: string[] | null;
  rewardLine?: string | null;
  creditNote?: string | null;
  openingSub?: string | null;
  /** Replaces the campaign title on the first screen only. */
  landingTitle?: string | null;
  couponTitle?: string | null;
  noRewardSub?: string | null;
  /** Replaces "chances left: N" on the gift selection screen (e.g. "one chance per ID"). */
  chancesText?: string | null;
  /** Label of the contact-admin button on a winning result. */
  contactLabel?: string | null;
  /** Label of the contact-admin button shown with the "member not found" message. */
  contactHelpLabel?: string | null;
}

export interface PublicCampaign {
  slug: string;
  title: string;
  state: PublicState;
  startAt: string | null;
  endAtExclusive: string | null;
  timezone: string;
  themeKey: string;
  termsVersion: string | null;
  copy: CampaignCopy;
  brandLogo: string | null;
  /** Logo for the corner of the screens after the first (null = same as brandLogo). */
  brandLogoCompact: string | null;
  hideTermsVersion: boolean;
  hideNoRewardDetails: boolean;
  giftCount: number;
  rewardsOverview: { name: string; displayValue: string }[];
  /** Which identifier the verify form asks for next to the phone number. */
  verifyBy: 'BRAND_ID' | 'NICKNAME' | 'PHONE';
  logoCentered: boolean;
  collectNickname: boolean;
  /** false when rewards are credited automatically (no screenshot / contact-CS step). */
  claimViaCs: boolean;
  /** Official contact link (LINE etc.). Null while the campaign only has a placeholder link. */
  contactUrl: string | null;
  /** true when values are development mock data — UI shows an explicit label. */
  mock: boolean;
}

export interface TermsDoc { version: string; termsText: string; privacyText: string }

export type MeStatus = 'CAN_DRAW' | 'REVEAL_PENDING' | 'RESULT_PENDING' | 'NO_CHANCES' | 'CAMPAIGN_NOT_ACTIVE' | 'TERMS_REQUIRED';
export interface MeState {
  status: MeStatus;
  remaining: number;
  total: number;
  intentId: string | null;
  pendingReference: string | null;
  hasHistory: boolean;
}

export interface ResultView {
  reference: string;
  outcome: 'COUPON' | 'NO_REWARD';
  reward: { name: string; displayValue: string; conditions: string; imagePath: string | null } | null;
  giftNo: number | null;
  chanceNo: number;
  createdAt: string;
  claimStatus: string;
  acknowledged: boolean;
}

/** A committed draw before its owner tapped the mystery coupon. Deliberately carries no outcome and no reward. */
export interface SealedDraw { reference: string; giftNo: number | null; chanceNo: number; createdAt: string; revealed: boolean }

/** The draw call answers with an opaque handle only; the reward is fetched later by the reveal operation. */
export interface DrawResponse { draw: SealedDraw; remaining: number; replayed: boolean }

export interface ResultsBundle {
  owner: { brandId: string; mobile: string; nickname?: string | null };
  results: ResultView[];
  /** Committed draws still waiting for the coupon tap. */
  sealed: SealedDraw[];
  csUrl: string | null;
  remaining: number;
}

export class GatewayError extends Error {
  constructor(public code: string, message: string, public status = 0) { super(message); }
}

/** The seven customer screens talk only to this interface. Production = HTTP API; demo = isolated in-memory mock. */
export interface CampaignGateway {
  terms(): Promise<TermsDoc>;
  acceptTerms(version: string): Promise<void>;
  verify(brandId: string, mobile: string): Promise<{ remaining: number; hasHistory: boolean }>;
  me(): Promise<MeState>;
  draw(intentId: string, giftNo: number, idempotencyKey: string): Promise<DrawResponse>;
  results(): Promise<ResultsBundle>;
  /** Idempotent: returns the reward the server already committed for this draw. Never draws, never deducts. */
  reveal(reference: string): Promise<ResultView>;
  acknowledge(reference: string): Promise<void>;
  logout(): Promise<void>;
}
