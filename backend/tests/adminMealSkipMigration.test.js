import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const migrationPath = new URL('../../supabase/migrations/0060_admin_meal_skip.sql', import.meta.url);
const holidayMigrationPath = new URL('../../supabase/migrations/0061_block_year_end_meal_dates.sql', import.meta.url);
const migration = await readFile(migrationPath, 'utf8').catch(() => '');
const holidayMigration = await readFile(holidayMigrationPath, 'utf8').catch(() => '');
const actor = '10000000-0000-4000-8000-000000000001';
const user = '10000000-0000-4000-8000-000000000002';
const booking = '20000000-0000-4000-8000-000000000001';
const usage = '30000000-0000-4000-8000-000000000001';
const requestId = '40000000-0000-4000-8000-000000000001';
let db;

before(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, active boolean DEFAULT true, role text, token_balance integer DEFAULT 100, token_month text);
    CREATE TABLE public.employee_cafeteria_preferences (user_id uuid PRIMARY KEY, shift text);
    CREATE TABLE public.meal_bookings (id uuid PRIMARY KEY, user_id uuid, meal_date date, choice text, booked_at timestamptz, token_usage_id uuid, tokens_charged integer DEFAULT 0, onion_slices text, is_guest boolean DEFAULT false);
    CREATE TABLE public.meal_checkins (meal_booking_id uuid PRIMARY KEY, checked_in_at timestamptz DEFAULT now());
    CREATE TABLE public.audit_logs (id uuid DEFAULT gen_random_uuid(), user_id uuid, action text, entity_type text, entity_id uuid, old_value jsonb, new_value jsonb, created_at timestamptz DEFAULT now());
    CREATE TABLE public.token_usage (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, token_item_id uuid, qty integer, tokens_delta integer, balance_after integer, reason text, ref_type text, ref_id uuid, idempotency_key text UNIQUE, lines jsonb DEFAULT '[]', print_status text DEFAULT 'none', print_retryable boolean DEFAULT false, created_at timestamptz DEFAULT now());
    CREATE TABLE public.token_items (kind text,weekday integer,active boolean,tokens integer);
    INSERT INTO public.token_items VALUES ('meal',5,true,20);
    CREATE FUNCTION public.snackify_ensure_month_grant(uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
    CREATE FUNCTION public.test_clock() RETURNS timestamptz LANGUAGE sql AS $$ SELECT current_setting('test.clock')::timestamptz $$;
  `);
  const refundSql = await readFile(new URL('../../supabase/migrations/0042_token_items_and_usage.sql', import.meta.url), 'utf8');
  const start = refundSql.indexOf('CREATE OR REPLACE FUNCTION public.snackify_refund(');
  const end = refundSql.indexOf('$$;', start) + 3;
  await db.exec(refundSql.slice(start, end));
  if (migration) {
    // First compile the exact production migration. Then replace only its clock
    // calls in the isolated database so boundary tests don't depend on wall time.
    await db.exec(migration);
    if (holidayMigration) await db.exec(holidayMigration);
    await db.exec(migration.replaceAll('clock_timestamp()', 'public.test_clock()'));
    if (holidayMigration) await db.exec(holidayMigration.replaceAll('clock_timestamp()', 'public.test_clock()'));
    await db.exec(`ALTER TABLE meal_bookings ADD COLUMN token_number text, ALTER COLUMN id SET DEFAULT gen_random_uuid();
      CREATE UNIQUE INDEX ON meal_bookings (user_id, meal_date);
      CREATE TABLE public.meal_print_jobs (id uuid DEFAULT gen_random_uuid(), meal_date date);`);
    const restriction = await readFile(new URL('../../supabase/migrations/0084_missed_meal_restriction.sql', import.meta.url), 'utf8');
    await db.exec(restriction.replaceAll('clock_timestamp()', 'public.test_clock()'));
  }
});
after(async () => { await db?.close(); });

async function seed({ clock = '2026-11-19T12:00:00+05:30', shift = 'morning', date = '2026-11-20', charged = 20 } = {}) {
  await db.query("SELECT set_config('test.clock', $1, false)", [clock]);
  await db.exec(`TRUNCATE profiles, employee_cafeteria_preferences, meal_bookings, meal_checkins, audit_logs, token_usage;
    INSERT INTO profiles (id,role) VALUES ('${actor}','leadership'),('${user}','staff');
    INSERT INTO employee_cafeteria_preferences VALUES ('${user}','${shift}');
    INSERT INTO meal_bookings (id,user_id,meal_date,choice,booked_at,token_usage_id,tokens_charged,onion_slices,is_guest) VALUES ('${booking}','${user}','${date}','veg','2026-11-19T10:00:00+05:30','${usage}',${charged},'2 slices',false);
    INSERT INTO token_usage (id,user_id,tokens_delta,balance_after,reason,ref_type,ref_id,idempotency_key) VALUES ('${usage}','${user}',-${charged},100,'spend','meal_booking','${booking}','spend-fixture');`);
}
const expected = { choice: 'veg', booked_at: '2026-11-19T10:00:00+05:30', token_usage_id: usage };
async function skip({ key = requestId, admin = actor, snapshot = expected } = {}) {
  const result = await db.query('SELECT public.snackify_admin_skip_meal($1,$2,$3,$4::jsonb,$5) AS result', [booking, admin, 'Employee requested cancellation', JSON.stringify(snapshot), key]);
  return result.rows[0].result;
}

test('migration exists and restricts RPC execution to the backend role', async () => {
  assert.ok(migration, '0060 admin Skip migration is present');
  const result = await db.query("SELECT has_function_privilege('authenticated','public.snackify_admin_skip_meal(uuid,uuid,text,jsonb,uuid)','EXECUTE') AS normal, has_function_privilege('service_role','public.snackify_admin_skip_meal(uuid,uuid,text,jsonb,uuid)','EXECUTE') AS backend");
  assert.deepEqual(result.rows[0], { normal: false, backend: true });
});

test('policy handles shift cutoffs, exact boundaries, weekends and blocked dates', async () => {
  assert.ok(migration, 'policy migration is present');
  const policy = async (date, clock) => (await db.query('SELECT public.snackify_admin_meal_policy($1,$2) AS p', [date, clock])).rows[0].p;
  assert.equal((await policy('2026-11-20', '2026-11-19T19:59:59+05:30')).shifts.day.can_manage, true);
  assert.equal((await policy('2026-11-20', '2026-11-19T20:00:00+05:30')).shifts.day.can_manage, false);
  assert.equal((await policy('2026-11-20', '2026-11-19T23:44:59+05:30')).shifts.night.can_manage, true);
  assert.equal((await policy('2026-11-20', '2026-11-19T23:45:00+05:30')).shifts.night.can_manage, false);
  assert.equal((await policy('2026-11-23', '2026-11-20T21:00:00+05:30')).shifts.day.can_manage, true);
  assert.equal((await policy('2026-11-23', '2026-11-22T20:00:00+05:30')).shifts.day.can_manage, false);
  assert.equal((await policy('2026-09-08', '2026-09-04T12:00:00+05:30')).next_working_date, '2026-09-08');
  assert.equal((await policy('2027-01-04', '2026-12-23T12:00:00+05:30')).next_working_date, '2027-01-04');
  assert.equal((await policy('2026-12-24', '2026-12-23T12:00:00+05:30')).can_manage, false);
  assert.equal((await policy('2026-11-19', '2026-11-19T12:00:00+05:30')).can_manage, false);
});

test('Skip changes booking, refunds original charge, clears meal detail and audits exactly once', async () => {
  assert.ok(migration);
  await seed();
  const result = await skip();
  assert.equal(result.tokens_refunded, 20);
  assert.equal(result.booking.choice, 'skip');
  const replay = await skip();
  assert.equal(replay.idempotent, true);
  const { rows } = await db.query(`SELECT (SELECT token_balance FROM profiles WHERE id='${user}') AS balance,(SELECT count(*)::int FROM audit_logs) AS audits,(SELECT count(*)::int FROM token_usage WHERE reason='refund') AS refunds,(SELECT onion_slices FROM meal_bookings) AS onions`);
  assert.deepEqual(rows[0], { balance: 120, audits: 1, refunds: 1, onions: null });
});

test('rejects wrong dates, cutoff, unauthorized actors, served and stale records without changing data', async () => {
  assert.ok(migration);
  await seed({ clock: '2026-11-19T20:00:00+05:30' });
  await assert.rejects(skip(), /CUTOFF_PASSED/);
  await seed({ date: '2026-11-19' });
  await assert.rejects(skip(), /DATE_NOT_ELIGIBLE/);
  await seed();
  await assert.rejects(skip({ admin: user }), /ADMIN_REQUIRED/);
  await assert.rejects(skip({ snapshot: { ...expected, choice: 'egg' } }), /BOOKING_CHANGED/);
  await db.exec(`INSERT INTO meal_checkins(meal_booking_id) VALUES ('${booking}')`);
  await assert.rejects(skip(), /ALREADY_SERVED/);
  assert.equal((await db.query('SELECT choice FROM meal_bookings')).rows[0].choice, 'veg');
});

test('audit failure rolls back booking and wallet changes', async () => {
  assert.ok(migration);
  await seed();
  await db.exec(`CREATE FUNCTION reject_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'audit unavailable'; END $$; CREATE TRIGGER reject_audit BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION reject_audit();`);
  try { await assert.rejects(skip(), /audit unavailable/); }
  finally { await db.exec('DROP TRIGGER reject_audit ON audit_logs'); }
  assert.equal((await db.query('SELECT choice FROM meal_bookings')).rows[0].choice, 'veg');
  assert.equal((await db.query(`SELECT token_balance FROM profiles WHERE id='${user}'`)).rows[0].token_balance, 100);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM token_usage WHERE reason='refund'")).rows[0].n, 0);
});

test('pending normal-user token charge cannot race an admin Skip', async () => {
  await seed();
  // Normal /book has written its row but has not run the token RPC yet.
  await db.exec(`UPDATE meal_bookings SET tokens_charged=0,token_usage_id=NULL; DELETE FROM token_usage;`);
  await assert.rejects(skip({ snapshot: { ...expected, token_usage_id: null } }), /TOKEN_CHARGE_PENDING/);
  assert.equal((await db.query('SELECT choice FROM meal_bookings')).rows[0].choice, 'veg');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM audit_logs')).rows[0].n, 0);
  // Charging can now finish normally; the freshly loaded booking can be skipped.
  await db.exec(`INSERT INTO token_usage(id,user_id,tokens_delta,balance_after,reason,ref_type,ref_id,idempotency_key) VALUES('${usage}','${user}',-20,100,'spend','meal_booking','${booking}','settled-spend'); UPDATE meal_bookings SET tokens_charged=20,token_usage_id='${usage}';`);
  assert.equal((await skip()).tokens_refunded, 20);
});

test('crossing the cutoff during audit rolls back all changes', async () => {
  await seed({ clock: '2026-11-19T19:59:59+05:30' });
  await db.exec(`CREATE FUNCTION advance_clock() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM set_config('test.clock','2026-11-19T20:00:00+05:30',true); RETURN NEW; END $$; CREATE TRIGGER advance_clock BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION advance_clock();`);
  try { await assert.rejects(skip(), /CUTOFF_PASSED/); }
  finally { await db.exec('DROP TRIGGER advance_clock ON audit_logs'); }
  assert.equal((await db.query('SELECT choice FROM meal_bookings')).rows[0].choice, 'veg');
  assert.equal((await db.query(`SELECT token_balance FROM profiles WHERE id='${user}'`)).rows[0].token_balance, 100);
});

test('a newly charged rebooking refunds once even when an earlier booking cycle was refunded', async () => {
  await seed();
  await db.exec(`UPDATE token_usage SET created_at='2026-11-19T10:00:00+05:30'; INSERT INTO token_usage(user_id,tokens_delta,reason,ref_type,ref_id,idempotency_key,created_at) VALUES('${user}',20,'refund','meal_booking','${booking}','refund:meal_booking:${booking}','2026-11-19T09:00:00+05:30');`);
  assert.equal((await skip()).tokens_refunded, 20);
  assert.equal((await skip()).idempotent, true);
  assert.equal((await db.query(`SELECT token_balance FROM profiles WHERE id='${user}'`)).rows[0].token_balance, 120);
});

test('conflicting legacy night schedule disables night changes without altering cron jobs', async () => {
  assert.ok(migration);
  await seed();
  await db.exec("CREATE SCHEMA cron; CREATE TABLE cron.job(jobname text,schedule text,active boolean); INSERT INTO cron.job VALUES('meal-booking-night-report-daily','0 15 * * *',true)");
  try {
    const fallback = (await db.query("SELECT public.snackify_admin_meal_policy('2026-11-20','2026-11-19T23:44:59+05:30') AS p")).rows[0].p;
    assert.equal(fallback.shifts.night.can_manage, true, 'Night does not require a database scheduler entry');
    assert.equal(new Date(fallback.shifts.night.skip_cutoff_at).toISOString(), '2026-11-19T18:15:00.000Z');
    const closed = (await db.query("SELECT public.snackify_admin_meal_policy('2026-11-20','2026-11-19T23:45:00+05:30') AS p")).rows[0].p;
    assert.equal(closed.shifts.night.reason, 'CUTOFF_PASSED');
    await db.exec("INSERT INTO cron.job VALUES('meal-booking-night-shift-report-daily','45 16 * * *',true)");
    const p = (await db.query("SELECT public.snackify_admin_meal_policy('2026-11-20','2026-11-19T12:00:00+05:30') AS p")).rows[0].p;
    assert.equal(p.shifts.night.reason, 'REPORT_SCHEDULE_CONFLICT');
    assert.equal(p.shifts.day.can_manage, true);
  } finally { await db.exec('DROP SCHEMA cron CASCADE'); }
});

async function reconcileTarget({ sourceDate = '2026-11-19', targetDate = '2026-11-20', token = '19NOV-RK-012' } = {}) {
  const source = '20000000-0000-4000-8000-000000000002';
  await db.query("INSERT INTO meal_bookings (id,user_id,meal_date,choice,token_number) VALUES ($1,$2,$3,'veg',$4)", [source, user, sourceDate, token]);
  return async (printedToken = token) => {
    const { rows } = await db.query('SELECT public.snackify_apply_missed_meal_skip($1,$2,$3,$4,$5) AS result',
      [source, printedToken, sourceDate, targetDate, actor]);
    return rows[0].result;
  };
}

test('reconciliation verifies the token, refunds once and locks only the selected booking date', async () => {
  await seed();
  const apply = await reconcileTarget();
  await assert.rejects(apply('wrong-token'), /MISSED_MEAL_NOT_ELIGIBLE/);
  assert.deepEqual(await apply(), { status: 'applied', tokens_refunded: 20 });
  assert.deepEqual(await apply(), { status: 'already_applied', tokens_refunded: 0 });
  await assert.rejects(db.query("UPDATE meal_bookings SET choice='veg' WHERE id=$1", [booking]), /MEAL_DATE_RESTRICTED/);
  const { rows } = await db.query("SELECT choice, restriction_source_date::text FROM meal_bookings WHERE id=$1", [booking]);
  assert.deepEqual(rows[0], { choice: 'skip', restriction_source_date: '2026-11-19' });
  await db.query("INSERT INTO meal_bookings (user_id,meal_date,choice) VALUES ($1,'2026-11-23','skip'),($2,'2026-11-20','skip')", [user, actor]);
  await db.query("UPDATE meal_bookings SET choice='veg' WHERE restriction_source_date IS NULL");
});

test('Friday reconciliation creates a Monday Skip, respecting print jobs and cutoff', async () => {
  await seed({ date: '2026-11-19', clock: '2026-11-20T14:00:00+05:30' });
  const apply = await reconcileTarget({ sourceDate: '2026-11-20', targetDate: '2026-11-23', token: '20NOV-RK-012' });
  await db.exec("INSERT INTO meal_print_jobs (meal_date) VALUES ('2026-11-23')");
  await assert.rejects(apply(), /MEAL_PRINT_CUTOFF_PASSED/);
  await db.exec('TRUNCATE meal_print_jobs');
  await db.query("SELECT set_config('test.clock','2026-11-23T10:59:00+05:30',false)");
  await assert.rejects(apply(), /MEAL_PRINT_CUTOFF_PASSED/);
  await db.query("SELECT set_config('test.clock','2026-11-23T10:58:59+05:30',false)");
  assert.deepEqual(await apply(), { status: 'applied', tokens_refunded: 0 });
  assert.equal((await db.query("SELECT choice FROM meal_bookings WHERE meal_date='2026-11-23'")).rows[0].choice, 'skip');
});

test('AWS restriction permission setup grants the application role without Supabase roles', async () => {
  const aws = new PGlite();
  try {
    const sql = await readFile(new URL('../../supabase/migrations/0084_missed_meal_restriction.sql', import.meta.url), 'utf8');
    const permissions = sql.slice(sql.indexOf('-- Supabase authorizes'), sql.lastIndexOf('COMMIT;'));
    await aws.exec(`CREATE ROLE snackify; CREATE ROLE unrelated_user;
      CREATE FUNCTION public.snackify_apply_missed_meal_skip(uuid,text,date,date,uuid)
        RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;`);
    await aws.exec(permissions);
    const { rows } = await aws.query(`SELECT
      has_function_privilege('snackify','public.snackify_apply_missed_meal_skip(uuid,text,date,date,uuid)','EXECUTE') AS app,
      has_function_privilege('unrelated_user','public.snackify_apply_missed_meal_skip(uuid,text,date,date,uuid)','EXECUTE') AS unrelated`);
    assert.deepEqual(rows[0], { app: true, unrelated: false });
  } finally {
    await aws.close();
  }
});
