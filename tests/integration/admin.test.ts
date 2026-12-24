import ExcelJS from 'exceljs';
import { afterAll, describe, expect, it } from 'vitest';
import { closePool, pool } from '@/server/db/pool';
import { can } from '@/server/auth/permissions';
import { createReward, listRewards, updateReward } from '@/server/rewards/admin';
import { adjustEligibility, customerDetail, listCustomers } from '@/server/admin-customers';
import { exportWinners, listWinners, updateClaim, winnerDetail } from '@/server/claims/service';
import { createCampaign, getSettings, publishTerms, updateSettings } from '@/server/settings/service';
import { auditLog, dashboard } from '@/server/dashboard';
import { hashPassword } from '@/server/crypto';
import { login } from '@/server/auth/admin';
import { acknowledgeResult } from '@/server/rewards/draw';
import { parseCsv } from '@/lib/csv';
import { drawOnce, errCode, makeAdmin, makeCampaign, makeCustomer, signIn, snapshot, uuid } from '../helpers/db';

afterAll(closePool);

async function wonDraw(c: Awaited<ReturnType<typeof makeCampaign>>, over: Partial<{ brandId: string }> = {}) {
  const cust = await makeCustomer(c, 1, over);
  await signIn(c, cust);
  return { cust, draw: await drawOnce(c, cust) };
}

describe('rewards administration', () => {
  it('T28 stale expected version is rejected: no lost update', async () => {
    const c = await makeCampaign({ rewards: [{ weight: 10, stock: 100 }] });
    const a = await makeAdmin(c, ['OPERATION']);
    const b = await makeAdmin(c, ['OWNER']);
    const rid = c.rewardIds[0]!;
    await updateReward(a, rid, 1, { weight: 20 }, 'first writer', 'r1');
    const e = await updateReward(b, rid, 1, { weight: 99 }, 'stale writer', 'r2').catch((x) => x);
    expect(e.code).toBe('VERSION_CONFLICT');
    expect(e.status).toBe(409);
    const row = (await pool().query(`SELECT weight, version FROM rewards WHERE id = $1`, [rid])).rows[0];
    expect(row).toEqual({ weight: 20, version: 2 });
  });

  it('stock edits preserve issued quantity and cannot go below it', async () => {
    const c = await makeCampaign({ rewards: [{ weight: 1, stock: 5 }] });
    const op = await makeAdmin(c, ['OPERATION']);
    for (let i = 0; i < 3; i++) await wonDraw(c);
    const rid = c.rewardIds[0]!;
    expect(await errCode(updateReward(op, rid, 1, { stockTotal: 2 }, 'too low', 'r'))).toBe('STOCK_BELOW_ISSUED');
    await updateReward(op, rid, 1, { stockTotal: 10 }, 'top up', 'r');
    const row = (await pool().query(`SELECT stock_total, stock_remaining FROM rewards WHERE id = $1`, [rid])).rows[0];
    expect(row).toEqual({ stock_total: 10, stock_remaining: 7 }); // issued stays 3
    const list = await listRewards(c.id);
    expect(list.rewards[0]).toMatchObject({ issued: 3, effectivePercent: 100 });
    expect(await errCode(createReward(op, { name: 'x', displayValue: 'y', conditions: 'z', weight: 1, stockTotal: 1, imagePath: 'https://evil.example/x.png' }, 'bad image', 'r'))).toBe('VALIDATION');
  });

  it('effective odds: A60/B30/C10 with C locked shows 66.67 / 33.33 / 0', async () => {
    const c = await makeCampaign({ rewards: [{ weight: 60, stock: 10 }, { weight: 30, stock: 10 }, { weight: 10, stock: 10, locked: true }] });
    const list = await listRewards(c.id);
    expect(list.rewards.map((r) => r.effectivePercent)).toEqual([66.6667, 33.3333, 0]);
  });

  it('T27 permission matrix denies stock changes to CS, AUDITOR and EXPORTER (HTTP 403 path is covered in e2e)', () => {
    for (const roles of [['CS'], ['AUDITOR'], ['EXPORTER'], ['CS', 'EXPORTER'], []]) expect(can(roles, 'rewards.edit')).toBe(false);
    expect(can(['OPERATION'], 'rewards.edit')).toBe(true);
  });
});

