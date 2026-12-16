/**
 * Idempotently sync missing delta rows from Supabase → RDS (written between the
 * initial pg_dump and DNS cutover). Never overwrites existing RDS rows.
 *
 * Usage: node aws/scripts/sync-supabase-delta.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from '../../backend/node_modules/pg/lib/index.js';

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');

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

loadEnv(path.join(root, 'backend', '.env'));

function stripSslMode(url) {
  return url
    .replace(/[?&]sslmode=[^&]*/gi, '')
    .replace(/[?&]ssl=true\b/gi, '')
    .replace(/\?&+/g, '?')
    .replace(/[?&]$/g, '');
}

const supaUrl = process.env.SUPABASE_DB_URL || process.env.SUPABASE_DATABASE_URL;
const rdsUrl = process.env.DATABASE_URL;
if (!supaUrl || !rdsUrl) {
  console.error('Missing SUPABASE_DB_URL or DATABASE_URL in backend/.env');
  process.exit(1);
}

const supa = new Pool({ connectionString: stripSslMode(supaUrl), ssl: { rejectUnauthorized: false } });
const rds = new Pool({ connectionString: stripSslMode(rdsUrl), ssl: { rejectUnauthorized: false } });

async function getTableColumns(pool, table) {
  const { rows } = await pool.query(
    `SELECT column_name, data_type
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1
     ORDER BY ordinal_position`,
    [table]
  );
  return rows;
}

function serializeVal(val, dataType) {
  if (val === undefined || val === null) return null;
  if (dataType === 'json' || dataType === 'jsonb') {
    return typeof val === 'string' ? val : JSON.stringify(val);
  }
  return val;
}

async function syncMissingUsers() {
  const { rows: supaUsers } = await supa.query(`
    SELECT id, lower(email) AS email,
      (email_confirmed_at IS NOT NULL) AS email_confirmed,
      encrypted_password AS password_hash,
      COALESCE(raw_app_meta_data, '{}'::jsonb) AS app_metadata,
      COALESCE(raw_user_meta_data, '{}'::jsonb) AS user_metadata,
      (banned_until IS NOT NULL AND banned_until > now()) AS banned,
      last_sign_in_at,
      COALESCE(created_at, now()) AS created_at,
      COALESCE(updated_at, now()) AS updated_at
    FROM auth.users
    WHERE email IS NOT NULL AND length(trim(email)) > 0
  `);

  const { rows: existing } = await rds.query(`SELECT id::text, lower(email) AS email FROM public.app_users`);
  const haveIds = new Set(existing.map((r) => r.id));
  const haveEmails = new Set(existing.map((r) => r.email));

  let inserted = 0;
  for (const u of supaUsers) {
    if (haveIds.has(String(u.id)) || haveEmails.has(String(u.email))) continue;
    const res = await rds.query(
      `INSERT INTO public.app_users
         (id, email, email_confirmed, password_hash, app_metadata, user_metadata, banned, last_sign_in_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, $9, $10)
       ON CONFLICT DO NOTHING`,
      [
        u.id,
        u.email,
        u.email_confirmed,
        u.password_hash,
        JSON.stringify(u.app_metadata || {}),
        JSON.stringify(u.user_metadata || {}),
        u.banned,
        u.last_sign_in_at,
        u.created_at,
        u.updated_at,
      ]
    );
    inserted += res.rowCount;
  }
  console.log(`[sync] app_users missing inserted: ${inserted}`);
}

async function syncTableById(table, { returningCols = [], keyCol = 'id' } = {}) {
  const supaCols = await getTableColumns(supa, table);
  const rdsCols = await getTableColumns(rds, table);
  const rdsTypeByCol = new Map(rdsCols.map((c) => [c.column_name, c.data_type]));
  const common = supaCols.map((c) => c.column_name).filter((c) => rdsTypeByCol.has(c));

  const { rows: rdsKeys } = await rds.query(`SELECT ${keyCol}::text AS k FROM public."${table}"`);
  const have = new Set(rdsKeys.map((r) => r.k));

  const selectCols = common.map((c) => `"${c}"`).join(', ');
  const { rows: supaRows } = await supa.query(`SELECT ${selectCols} FROM public."${table}"`);
  const missing = supaRows.filter((r) => !have.has(String(r[keyCol])));

  const insertCols = common.map((c) => `"${c}"`).join(', ');
  const placeholders = common.map((_, i) => `$${i + 1}`).join(', ');
  const returning = returningCols.length ? ` RETURNING ${returningCols.map((c) => `"${c}"`).join(', ')}` : '';
  const sql = `INSERT INTO public."${table}" (${insertCols}) VALUES (${placeholders}) ON CONFLICT DO NOTHING${returning}`;

  let inserted = 0;
  const returnedRows = [];
  for (const row of missing) {
    const params = common.map((c) => serializeVal(row[c], rdsTypeByCol.get(c)));
    try {
      const res = await rds.query(sql, params);
      inserted += res.rowCount;
      if (res.rows?.length) returnedRows.push(...res.rows);
    } catch (err) {
      console.warn(`[sync] ${table} row ${row[keyCol]} skipped: ${err.message}`);
    }
  }
  console.log(`[sync] ${table}: missing=${missing.length}, inserted=${inserted}`);
  return returnedRows;
}

async function main() {
  await syncMissingUsers();

  // Track existing RDS profile IDs before syncing missing profiles
  const { rows: preProfiles } = await rds.query(`SELECT id::text FROM public.profiles`);
  const preProfileIds = new Set(preProfiles.map((r) => r.id));

  await syncTableById('profiles');

  const insertedTokenRows = await syncTableById('token_usage', {
    returningCols: ['user_id', 'tokens_delta'],
  });

  await syncTableById('requests');
  await syncTableById('meal_bookings');

  // Adjust token_balance only for profiles that already existed on RDS before this delta sync
  const deltaByUser = new Map();
  for (const r of insertedTokenRows) {
    const uid = String(r.user_id);
    if (!preProfileIds.has(uid)) continue;
    deltaByUser.set(uid, (deltaByUser.get(uid) || 0) + Number(r.tokens_delta || 0));
  }
  for (const [uid, delta] of deltaByUser.entries()) {
    if (!delta) continue;
    await rds.query(
      `UPDATE public.profiles SET token_balance = GREATEST(0, COALESCE(token_balance, 0) + $2) WHERE id = $1`,
      [uid, delta]
    );
  }
  if (deltaByUser.size) {
    console.log(`[sync] adjusted token_balance for ${deltaByUser.size} existing user(s)`);
  }

  await syncTableById('meal_print_jobs');
  await syncTableById('service_ratings');
  await syncTableById('employee_preference_scores');
  await syncTableById('notification_logs');
  await syncTableById('audit_logs');

  console.log('[sync] Delta sync complete.');
}

main()
  .catch((err) => {
    console.error('[sync] fatal:', err);
    process.exit(1);
  })
  .finally(async () => {
    await supa.end();
    await rds.end();
  });
