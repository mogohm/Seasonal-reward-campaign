// LOCAL ONLY helper for recording the N8 walkthrough videos (scripts/record-n8-cases.mjs).
// The site has no way to choose an outcome, and must not get one. For a video of a given case this script changes
// the LOCAL mock campaign's own settings for a moment (the same values an admin can edit), lets the real server
// draw, and puts the settings back. It refuses to run against anything but a local database.
// Usage: node --conditions=react-server --import tsx scripts/n8-video-prep.ts <members|win VALUE|lose|notstarted|ended|restore>
import fs from 'node:fs';
import path from 'node:path';

for (const f of ['.env.local', '.env']) { const p = path.resolve(f); if (fs.existsSync(p)) { try { process.loadEnvFile(p); } catch { /* ignore */ } } }
const SLUG = 'n8th-secret-santa';
const STATE = path.resolve('.data/n8-video-state.json');

async function main() {
  const [cmd, arg] = process.argv.slice(2);
  const { env } = await import('../src/server/env');
  const { pool, closePool } = await import('../src/server/db/pool');
  const { campaignBySlug } = await import('../src/server/campaigns');
  const host = new URL(env.databaseUrl).hostname;
  if (env.appEnv === 'production' || env.appEnv === 'staging' || !['127.0.0.1', 'localhost', '::1'].includes(host)) throw new Error('Refusing: local database only.');
  const db = pool();
  const c = await campaignBySlug(db, SLUG);
  if (!c) throw new Error(`campaign ${SLUG} not found`);
  if ((c.config as { mock?: boolean }).mock !== true) throw new Error('Refusing: not a MOCK campaign.');

  const save = async () => {
    if (fs.existsSync(STATE)) return; // keep the first (true) snapshot
    const camp = await db.query(`SELECT start_at, end_at_exclusive, no_reward_weight FROM campaigns WHERE id = $1`, [c.id]);
    const rew = await db.query(`SELECT id, weight, active, available_from, daily_cap FROM rewards WHERE campaign_id = $1`, [c.id]);
    fs.mkdirSync(path.dirname(STATE), { recursive: true });
    fs.writeFileSync(STATE, JSON.stringify({ campaign: camp.rows[0], rewards: rew.rows }, null, 1));
  };
  const restore = async () => {
    if (!fs.existsSync(STATE)) { console.log('nothing to restore'); return; }
    const s = JSON.parse(fs.readFileSync(STATE, 'utf8'));
    await db.query(`UPDATE campaigns SET start_at = $2, end_at_exclusive = $3, no_reward_weight = $4 WHERE id = $1`, [c.id, s.campaign.start_at, s.campaign.end_at_exclusive, s.campaign.no_reward_weight]);
    for (const r of s.rewards) await db.query(`UPDATE rewards SET weight = $2, active = $3, available_from = $4, daily_cap = $5 WHERE id = $1`, [r.id, r.weight, r.active, r.available_from, r.daily_cap]);
  };

  if (cmd === 'members') {
    const { previewImport, commitImport } = await import('../src/server/imports/service');
    const o = await db.query<{ id: string }>(`SELECT id FROM admin_users WHERE auth_subject = 'owner@local.test'`);
    if (!o.rowCount) throw new Error('run the seed first');
    const ctx = { admin: { id: o.rows[0]!.id, subject: 'owner@local.test', displayName: 'Local Owner', platformAdmin: true }, campaignId: c.id, roles: ['OWNER', 'EXPORTER'] };
    // Fabricated members, phone only (as the campaign's real list will be): 0844xxxxxx numbers belong to nobody.
    const n = Number(arg ?? 20), from = Number(process.argv[4] ?? 1);
    const lines = ['phone'];
    for (let i = from; i < from + n; i++) lines.push(`08440${String(i).padStart(5, '0')}`);
    const p = await previewImport(ctx, [{ filename: `video-members-${from}.csv`, data: Buffer.from(lines.join('\n')) }], { brandId: null, mobile: 'phone' }, 'video-prep');
    if (p.needsMapping) throw new Error('import needs mapping');
    if (!p.alreadyImported) await commitImport(ctx, p.batchId, p.previewVersion, 'video-prep');
    console.log(`members ${from}..${from + n - 1} ready`);
  } else if (cmd === 'win') {
    await save(); await restore();
    const r = await db.query(`UPDATE rewards SET weight = 1000000, available_from = NULL, daily_cap = NULL WHERE campaign_id = $1 AND display_value = $2 AND stock_remaining > 0 RETURNING id`, [c.id, arg]);
    if (r.rowCount !== 1) throw new Error(`no prize "${arg}" with stock`);
    await db.query(`UPDATE rewards SET active = false WHERE campaign_id = $1 AND id <> $2`, [c.id, r.rows[0].id]);
    await db.query(`UPDATE campaigns SET no_reward_weight = 1 WHERE id = $1`, [c.id]);
    console.log(`next draws win ${arg}`);
  } else if (cmd === 'lose') {
    await save(); await restore();
    await db.query(`UPDATE rewards SET available_from = '2099-01-01' WHERE campaign_id = $1`, [c.id]);
    console.log('next draws are no-prize');
  } else if (cmd === 'notstarted') {
    await save(); await restore();
    await db.query(`UPDATE campaigns SET start_at = now() + interval '1 day' WHERE id = $1`, [c.id]);
  } else if (cmd === 'ended') {
    await save(); await restore();
    await db.query(`UPDATE campaigns SET end_at_exclusive = now() - interval '1 minute' WHERE id = $1`, [c.id]);
  } else if (cmd === 'restore') {
    await restore(); fs.rmSync(STATE, { force: true });
    console.log('settings restored');
  } else throw new Error('unknown command');
  await closePool();
}
main().catch((e) => { console.error(e); process.exit(1); });
