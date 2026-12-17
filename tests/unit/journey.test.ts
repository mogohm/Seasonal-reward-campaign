import { describe, expect, it } from 'vitest';
import { canTransition, ENTRY_STATE, mayRequestDraw, mayRequestReveal, resumeState, STEP_OF, type JourneyState } from '@/components/campaign/journey';

const ALL: JourneyState[] = ['LANDING', 'TERMS_REQUIRED', 'VERIFY_REQUIRED', 'GIFT_SELECTION', 'DRAW_PENDING', 'GIFT_OPENING', 'COUPON_READY', 'COUPON_REVEALING', 'RESULT', 'HISTORY', 'ERROR'];

describe('seven-step journey state machine (V4)', () => {
  it('allows the required successful sequence', () => {
    const seq: JourneyState[] = ['GIFT_SELECTION', 'DRAW_PENDING', 'GIFT_OPENING', 'COUPON_READY', 'COUPON_REVEALING', 'RESULT'];
    for (let i = 0; i < seq.length - 1; i++) expect(canTransition(seq[i]!, seq[i + 1]!)).toBe(true);
  });
  it('the opening animation has exactly one exit: the sealed coupon', () => {
    for (const to of ALL) expect(canTransition('GIFT_OPENING', to)).toBe(to === 'COUPON_READY' || to === 'GIFT_OPENING');
    expect(canTransition('GIFT_OPENING', 'RESULT')).toBe(false);
  });
  it('the sealed coupon cannot reach the result without the reveal interaction', () => {
    expect(canTransition('COUPON_READY', 'RESULT')).toBe(false);
    expect(canTransition('COUPON_READY', 'GIFT_SELECTION')).toBe(false);
    expect(canTransition('COUPON_READY', 'COUPON_REVEALING')).toBe(true);
    expect(canTransition('COUPON_REVEALING', 'RESULT')).toBe(true);
    expect(canTransition('COUPON_REVEALING', 'COUPON_READY')).toBe(true); // failed reveal request: back to the sealed coupon
  });
  it('a draw may only be requested from gift selection, a reveal only from a ready coupon', () => {
    expect(ALL.filter(mayRequestDraw)).toEqual(['GIFT_SELECTION']);
    expect(ALL.filter(mayRequestReveal)).toEqual(['COUPON_READY']);
    for (const s of ['DRAW_PENDING', 'GIFT_OPENING', 'COUPON_READY', 'COUPON_REVEALING'] as const) {
      expect(canTransition(s, 'DRAW_PENDING')).toBe(s === 'DRAW_PENDING');
    }
    expect(canTransition('GIFT_SELECTION', 'GIFT_OPENING')).toBe(false); // never open a box without a confirmed draw
  });
  it('maps every state to one of the seven screens and every screen to an entry state', () => {
    expect(new Set(Object.values(STEP_OF))).toEqual(new Set(['landing', 'terms', 'verify', 'gifts', 'opening', 'coupon', 'result']));
    expect(Object.keys(ENTRY_STATE)).toHaveLength(7);
    for (const [step, state] of Object.entries(ENTRY_STATE)) expect(STEP_OF[state]).toBe(step);
  });
  it('recovery follows the server: sealed coupon first, then undelivered result, then selection, then history', () => {
    expect(resumeState({ status: 'REVEAL_PENDING', hasHistory: true })).toBe('COUPON_READY');
    expect(resumeState({ status: 'RESULT_PENDING', hasHistory: true })).toBe('RESULT');
    expect(resumeState({ status: 'CAN_DRAW', hasHistory: true })).toBe('GIFT_SELECTION');
    expect(resumeState({ status: 'TERMS_REQUIRED', hasHistory: false })).toBe('TERMS_REQUIRED');
    expect(resumeState({ status: 'NO_CHANCES', hasHistory: true })).toBe('RESULT');
    expect(resumeState({ status: 'NO_CHANCES', hasHistory: false })).toBe('ERROR');
  });
});