describe('eligibility adjustments', () => {
  it('adjustment is audited with reason, versioned, and can never drop below used chances', async () => {
    const c = await makeCampaign();
    const op = await makeAdmin(c, ['OPERATION']);
    const { cust } = await wonDraw(c);
    const cur = (await pool().query(`SELECT version FROM eligibilities WHERE campaign_id = $1 AND customer_id = $2`, [c.id, cust.id])).rows[0].version;
    expect(await errCode(adjustEligibility(op, cust.id, { totalChances: 0, expectedVersion: cur, reason: 'bad' }, 'r'))).toBe('BELOW_USED');
    expect(await errCode(adjustEligibility(op, cust.id, { totalChances: 3, expectedVersion: cur - 1, reason: 'stale' }, 'r'))).toBe('VERSION_CONFLICT');
    await adjustEligibility(op, cust.id, { totalChances: 3, expectedVersion: cur, reason: 'approved goodwill' }, 'r');
    const detail = await customerDetail(op, cust.id);
    expect(detail).toMatchObject({ totalChances: 3, usedChances: 1, masked: true });
    expect(detail.brandId).not.toBe(cust.brandId); // OPERATION sees masked identifiers
    expect(detail.adjustments[0]).toMatchObject({ reason: 'approved goodwill', actor: op.admin.subject });
    const owner = await makeAdmin(c, ['OWNER']);
    const full = await listCustomers(owner, { q: cust.mobile });
    expect(full.items[0]).toMatchObject({ brandId: cust.brandId, mobile: cust.mobile });
    const partial = await listCustomers(owner, { q: cust.brandId.slice(0, 4) }); // no prefix harvesting
    expect(partial.items).toHaveLength(0);
  });
});

