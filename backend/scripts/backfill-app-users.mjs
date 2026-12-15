/**
 * Backfill public.app_users from Supabase Auth via Admin API.
 * auth_sessions stays empty. MFA columns stay null.
 *
 *   cd backend && node scripts/backfill-app-users.mjs
 *
 * For password hashes, also run in Supabase SQL Editor:
 *   aws/sql/002_backfill_app_users_from_auth.sql
 */
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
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
  const chunkSize = 50;
  for (let i = 0; i < withEmail.length; i += chunkSize) {
    const slice = withEmail.slice(i, i + chunkSize).map(rowFromAuthUser);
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
    '[backfill] For password hashes run SQL: aws/sql/002_backfill_app_users_from_auth.sql'
  );
}

main().catch((err) => {
  console.error('[backfill] failed:', err.message || err);
  process.exit(1);
});
