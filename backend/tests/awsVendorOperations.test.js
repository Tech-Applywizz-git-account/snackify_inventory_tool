import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import express from 'express';
import { moveCompactTablesToPublic } from '../spikes/vendor-schema/previewFixtures.mjs';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-that-is-at-least-32-chars-long';
process.env.OTP_HASH_SECRET = process.env.OTP_HASH_SECRET || 'test-otp-hash-secret-32-chars-long';

const { createAwsVendorPlatform } = await import('../src/features/vendorPlatform/awsPlatform.js');
const { createCompactDatabase } = await import('../src/features/vendorPlatform/compactStagingDatabase.js');
const { verifyPassword, buildSession, issueRefreshToken } = await (async () => {
  const pw = await import('../src/lib/password.js');
  const jwt = await import('../src/lib/jwtSession.js');
  return { ...pw, ...jwt };
})();
const { clearLoginFailures } = await import('../src/lib/loginLockout.js');

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const EMP_ID = '22222222-2222-4222-8222-222222222222';
const QR_SECRET = 'test-meal-checkin-qr-secret-at-least-32-bytes';

async function setupAwsP4Db() {
  const pglite = new PGlite();
  await pglite.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE SCHEMA auth;
    CREATE TABLE public.app_users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      email text UNIQUE NOT NULL,
      password_hash text,
      email_confirmed boolean NOT NULL DEFAULT false,
      app_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
      user_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
      banned boolean NOT NULL DEFAULT false,
      session_version integer NOT NULL DEFAULT 0,
      mfa_enrolled_at timestamptz,
      last_sign_in_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE public.auth_sessions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
      token_hash text NOT NULL,
      expires_at timestamptz NOT NULL,
      revoked_at timestamptz,
      user_agent text,
      aal text NOT NULL DEFAULT 'aal1',
      scope text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE public.profiles (
      id uuid PRIMARY KEY,
      full_name text,
      email text,
      role text NOT NULL,
      active boolean NOT NULL DEFAULT true,
      meals_blocked boolean NOT NULL DEFAULT false
    );
    CREATE TABLE public.meal_bookings (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES public.profiles(id),
      meal_date date NOT NULL,
      choice text NOT NULL,
      UNIQUE(user_id, meal_date)
    );
    CREATE TABLE public.employee_cafeteria_preferences (
      user_id uuid PRIMARY KEY REFERENCES public.profiles(id),
      shift text
    );
    CREATE TABLE public.meal_checkins (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      meal_booking_id uuid NOT NULL REFERENCES public.meal_bookings(id),
      meal_date date NOT NULL,
      meal_choice text NOT NULL,
      checked_in_at timestamptz NOT NULL DEFAULT now(),
      checked_in_by uuid REFERENCES public.profiles(id),
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, phone text, raw_app_meta_data jsonb);
    CREATE TABLE auth.sessions (id uuid PRIMARY KEY, user_id uuid NOT NULL);
  `);

  for (const file of [
    'nine-table-proof.sql',
    'allocation-proof.sql',
    'access-proof.sql',
    'release-email-proof.sql',
    'staff-operations-proof.sql',
    'scan-cutover-proof.sql',
  ]) {
    await pglite.exec(
      await readFile(new URL(`../spikes/vendor-schema/${file}`, import.meta.url), 'utf8')
    );
  }
  await moveCompactTablesToPublic(pglite);
  await pglite.exec(`
    ALTER TABLE public.vendor_operations
    DROP CONSTRAINT IF EXISTS vendor_operations_native_session_id_fkey;
  `);
  await pglite.exec(
    await readFile(new URL('../../aws/sql/009_vendor_owner_aws.sql', import.meta.url), 'utf8')
  );
  await pglite.exec(
    await readFile(new URL('../../aws/sql/010_vendor_staff_phone_aws.sql', import.meta.url), 'utf8')
  );

  await pglite.query(
    `INSERT INTO public.app_users (id, email, email_confirmed, app_metadata)
     VALUES ($1, 'admin@applywizz.ai', true, '{"role":"leadership"}'::jsonb),
            ($2, 'emp@applywizz.ai', true, '{"role":"staff"}'::jsonb)`,
    [ADMIN_ID, EMP_ID]
  );
  await pglite.query(
    `INSERT INTO public.profiles (id, full_name, email, role, active)
     VALUES ($1, 'Lead Admin', 'admin@applywizz.ai', 'leadership', true),
            ($2, 'Emp One', 'emp@applywizz.ai', 'staff', true)`,
    [ADMIN_ID, EMP_ID]
  );
  await pglite.query(
    `INSERT INTO public.employee_cafeteria_preferences (user_id, shift) VALUES ($1, 'morning')`,
    [EMP_ID]
  );
  await pglite.query(
    `INSERT INTO public.meal_bookings (user_id, meal_date, choice) VALUES ($1, '2027-02-03', 'veg')`,
    [EMP_ID]
  );

  const queryFn = (sql, params = []) => pglite.query(sql, params);
  const pool = {
    query: queryFn,
    end: () => pglite.close(),
    connect: async () => ({ query: queryFn, release: () => {} }),
  };
  return { pglite, pool, queryFn };
}

function createTestAnonymousAuth(queryFn) {
  return {
    async signInWithPassword({ email, password, vendorSessionId }) {
      clearLoginFailures(email);
      const { rows } = await queryFn(
        'SELECT * FROM public.app_users WHERE lower(email)=lower($1) LIMIT 1',
        [email]
      );
      const row = rows[0];
      if (!row || row.banned || (row.app_metadata?.vendor_platform === true) !== Boolean(vendorSessionId) || (vendorSessionId && !row.email_confirmed)) {
        return { data: { session: null, user: null }, error: { message: 'Invalid login credentials' } };
      }
      if (!(await verifyPassword(password, row.password_hash))) {
        return { data: { session: null, user: null }, error: { message: 'Invalid login credentials' } };
      }
      const refresh = await issueRefreshToken(row.id, { aal: 'aal1', vendorSessionId, queryFn });
      const user = {
        id: row.id,
        email: row.email,
        email_confirmed_at: row.email_confirmed ? row.updated_at : null,
        app_metadata: row.app_metadata,
        user_metadata: row.user_metadata,
        session_version: row.session_version,
      };
      const session = buildSession(user, { aal: 'aal1', refreshToken: refresh });
      return { data: { session, user: session.user }, error: null };
    },
  };
}

function invokeRouter(router, { method = 'GET', url = '/', body, user, jwt, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      if (user) req.user = user;
      if (jwt) req.jwt = jwt;
      next();
    });
    app.use(router);
    const res = {
      statusCode: 200,
      headers: {},
      set(k, v) { this.headers[k.toLowerCase()] = v; return this; },
      setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
      getHeader(k) { return this.headers[k.toLowerCase()]; },
      status(code) { this.statusCode = code; return this; },
      json(payload) { resolve({ status: this.statusCode, headers: this.headers, body: payload }); return this; },
      send(payload) { resolve({ status: this.statusCode, headers: this.headers, body: payload }); return this; },
      end(payload) { resolve({ status: this.statusCode, headers: this.headers, body: payload || '' }); },
    };
    const fakeReq = {
      method,
      url,
      originalUrl: url,
      path: url.split('?')[0],
      query: Object.fromEntries(new URL(url, 'http://localhost').searchParams),
      headers: { 'content-type': 'application/json', ...headers },
      body,
      ip: '127.0.0.1',
      get(name) { return this.headers[name.toLowerCase()]; },
      header(name) { return this.headers[name.toLowerCase()]; },
    };
    app.handle(fakeReq, res, (err) => {
      if (err) reject(err);
      else resolve({ status: 404, headers: res.headers, body: null });
    });
  });
}

test('AWS P4: staff creation -> temp login -> mandatory password change -> assignment -> fulfilment -> delivery', async () => {
  const { pglite, pool, queryFn } = await setupAwsP4Db();
  let now = new Date('2027-02-02T20:35:00+05:30');
  const sentEmails = [];
  try {
    const db = createCompactDatabase(pool, { identityProvider: 'aws' });
    const platform = createAwsVendorPlatform({
      db,
      env: {
        NODE_ENV: 'development',
        APP_PUBLIC_URL: 'http://localhost:5173',
        MEAL_CHECKIN_QR_SECRET: QR_SECRET,
      },
      sendMail: async (to, subject, html) => sentEmails.push({ to, subject, html }),
      anonymousAuth: createTestAnonymousAuth(queryFn),
      clock: () => now,
    });

    const admin = { id: ADMIN_ID, role: 'leadership', aal: 'aal2' };

    // Onboard & log in owner
    await invokeRouter(platform.api, {
      method: 'POST',
      url: '/admin/vendors',
      user: admin,
      body: { name: 'Spice Route Kitchen', owner_name: 'Riya Patel', owner_email: 'riya@spiceroute.test' },
    });
    const proof = decodeURIComponent(sentEmails[0].html.match(/#token_hash=([^"&]+)/)[1]);
    await invokeRouter(platform.auth, {
      method: 'POST',
      url: '/accept',
      body: { token_hash: proof, password: 'VendorPassword123!' },
    });
    const ownerLogin = await invokeRouter(platform.auth, {
      method: 'POST',
      url: '/login',
      body: { identifier: 'riya@spiceroute.test', password: 'VendorPassword123!' },
    });
    const ownerUser = { id: ownerLogin.body.user.id, role: 'vendor', aal: 'aal1' };
    const ownerJwt = ownerLogin.body.access_token;
    const vendorId = ownerLogin.body.data.vendor.id;

    // 1. Owner creates a vendor staff member by phone
    const staffCreate = await invokeRouter(platform.api, {
      method: 'POST',
      url: '/staff',
      user: ownerUser,
      jwt: ownerJwt,
      headers: { 'idempotency-key': 'create-staff-key-123' },
      body: { name: 'Kiran Server', phone_e164: '+919876543210', reason: 'Lunch shift server' },
    });
    assert.equal(staffCreate.status, 200);
    const { staff_id: staffId, temporary_password: tempPassword } = staffCreate.body.data;
    assert.ok(tempPassword && tempPassword.length >= 12);

    // 2. Staff signs in with phone + temporary password (password_required=true)
    const staffLogin = await invokeRouter(platform.auth, {
      method: 'POST',
      url: '/staff/login',
      body: { phone: '+919876543210', password: tempPassword },
    });
    assert.equal(staffLogin.status, 200);
    assert.equal(staffLogin.body.data.access_scope, 'password_change');
    assert.equal(staffLogin.body.user.app_metadata.vendor_platform, true);
    assert.equal(staffLogin.body.user.app_metadata.role, 'vendor');
    const staffActor = { id: staffId, role: 'vendor', aal: 'aal1' };
    const staffJwt = staffLogin.body.access_token;

    // 3. Staff completes mandatory password change
    const changePw = await invokeRouter(platform.api, {
      method: 'POST',
      url: '/staff/change-password',
      user: staffActor,
      jwt: staffJwt,
      headers: { 'idempotency-key': 'staff-pw-change-123' },
      body: { current_password: tempPassword, new_password: 'StaffNewPassword123!' },
    });
    assert.equal(changePw.status, 200);

    // Staff logs in again with new password -> full access
    const staffLogin2 = await invokeRouter(platform.auth, {
      method: 'POST',
      url: '/staff/login',
      body: { phone: '+919876543210', password: 'StaffNewPassword123!' },
    });
    assert.equal(staffLogin2.status, 200);
    assert.equal(staffLogin2.body.data.access_scope, 'full');
    const staffJwt2 = staffLogin2.body.access_token;

    // 4. Configure weekly default, materialize, publish, owner accepts
    await invokeRouter(platform.api, {
      method: 'PUT',
      url: '/admin/weekly-schedule',
      user: admin,
      body: {
        weekday: 3,
        shift: 'day',
        vendor_id: vendorId,
        effective_from: '2027-02-01',
        effective_to: null,
        expected_version: 0,
        lines: [
          { choice: 'veg', rate_paise: 11000, extra_qty: 1 },
          { choice: 'non_veg', rate_paise: 13500, extra_qty: 0 },
        ],
        timing: {
          publish_time: '20:30',
          publish_day_offset: -1,
          response_time: '21:30',
          response_day_offset: -1,
          start_time: '13:00',
          end_time: '14:00',
          confirmed: true,
        },
      },
    });
    const mat = await invokeRouter(platform.api, {
      method: 'POST',
      url: '/admin/services/materialize',
      user: admin,
      body: { meal_date: '2027-02-03', shift: 'day' },
    });
    const serviceId = mat.body.data.id;
    const prev = await invokeRouter(platform.api, {
      method: 'GET',
      url: `/admin/services/${serviceId}/preview`,
      user: admin,
    });
    const pub = await invokeRouter(platform.api, {
      method: 'POST',
      url: `/admin/services/${serviceId}/send-count`,
      user: admin,
      headers: { 'idempotency-key': 'p4-pub-key-123456' },
      body: {
        expected_version: mat.body.data.version,
        expected_counts: prev.body.data.counts,
        reason: 'Published for P4 test',
      },
    });
    assert.equal(pub.status, 200);
    const revId = pub.body.data.current_revision.id;
    const acc = await invokeRouter(platform.api, {
      method: 'POST',
      url: `/services/${serviceId}/respond`,
      user: ownerUser,
      jwt: ownerJwt,
      headers: { 'idempotency-key': 'p4-acc-key-123456' },
      body: { revision_id: revId, expected_version: pub.body.data.version, decision: 'accept' },
    });
    assert.equal(acc.status, 200);

    // 5. Owner grants scan permission & assigns staff to service
    const permRes = await invokeRouter(platform.api, {
      method: 'PUT',
      url: `/staff/${staffId}/permissions`,
      user: ownerUser,
      jwt: ownerJwt,
      headers: { 'idempotency-key': 'p4-perm-key-12345' },
      body: { scan_meals: true, reverse_own_scans: false, expected_version: 0, reason: 'Enable meal scanning' },
    });
    assert.equal(permRes.status, 200);

    const assignRes = await invokeRouter(platform.api, {
      method: 'PUT',
      url: `/staff/${staffId}/services/${serviceId}`,
      user: ownerUser,
      jwt: ownerJwt,
      headers: { 'idempotency-key': 'p4-assign-key-1234' },
      body: { expected_version: 0, active: true, reason: 'Assign to Wednesday lunch' },
    });
    assert.equal(assignRes.status, 200);

    // Staff sees assigned service
    const assignedList = await invokeRouter(platform.api, {
      method: 'GET',
      url: '/assigned-services?from=2027-02-01&to=2027-02-07',
      user: staffActor,
      jwt: staffJwt2,
    });
    assert.equal(assignedList.status, 200);
    assert.equal(assignedList.body.data.services.length, 1);

    // 6. Owner records fulfilment (preparing -> dispatched)
    const prep = await invokeRouter(platform.api, {
      method: 'POST',
      url: `/services/${serviceId}/fulfilment`,
      user: ownerUser,
      jwt: ownerJwt,
      headers: { 'idempotency-key': 'p4-prep-key-12345' },
      body: { revision_id: revId, expected_version: acc.body.data.version, status: 'preparing' },
    });
    assert.equal(prep.status, 200);
    assert.equal(prep.body.data.current_revision.fulfilment.status, 'preparing');

    // 7. Operations confirms delivery
    const delivSession = '99999999-9999-4999-8999-999999999999';
    await pglite.query(
      `INSERT INTO public.auth_sessions (id, user_id, token_hash, expires_at)
       VALUES ($1, $2, 'admin-session-hash', now() + interval '1 day')`,
      [delivSession, ADMIN_ID]
    );
    const adminSessionJwt = buildSession(
      { id: ADMIN_ID, email: 'admin@applywizz.ai', email_confirmed: true },
      { aal: 'aal2', refreshToken: await issueRefreshToken(ADMIN_ID, { aal: 'aal2', queryFn }) }
    );
    const deliv = await invokeRouter(platform.api, {
      method: 'POST',
      url: `/operations/services/${serviceId}/delivery`,
      user: admin,
      jwt: adminSessionJwt.access_token,
      headers: { 'idempotency-key': 'p4-deliv-key-1234' },
      body: {
        revision_id: revId,
        expected_version: prep.body.data.version,
        result: 'delivered',
        reason: 'Arrived on time',
      },
    });
    assert.equal(deliv.status, 200);
    assert.equal(deliv.body.data.delivery.status, 'delivered');
  } finally {
    await pglite.close();
  }
});