describe('claims', () => {
  it('T29 concurrent CS updates: exactly one transition and one fulfilment record', async () => {
    const c = await makeCampaign();
    const cs1 = await makeAdmin(c, ['CS']);
    const cs2 = await makeAdmin(c, ['CS']);
    const { draw } = await wonDraw(c);
    const ref = draw.result.reference;
    const results = await Promise.allSettled([
      updateClaim(cs1, ref, { status: 'DELIVERED', expectedVersion: 1, reason: 'handed over coupon' }, 'r1'),
      updateClaim(cs2, ref, { status: 'DELIVERED', expectedVersion: 1, reason: 'handed over coupon' }, 'r2'),
      updateClaim(cs1, ref, { status: 'CLAIMED', expectedVersion: 1, reason: 'customer contacted' }, 'r3'),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[]).every((r) => r.reason.code === 'VERSION_CONFLICT')).toBe(true);
    const hist = await pool().query(`SELECT count(*)::int AS n FROM claims_history h JOIN draws d ON d.id = h.draw_id WHERE d.reference_id = $1`, [ref]);
    expect(hist.rows[0].n).toBe(1);
    // final states cannot be left
    const v = (await pool().query(`SELECT version, claim_status FROM draws WHERE reference_id = $1`, [ref])).rows[0];
    if (v.claim_status === 'DELIVERED') expect(await errCode(updateClaim(cs1, ref, { status: 'CLAIMED', expectedVersion: v.version, reason: 'undo' }, 'r'))).toBe('INVALID_TRANSITION');
  });

  it('T30 cancel needs OWNER + reason, is audited, and returns neither stock nor chance', async () => {
    const c = await makeCampaign({ rewards: [{ weight: 1, stock: 4 }] });
    const cs = await makeAdmin(c, ['CS']);
    const owner = await makeAdmin(c, ['OWNER']);
    const { cust, draw } = await wonDraw(c);
    const before = await snapshot(c);
    expect(await errCode(updateClaim(cs, draw.result.reference, { status: 'CANCELLED', expectedVersion: 1, reason: 'cs tries' }, 'r'))).toBe('FORBIDDEN');
    await updateClaim(owner, draw.result.reference, { status: 'CANCELLED', expectedVersion: 1, reason: 'duplicate identity confirmed' }, 'r');
    const after = await snapshot(c);
    expect(after.stock).toEqual(before.stock);
    expect(after.used).toBe(before.used);
    const e = (await pool().query(`SELECT used_chances FROM eligibilities WHERE campaign_id = $1 AND customer_id = $2`, [c.id, cust.id])).rows[0];
    expect(e.used_chances).toBe(1);
    const audit = await pool().query(`SELECT reason, redacted_changes, actor_roles FROM audit_events WHERE campaign_id = $1 AND action = 'CLAIM_STATUS_CHANGED'`, [c.id]);
    expect(audit.rows[0]).toMatchObject({ reason: 'duplicate identity confirmed', actor_roles: 'OWNER' });
    expect(audit.rows[0].redacted_changes).toMatchObject({ from: 'PENDING', to: 'CANCELLED' });
    await expect(pool().query(`DELETE FROM audit_events WHERE campaign_id = $1`, [c.id])).rejects.toThrow(/immutable/);
  });

  it('T31 forged / foreign references find nothing; real ones resolve to the DB record with role-based masking', async () => {
    const c = await makeCampaign();
    const other = await makeCampaign();
    const cs = await makeAdmin(c, ['CS']);
    const op = await makeAdmin(c, ['OPERATION']);
    const { cust, draw } = await wonDraw(c);
    const foreign = await wonDraw(other);
    expect(await errCode(winnerDetail(cs, 'RW-FAKE-FAKE-FAKE'))).toBe('NOT_FOUND');
    expect(await errCode(winnerDetail(cs, foreign.draw.result.reference))).toBe('NOT_FOUND'); // other campaign's reference
    expect(await errCode(winnerDetail(cs, `${draw.result.reference}' OR '1'='1`))).toBe('NOT_FOUND');
    const real = await winnerDetail(cs, draw.result.reference.toLowerCase());
    expect(real).toMatchObject({ brandId: cust.brandId, mobile: cust.mobile, claimStatus: 'PENDING', masked: false });
    const masked = await winnerDetail(op, draw.result.reference);
    expect(masked.masked).toBe(true);
    expect(masked.mobile).not.toBe(cust.mobile);
    expect(masked.allowedTransitions).toEqual([]);
    const list = await listWinners(cs, { q: cust.mobile });
    expect(list.items).toHaveLength(1);
    expect(list.items[0]!.mobile).not.toBe(cust.mobile); // list is always masked
    const viewed = await pool().query(`SELECT count(*)::int AS n FROM audit_events WHERE campaign_id = $1 AND action = 'WINNER_PII_VIEWED'`, [c.id]);
    expect(viewed.rows[0].n).toBe(1);
  });

  it('T32 export: formula-injection neutralised, leading zeros kept, audited; role gate requires EXPORTER + read role', async () => {
    const c = await makeCampaign({ rewards: [{ name: '=HYPERLINK("http://evil","x")', weight: 1, stock: 5 }] });
    const exporter = await makeAdmin(c, ['CS', 'EXPORTER']);
    const evil = `=1+${Date.now()}`;
    const { cust } = await wonDraw(c, { brandId: evil });
    const zero = await wonDraw(c, { brandId: `000${Date.now()}` });
    const out = await exportWinners(exporter, {}, 'csv', 'req');
    const rows = parseCsv(out.body.toString('utf8'));
    const cells = rows.flat();
    expect(cells).toContain(`'${evil}`);
    expect(cells).toContain(`'=HYPERLINK("http://evil","x")`);
    expect(cells.filter((x) => /^[=+\-@]/.test(x))).toEqual([]);
    expect(cells).toContain(zero.cust.brandId);
    expect(cells).toContain(cust.mobile);
    const x = await exportWinners(exporter, {}, 'xlsx', 'req');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(x.body as unknown as ArrayBuffer);
    const ws = wb.worksheets[0]!;
    let formulas = 0;
    const values: string[] = [];
    ws.eachRow((row) => row.eachCell((cell) => { if (cell.type === ExcelJS.ValueType.Formula) formulas++; values.push(String(cell.value)); }));
    expect(formulas).toBe(0);
    expect(values).toContain(zero.cust.brandId);
    const audit = await pool().query(`SELECT redacted_changes FROM audit_events WHERE campaign_id = $1 AND action = 'WINNERS_EXPORTED'`, [c.id]);
    expect(audit.rowCount).toBe(2);
    expect(audit.rows[0].redacted_changes.rows).toBe(2);
    // role gate (enforced by the route via requirePermission('export.pii'))
    expect(can(['CS', 'EXPORTER'], 'export.pii')).toBe(true);
    for (const roles of [['OWNER'], ['CS'], ['OPERATION'], ['AUDITOR'], ['EXPORTER']]) expect(can(roles, 'export.pii')).toBe(false);
  });
});

