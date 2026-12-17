// Applies db/migrations in order. Refuses non-local databases unless explicitly allowed by a human operator.
import { migrate, isLocalUrl, loadEnvLocal } from './lib/pg-local.mjs';
loadEnvLocal();
const url = process.env.DATABASE_URL;
if (!url) { console.error('DATABASE_URL is not set'); process.exit(1); }
if (!isLocalUrl(url) && process.env.ALLOW_REMOTE_MIGRATE !== 'I_HAVE_APPROVAL') {
  console.error('Refusing to migrate a non-local database. Set ALLOW_REMOTE_MIGRATE=I_HAVE_APPROVAL after explicit approval.');
  process.exit(1);
}
await migrate(url, { log: (m) => console.log('[migrate]', m) });
console.log('[migrate] up to date');
