// View models shared by the customer UI, the production API gateway and the isolated demo gateway.
// Nothing here carries weights, stock or other draw internals.
export type PublicState = 'COMING_SOON' | 'ACTIVE' | 'ENDED' | 'MAINTENANCE';

export interface CampaignCopy {
  tagline?: string | null;
  subhead?: string | null;
  couponOverview?: string | null;
  dateNote?: string | null;
  claimInstruction?: string | null;
  resultNotice?: string | null;
  disclosure?: string | null;
  privacyHint?: string | null;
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
  giftCount: number;
  rewardsOverview: { name: string; displayValue: string }[];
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
  owner: { brandId: string; mobile: string };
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