describe('settings and activation gate', () => {
  async function draft() {
    const c = await makeCampaign({ status: 'DRAFT', config: {} });
    await pool().query(`UPDATE campaigns SET start_at = NULL, end_at_exclusive = NULL, current_terms_version = NULL, reward_mode = NULL, redistribution = NULL, approved_at = NULL, approved_by = NULL WHERE id = $1`, [c.id]);
    return c;
  }
  const approval = { approver: 'TEST APPROVER', date: '2026-12-01', evidence: 'ticket-1' };
  const fullConfig = (over: Record<string, unknown> = {}) => ({
    defaultChances: 1, brandLogo: '/themes/christmas/tree.svg', copy: { tagline: 't', couponOverview: 'c' }, csUrl: 'https://cs.example.invalid/x', claimPolicy: 'p',
    importPolicy: { sameMobileMultipleIds: 'CONFLICT', allowZeroChances: false }, securityPolicy: 's', peakConcurrency: 10, retentionPolicy: 'r', rewardConfigApproval: approval, uatApproval: approval,
    approvalEvidence: 'e', decisions: Object.fromEntries(['D01', 'D02', 'D03', 'D04', 'D05', 'D06', 'D07', 'D08', 'D09', 'D10'].map((d) => [d, approval])), ...over,
  });

  it('T07 activation with missing approved config is rejected server-side with a readiness report; nothing changes', async () => {
    const c = await draft();
    const owner = await makeAdmin(c, ['OWNER']);
    const e = await updateSettings(owner, 1, { status: 'ACTIVE' }, 'try to go live', 'r').catch((x) => x);
    expect(e.code).toBe('ACTIVATION_BLOCKED');
    expect(e.details.missing).toEqual(expect.arrayContaining(['startAt', 'endAtExclusive', 'defaultChances', 'rewardMode', 'termsVersion', 'csUrl', 'uatApproval', 'decision.D01', 'decision.D10']));
    const row = (await pool().query(`SELECT status, config_version FROM campaigns WHERE id = $1`, [c.id])).rows[0];
    expect(row).toEqual({ status: 'DRAFT', config_version: 1 });
    // the DB CHECK is a second barrier even if the application gate were bypassed
    await expect(pool().query(`UPDATE campaigns SET status = 'ACTIVE' WHERE id = $1`, [c.id])).rejects.toMatchObject({ code: '23514' });
  });

  it('T45 CS URL or terms unset keeps activation blocked; complete approved config activates and records approver', async () => {
    const c = await draft();
    const owner = await makeAdmin(c, ['OWNER']);
    const start = new Date(Date.now() - 3600_000).toISOString(), end = new Date(Date.now() + 86400_000).toISOString();
    await updateSettings(owner, 1, { startAt: start, endAtExclusive: end, rewardMode: 'GUARANTEED', redistribution: 'RENORMALIZE', config: fullConfig({ csUrl: null }) }, 'fill', 'r');
    let e = await updateSettings(owner, 2, { status: 'ACTIVE' }, 'go', 'r').catch((x) => x);
    expect([...e.details.missing].sort()).toEqual(['csUrl', 'privacyNotice', 'termsVersion']);
    await updateSettings(owner, 2, { config: { csUrl: 'https://cs.example.invalid/x' } }, 'cs url', 'r');
    e = await updateSettings(owner, 3, { status: 'ACTIVE' }, 'go', 'r').catch((x) => x);
    expect([...e.details.missing].sort()).toEqual(['privacyNotice', 'termsVersion']);
    expect(await errCode(updateSettings(owner, 3, { config: { csUrl: 'http://insecure.example' } }, 'bad', 'r'))).toBe('VALIDATION');
    expect(await errCode(updateSettings(owner, 3, { config: { csUrl: 'javascript:alert(1)' } }, 'bad', 'r'))).toBe('VALIDATION');
    await updateSettings(owner, 3, { currentTermsVersion: 'V1' }, 'terms', 'r');
    const ok = await updateSettings(owner, 4, { status: 'ACTIVE' }, 'approved launch (test)', 'r');
    expect(ok.status).toBe('ACTIVE');
    const row = (await pool().query(`SELECT status, approved_by, approved_at FROM campaigns WHERE id = $1`, [c.id])).rows[0];
    expect(row.approved_by).toBe(owner.admin.subject);
    expect(row.approved_at).not.toBeNull();
    // an ACTIVE campaign cannot be edited into a non-ready state
    expect(await errCode(updateSettings(owner, 5, { config: { csUrl: null } }, 'remove', 'r'))).toBe('ACTIVATION_BLOCKED');
  });

  it('T07b in production, mock-flagged configuration blocks activation and hides the campaign from the public', async () => {
    const c = await draft();
    const owner = await makeAdmin(c, ['OWNER']);
    const start = new Date(Date.now() - 3600_000).toISOString(), end = new Date(Date.now() + 86400_000).toISOString();
    await updateSettings(owner, 1, { startAt: start, endAtExclusive: end, rewardMode: 'GUARANTEED', redistribution: 'RENORMALIZE', currentTermsVersion: 'V1',
      config: fullConfig({ mock: true, brandLogo: '/themes/christmas/brand-placeholder.svg' }) }, 'fill', 'r');
    process.env.APP_ENV = 'production';
    try {
      const e = await updateSettings(owner, 2, { status: 'ACTIVE' }, 'go', 'r').catch((x) => x);
      expect(e.code).toBe('ACTIVATION_BLOCKED');
      expect([...e.details.missing].sort()).toEqual(['brandLogo', 'noMockValues']);
      const { publicCampaignView } = await import('@/server/campaigns');
      const live = await makeCampaign({ config: { mock: true } }); // ACTIVE row with mock flag (as a local seed would have)
      expect(await publicCampaignView(live.slug)).toBeNull();
      const cust = await makeCustomer(live);
      const { acceptTerms } = await import('@/server/eligibility/terms');
      expect(await errCode(acceptTerms(live.slug, null, 'V1'))).toBe('NOT_FOUND');
      const { performDraw } = await import('@/server/rewards/draw');
      expect(await errCode(performDraw({ campaignId: live.id, customerId: cust.id, intentId: uuid(), idempotencyKey: 'k'.repeat(20), giftNo: 1 }))).toBe('CAMPAIGN_NOT_ACTIVE');
    } finally { process.env.APP_ENV = 'test'; }
    const ok = await updateSettings(owner, 2, { status: 'ACTIVE' }, 'local mock activation', 'r');
    expect(ok.status).toBe('ACTIVE');
  });

  it('OPERATION can edit a draft but cannot publish or touch a live campaign; terms versions are immutable', async () => {
    const c = await draft();
    const op = await makeAdmin(c, ['OPERATION']);
    await updateSettings(op, 1, { title: 'Draft title' }, 'draft edit', 'r');
    expect(await errCode(updateSettings(op, 2, { status: 'ACTIVE' }, 'publish', 'r'))).toBe('FORBIDDEN');
    expect(await errCode(updateSettings(op, 2, { status: 'PAUSED' }, 'status', 'r'))).toBe('FORBIDDEN');
    const live = await makeCampaign();
    const op2 = await makeAdmin(live, ['OPERATION']);
    expect(await errCode(updateSettings(op2, 1, { title: 'x' }, 'live edit', 'r'))).toBe('FORBIDDEN');
    expect(await errCode(publishTerms(op, { version: 'V1', termsText: 'changed', privacyText: 'changed', reason: 'overwrite' }, 'r'))).toBe('CONFLICT');
    await publishTerms(op, { version: 'V2', termsText: 'new', privacyText: 'new', reason: 'new version' }, 'r');
    await expect(pool().query(`UPDATE terms_versions SET terms_text = 'tampered' WHERE campaign_id = $1`, [c.id])).rejects.toThrow(/immutable/);
    const s = await getSettings(c.id);
    expect(s.terms.map((t) => t.version).sort()).toEqual(['V1', 'V2']);
    expect(s.readiness.ready).toBe(false);
  });

  it('only a platform admin can create campaigns; new campaigns are DRAFT with no business defaults', async () => {
    const c = await makeCampaign();
    const plain = await makeAdmin(c, ['OWNER']);
    const platform = await makeAdmin(c, ['OWNER'], true);
    const slug = `new-${Date.now()}`;
    expect(await errCode(createCampaign(plain.admin, { slug, title: 'N', themeKey: 'christmas-2026' }, 'r'))).toBe('FORBIDDEN');
    const made = await createCampaign(platform.admin, { slug, title: 'N', themeKey: 'christmas-2026' }, 'r');
    const row = (await pool().query(`SELECT status, start_at, reward_mode, current_terms_version, config FROM campaigns WHERE id = $1`, [made.id])).rows[0];
    expect(row).toEqual({ status: 'DRAFT', start_at: null, reward_mode: null, current_terms_version: null, config: {} });
  });
});

