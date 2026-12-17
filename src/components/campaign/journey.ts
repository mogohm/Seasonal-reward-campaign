// Explicit customer journey for the seven-step flow. Pure data + pure functions so it can be unit tested.
// The server stays the authority on what was drawn and revealed; this table only decides which screen
// transitions the client is allowed to make, so a stray timer or tap can never jump over a mandatory stage.
export type JourneyState =
  | 'LANDING' | 'TERMS_REQUIRED' | 'VERIFY_REQUIRED' | 'GIFT_SELECTION' | 'DRAW_PENDING'
  | 'GIFT_OPENING' | 'COUPON_READY' | 'COUPON_REVEALING' | 'RESULT' | 'HISTORY' | 'ERROR';

export type Step = 'landing' | 'terms' | 'verify' | 'gifts' | 'opening' | 'coupon' | 'result';

/** Normal forward moves. Anything not listed is refused. */
const ALLOWED: Record<JourneyState, readonly JourneyState[]> = {
  LANDING: ['TERMS_REQUIRED', 'VERIFY_REQUIRED'],
  TERMS_REQUIRED: ['VERIFY_REQUIRED', 'LANDING'],
  VERIFY_REQUIRED: ['GIFT_SELECTION', 'COUPON_READY', 'RESULT', 'TERMS_REQUIRED', 'LANDING', 'ERROR'],
  GIFT_SELECTION: ['DRAW_PENDING', 'HISTORY', 'RESULT', 'COUPON_READY', 'TERMS_REQUIRED', 'LANDING', 'ERROR'],
  // Only a server-confirmed commit opens the box. A failed request returns to selection without a new draw.
  DRAW_PENDING: ['GIFT_OPENING', 'GIFT_SELECTION', 'COUPON_READY', 'RESULT', 'ERROR', 'LANDING', 'TERMS_REQUIRED'],
  // The opening sequence has exactly one exit: the sealed coupon. Never straight to the result.
  GIFT_OPENING: ['COUPON_READY'],
  // The coupon waits for an explicit tap. No timer may move it on.
  COUPON_READY: ['COUPON_REVEALING', 'LANDING'],
  COUPON_REVEALING: ['RESULT', 'COUPON_READY', 'LANDING'],
  RESULT: ['GIFT_SELECTION', 'HISTORY', 'LANDING', 'ERROR'],
  HISTORY: ['RESULT', 'GIFT_SELECTION', 'LANDING'],
  ERROR: ['LANDING', 'VERIFY_REQUIRED', 'GIFT_SELECTION', 'COUPON_READY', 'RESULT'],
};

export const canTransition = (from: JourneyState, to: JourneyState): boolean => from === to || ALLOWED[from].includes(to);

/** States in which a new draw request may be sent. Everything else must refuse to call the draw API. */
export const mayRequestDraw = (s: JourneyState): boolean => s === 'GIFT_SELECTION';
/** States in which the reveal operation may be sent. */
export const mayRequestReveal = (s: JourneyState): boolean => s === 'COUPON_READY';

export const STEP_OF: Record<JourneyState, Step> = {
  LANDING: 'landing', TERMS_REQUIRED: 'terms', VERIFY_REQUIRED: 'verify', GIFT_SELECTION: 'gifts', DRAW_PENDING: 'gifts',
  GIFT_OPENING: 'opening', COUPON_READY: 'coupon', COUPON_REVEALING: 'coupon', RESULT: 'result', HISTORY: 'result', ERROR: 'landing',
};

/** The state a freshly mounted screen starts in (first load or browser refresh), before the server is consulted. */
export const ENTRY_STATE: Record<Step, JourneyState> = {
  landing: 'LANDING', terms: 'TERMS_REQUIRED', verify: 'VERIFY_REQUIRED', gifts: 'GIFT_SELECTION',
  opening: 'GIFT_OPENING', coupon: 'COUPON_READY', result: 'RESULT',
};

/**
 * Where the server's answer sends a customer who is (re)entering the draw part of the journey.
 * A sealed coupon always wins, then an undelivered result, then gift selection, then what was already won.
 */
export function resumeState(me: { status: string; hasHistory: boolean }): JourneyState {
  switch (me.status) {
    case 'REVEAL_PENDING': return 'COUPON_READY';
    case 'RESULT_PENDING': return 'RESULT';
    case 'CAN_DRAW': return 'GIFT_SELECTION';
    case 'TERMS_REQUIRED': return 'TERMS_REQUIRED';
    default: return me.hasHistory ? 'RESULT' : 'ERROR';
  }
}
