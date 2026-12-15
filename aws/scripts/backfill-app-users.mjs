/**
 * Backfill public.app_users from Supabase Auth (auth.users) via Admin API.
 * Leaves auth_sessions empty. MFA columns stay null.
 *
 * Usage (from repo root):
 *   node aws/scripts/backfill-app-users.mjs
 *
 * Reads backend/.env for SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY.
 * For password hashes (encrypted_password), also run in SQL Editor:
 *   aws/sql/002_backfill_app_users_from_auth.sql
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '../../backend/node_modules/@supabase/supabase-js/dist/module/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const envPath = path.join(root, 'backend', '.env');

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!m) continue;
    const key = m[1];
    let val = m[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnv(envPath);

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in backend/.env');
  process.exit(1);
}

const supabase = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function listAllUsers() {
  const users = [];
  const perPage = 200;
  for (let page = 1; ; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    const batch = data?.users || [];
    users.push(...batch);
    if (batch.length < perPage) break;
  }
  return users;
}

function rowFromAuthUser(u) {
  return {
    id: u.id,
    email: String(u.email || '').toLowerCase(),
    email_confirmed: Boolean(u.email_confirmed_at),
    // Admin API does not expose encrypted_password — SQL backfill fills that.
    password_hash: null,
    app_metadata: u.app_metadata || {},
    user_metadata: u.user_metadata || {},
    banned: Boolean(u.banned_until && new Date(u.banned_until) > new Date()),
    last_sign_in_at: u.last_sign_in_at || null,
    created_at: u.created_at || new Date().toISOString(),
    updated_at: u.updated_at || new Date().toISOString(),
    mfa_totp_secret: null,
    mfa_enrolled_at: null,
    mfa_last_used_step: null,
    session_version: 0,
  };
}

async function main() {
  console.log('[backfill] listing auth users…');
  const users = await listAllUsers();
  const withEmail = users.filter((u) => u.email);
  console.log(`[backfill] auth users=${users.length}, with email=${withEmail.length}`);

  let upserted = 0;
  const chunk = 50;
  for (let i = 0; i < withEmail.length; i += chunk) {
    const slice = withEmail.slice(i, i + chunk).map(rowFromAuthUser);
    const { error } = await supabase.from('app_users').upsert(slice, { onConflict: 'id' });
    if (error) {
      console.error('[backfill] upsert failed:', error.message);
      process.exit(1);
    }
    upserted += slice.length;
    console.log(`[backfill] upserted ${upserted}/${withEmail.length}`);
  }

  const { count, error: countErr } = await supabase
    .from('app_users')
    .select('*', { count: 'exact', head: true });
  if (countErr) throw countErr;

  console.log(`[backfill] DONE. app_users count=${count}`);
  console.log('[backfill] auth_sessions left empty (by design).');
  console.log(
    '[backfill] NOTE: password hashes were NOT copied via Admin API. Run aws/sql/002_backfill_app_users_from_auth.sql in Supabase SQL Editor to copy encrypted_password → password_hash.'
  );
}

main().catch((err) => {
  console.error('[backfill] failed:', err.message || err);
  process.exit(1);
});