describe('dashboard and audit', () => {
  it('T42 aggregates reconcile with committed rows and contain no PII', async () => {
    const c = await makeCampaign({ rewardMode: 'ALLOW_NO_REWARD', noRewardWeight: 50, rewards: [{ weight: 50, stock: 100 }, { weight: 10, stock: 7, locked: true }] });
    const owner = await makeAdmin(c, ['OWNER']);
    const custs = [];
    for (let i = 0; i < 12; i++) {
      const cu = await makeCustomer(c, 2);
      custs.push(cu);
      if (i < 9) {
        await signIn(c, cu);
        const d = await drawOnce(c, cu);
        if (i < 4) { await acknowledgeResult(pool(), c.id, cu.id, d.result.reference); await drawOnce(c, cu); }
      }
    }
    await makeCustomer(c, 1, { status: 'BLOCKED' });
    const d = await dashboard(owner, {});
    if (d.limited) throw new Error('expected full dashboard');
    const truth = (await pool().query(
      `SELECT (SELECT count(*)::int FROM draws WHERE campaign_id = $1) AS draws, (SELECT count(DISTINCT customer_id)::int FROM draws WHERE campaign_id = $1) AS participants,
              (SELECT count(*)::int FROM draws WHERE campaign_id = $1 AND outcome = 'COUPON') AS coupons, (SELECT sum(used_chances)::int FROM eligibilities WHERE campaign_id = $1) AS used,
              (SELECT sum(stock_total - stock_remaining)::int FROM rewards WHERE campaign_id = $1) AS issued`, [c.id])).rows[0];
    expect(d).toMatchObject({ eligibleCustomers: 12, participants: 9, draws: 13, usedChances: 13, totalChances: 25 });
    expect(d.draws).toBe(truth.draws);
    expect(d.participants).toBe(truth.participants);
    expect(d.usedChances).toBe(truth.used);
    expect(d.coupons).toBe(truth.coupons);
    expect(d.coupons + d.noReward).toBe(d.draws);
    expect(d.stock.reduce((n: number, r) => n + Number(r.issued), 0)).toBe(truth.issued);
    expect(truth.issued).toBe(d.coupons);
    expect(d.stockRemainingLocked).toBe(7);
    expect(d.stockRemainingAvailable).toBe(100 - d.coupons);
    const text = JSON.stringify(d);
    for (const cu of custs) { expect(text).not.toContain(cu.mobile); expect(text).not.toContain(cu.brandId); }
    const cs = await makeAdmin(c, ['CS']);
    const limited = await dashboard(cs, {});
    expect(limited.limited).toBe(true);
    expect(Object.keys(limited).sort()).toEqual(['claims', 'limited']);
  });

  it('audit log: OWNER/AUDITOR see everything, others only their own actions; entries never contain full PII', async () => {
    const c = await makeCampaign();
    const owner = await makeAdmin(c, ['OWNER']);
    const op = await makeAdmin(c, ['OPERATION']);
    const cs = await makeAdmin(c, ['CS']);
    const { cust, draw } = await wonDraw(c);
    await updateReward(op, c.rewardIds[0]!, 1, { weight: 5 }, 'tune', 'r');
    await winnerDetail(cs, draw.result.reference);
    await listCustomers(owner, { q: cust.mobile });
    const all = await auditLog(owner, {});
    expect(all.scope).toBe('all');
    expect(new Set(all.items.map((i) => i.action))).toEqual(new Set(['DRAW_COMMITTED', 'REWARD_UPDATED', 'WINNER_PII_VIEWED', 'CUSTOMER_SEARCH']));
    const own = await auditLog(op, {});
    expect(own.scope).toBe('own');
    expect(own.items.map((i) => i.action)).toEqual(['REWARD_UPDATED']);
    // Nothing personal is STORED in the trail …
    const stored = (await pool().query(`SELECT redacted_changes::text || coalesce(reason, '') || coalesce(entity_id, '') AS t FROM audit_events WHERE campaign_id = $1`, [c.id])).rows.map((x) => x.t).join('|');
    expect(stored).not.toContain(cust.mobile);
    expect(stored).not.toContain(cust.brandId);
    // … the member is looked up when the list is read: in full for a role with customers.pii, masked for everyone else.
    expect(all.items.find((i) => i.action === 'DRAW_COMMITTED')!.member).toMatchObject({ mobile: cust.mobile, brandId: cust.brandId });
    expect(all.items.find((i) => i.action === 'REWARD_UPDATED')!.member).toBeNull();
    const seenByAuditor = await auditLog(await makeAdmin(c, ['AUDITOR']), {});
    expect(seenByAuditor.memberMasked).toBe(true);
    const text = JSON.stringify(seenByAuditor);
    expect(text).not.toContain(cust.mobile);
    expect(text).not.toContain(cust.brandId);
    expect(seenByAuditor.items.find((i) => i.action === 'DRAW_COMMITTED')!.member).toMatchObject({ nickname: null });
    expect(all.items.find((i) => i.action === 'REWARD_UPDATED')).toMatchObject({ reason: 'tune', actor: op.admin.subject, roles: 'OPERATION' });
  });

  it('admin login: wrong password, unknown user and inactive user are indistinguishable; throttled', async () => {
    const c = await makeCampaign();
    const a = await makeAdmin(c, ['OWNER']);
    await pool().query(`INSERT INTO admin_credentials(admin_id, password_hash) VALUES ($1,$2)`, [a.admin.id, await hashPassword('correct horse battery')]);
    const ok = await login(a.admin.subject.toUpperCase(), 'correct horse battery', 'ip-login-ok');
    expect(ok.token.length).toBeGreaterThan(30);
    const stored = await pool().query(`SELECT token_hash FROM admin_sessions WHERE admin_id = $1`, [a.admin.id]);
    expect(stored.rows[0].token_hash).not.toContain(ok.token); // only a hash is stored
    const wrong = await login(a.admin.subject, 'wrong', 'ip-login-1').catch((x) => x);
    const unknown = await login('nobody@test.local', 'wrong', 'ip-login-2').catch((x) => x);
    expect([wrong.code, unknown.code]).toEqual(['INVALID_LOGIN', 'INVALID_LOGIN']);
    expect(wrong.message).toBe(unknown.message);
    await pool().query(`UPDATE admin_users SET active = false WHERE id = $1`, [a.admin.id]);
    expect(await errCode(login(a.admin.subject, 'correct horse battery', 'ip-login-3'))).toBe('INVALID_LOGIN');
    const codes = [];
    for (let i = 0; i < 9; i++) codes.push(await errCode(login('victim@test.local', 'x', `ip-l-${i}`)));
    expect(codes.at(-1)).toBe('RATE_LIMITED');
  });
});
