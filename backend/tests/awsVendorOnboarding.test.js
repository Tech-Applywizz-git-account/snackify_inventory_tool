import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import express from 'express';
import { moveCompactTablesToPublic } from '../spikes/vendor-schema/previewFixtures.mjs';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-that-is-at-least-32-chars-long';
process.env.OTP_HASH_SECRET = process.env.OTP_HASH_SECRET || 'test-otp-hash-secret-32-chars-long';
process.env.CRON_SECRET = process.env.CRON_SECRET || 'test-cron-secret-that-is-long-enough';

const { createAwsVendorPlatform } = await import('../src/features/vendorPlatform/awsPlatform.js');
const { createCompactDatabase } = await import('../src/features/vendorPlatform/compactStagingDatabase.js');
const { hashPassword, verifyPassword } = await import('../src/lib/password.js');
const { buildSession, issueRefreshToken, rotateRefreshToken, verifyAccessToken } = await import('../src/lib/jwtSession.js');
const { clearLoginFailures } = await import('../src/lib/loginLockout.js');

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const EMP_ID = '22222222-2222-4222-8222-222222222222';
const EMP2_ID = '33333333-3333-4333-8333-333333333333';

async function setupAwsDb({ apply009 = true } = {}) {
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
    CREATE TABLE auth.users (
      id uuid PRIMARY KEY,
      email text,
      phone text,
      raw_app_meta_data jsonb
    );
    CREATE TABLE auth.sessions (
      id uuid PRIMARY KEY,
      user_id uuid NOT NULL
    );
  `);

  for (const file of ['nine-table-proof.sql', 'allocation-proof.sql', 'access-proof.sql', 'release-email-proof.sql']) {
    await pglite.exec(
      await readFile(new URL(`../spikes/vendor-schema/${file}`, import.meta.url), 'utf8')
    );
  }
  await moveCompactTablesToPublic(pglite);
  // Drop FK on native_session_id -> auth.sessions if present from access-proof.sql (RDS has no auth.sessions FK)
  await pglite.exec(`
    ALTER TABLE public.vendor_operations
    DROP CONSTRAINT IF EXISTS vendor_operations_native_session_id_fkey;
  `);

  if (apply009) {
    await pglite.exec(
      await readFile(new URL('../../aws/sql/009_vendor_owner_aws.sql', import.meta.url), 'utf8')
    );
  }

  await pglite.query(
    `INSERT INTO public.app_users (id, email, email_confirmed, app_metadata)
     VALUES ($1, 'admin@applywizz.ai', true, '{"role":"leadership"}'::jsonb),
            ($2, 'emp1@applywizz.ai', true, '{"role":"staff"}'::jsonb),
            ($3, 'emp2@applywizz.ai', true, '{"role":"staff"}'::jsonb)`,
    [ADMIN_ID, EMP_ID, EMP2_ID]
  );
  await pglite.query(
    `INSERT INTO public.profiles (id, full_name, email, role, active)
     VALUES ($1, 'Lead Admin', 'admin@applywizz.ai', 'leadership', true),
            ($2, 'Emp One', 'emp1@applywizz.ai', 'staff', true),
            ($3, 'Emp Two', 'emp2@applywizz.ai', 'staff', true)`,
    [ADMIN_ID, EMP_ID, EMP2_ID]
  );
  await pglite.query(
    `INSERT INTO public.employee_cafeteria_preferences (user_id, shift)
     VALUES ($1, 'morning'), ($2, 'night')`,
    [EMP_ID, EMP2_ID]
  );
  await pglite.query(
    `INSERT INTO public.meal_bookings (user_id, meal_date, choice)
     VALUES ($1, '2027-02-03', 'veg'), ($2, '2027-02-03', 'non_veg')`,
    [EMP_ID, EMP2_ID]
  );

  // Pool-compatible adapter for createCompactDatabase(pool)
  const queryFn = (sql, params = []) => pglite.query(sql, params);
  const pool = {
    query: queryFn,
    end: () => pglite.close(),
    connect: async () => ({
      query: queryFn,
      release: () => {},
    }),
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
      const ok = await verifyPassword(password, row.password_hash);
      if (!ok) {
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
    const req = new (class extends Object {})();
    // Use Node's mock req/res via app.handle
    const chunks = [];
    const res = {
      statusCode: 200,
      headers: {},
      set(k, v) { this.headers[k.toLowerCase()] = v; return this; },
      setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
      getHeader(k) { return this.headers[k.toLowerCase()]; },
      status(code) { this.statusCode = code; return this; },
      json(payload) { resolve({ status: this.statusCode, headers: this.headers, body: payload }); return this; },
      send(payload) { resolve({ status: this.statusCode, headers: this.headers, body: payload }); return this; },
      end(payload) { if (payload) chunks.push(payload); resolve({ status: this.statusCode, headers: this.headers, body: chunks.join('') }); },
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

test('unapplied 009_vendor_owner_aws.sql returns 503 VENDOR_SCHEMA_NOT_READY without crashing startup', async () => {
  const { pglite, pool } = await setupAwsDb({ apply009: false });
  try {
    const db = createCompactDatabase(pool, { identityProvider: 'aws' });
    const platform = createAwsVendorPlatform({ db, sendMail: async () => {} });
    const res = await invokeRouter(platform.api, {
      method: 'GET',
      url: '/admin/vendors',
      user: { id: ADMIN_ID, role: 'leadership', aal: 'aal2' },
    });
    assert.equal(res.status, 503);
    assert.equal(res.body.code, 'VENDOR_SCHEMA_NOT_READY');
  } finally {
    await pglite.close();
  }
});

test('AWS P1 end-to-end: invite -> email -> accept -> login -> refresh -> weekly defaults -> publish after cutoff -> vendor view -> logout', async () => {
  const { pglite, pool, queryFn } = await setupAwsDb({ apply009: true });
  let now = new Date('2027-02-02T19:00:00+05:30'); // Before 20:00 lunch booking cutoff!
  const sentEmails = [];
  const countEmails = [];
  try {
    const db = createCompactDatabase(pool, { identityProvider: 'aws' });
    const platform = createAwsVendorPlatform({
      db,
      env: { NODE_ENV: 'development', APP_PUBLIC_URL: 'http://localhost:5173' },
      sendMail: async (to, subject, html) => {
        sentEmails.push({ to, subject, html });
      },
      prepareCountSend: async () => async (msg) => {
        countEmails.push(msg);
      },
      anonymousAuth: createTestAnonymousAuth(queryFn),
      clock: () => now,
    });

    const adminUser = { id: ADMIN_ID, role: 'leadership', aal: 'aal2' };

    // 1. Admin creates vendor business & invites owner
    const inviteRes = await invokeRouter(platform.api, {
      method: 'POST',
      url: '/admin/vendors',
      user: adminUser,
      body: { name: 'Spice Route Kitchen', owner_name: 'Riya Patel', owner_email: 'riya@spiceroute.test' },
    });
    assert.equal(inviteRes.status, 201);
    assert.equal(inviteRes.body.data.vendor.name, 'Spice Route Kitchen');
    assert.equal(inviteRes.body.data.membership.invitation_status, 'sent');
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].to, 'riya@spiceroute.test');
    const match = sentEmails[0].html.match(/#token_hash=([^"&]+)/);
    assert.ok(match, 'Invitation email must contain #token_hash=...');
    const proof = decodeURIComponent(match[1]);

    // 2. Owner cannot log in before accepting invitation
    const preAcceptLogin = await invokeRouter(platform.auth, {
      method: 'POST',
      url: '/login',
      body: { identifier: 'riya@spiceroute.test', password: 'VendorPassword123!' },
    });
    assert.equal(preAcceptLogin.status, 401);

    // 3. Owner accepts invitation and creates password (single-use)
    const acceptRes = await invokeRouter(platform.auth, {
      method: 'POST',
      url: '/accept',
      body: { token_hash: proof, password: 'VendorPassword123!' },
    });
    assert.equal(acceptRes.status, 200);
    assert.equal(acceptRes.body.data.accepted, true);

    const replayAccept = await invokeRouter(platform.auth, {
      method: 'POST',
      url: '/accept',
      body: { token_hash: proof, password: 'AnotherPassword123!' },
    });
    assert.equal(replayAccept.status, 400);
    assert.equal(replayAccept.body.code, 'INVALID_INVITATION');

    // 4. Owner signs in
    const loginRes = await invokeRouter(platform.auth, {
      method: 'POST',
      url: '/login',
      body: { identifier: 'riya@spiceroute.test', password: 'VendorPassword123!' },
    });
    assert.equal(loginRes.status, 200);
    const { access_token, refresh_token, user: vendorUser, data: loginCtx } = loginRes.body;
    assert.equal(loginCtx.vendor.name, 'Spice Route Kitchen');
    const claims = verifyAccessToken(access_token);
    assert.ok(claims.session_id, 'Access token must carry session_id');

    const vendorActor = { id: vendorUser.id, role: 'vendor', aal: 'aal1' };

    // 5. Session validation (/me and /workspace)
    const meRes = await invokeRouter(platform.api, {
      method: 'GET',
      url: '/me',
      user: vendorActor,
      jwt: access_token,
    });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.vendor.id, loginCtx.vendor.id);

    const wsRes = await invokeRouter(platform.api, {
      method: 'GET',
      url: '/workspace',
      user: vendorActor,
      jwt: access_token,
    });
    assert.equal(wsRes.status, 200);
    assert.equal(wsRes.body.data.role, 'owner');

    // 6. Session refresh preserves vendor_session_id and keeps /me working
    const rotated = await rotateRefreshToken(refresh_token, { queryFn });
    assert.ok(rotated, 'Refresh token must rotate cleanly');
    const refreshedSession = buildSession(
      { ...vendorUser, session_version: 1 },
      { aal: rotated.aal, refreshToken: rotated.refreshToken, scope: rotated.scope }
    );
    const meAfterRefresh = await invokeRouter(platform.api, {
      method: 'GET',
      url: '/me',
      user: vendorActor,
      jwt: refreshedSession.access_token,
    });
    assert.equal(meAfterRefresh.status, 200);

    // 7. Admin configures weekly defaults (Wednesday 2027-02-03, weekday=3)
    const schedRes = await invokeRouter(platform.api, {
      method: 'PUT',
      url: '/admin/weekly-schedule',
      user: adminUser,
      body: {
        weekday: 3,
        shift: 'day',
        vendor_id: loginCtx.vendor.id,
        effective_from: '2027-02-01',
        effective_to: null,
        expected_version: 0,
        lines: [
          { choice: 'veg', rate_paise: 11000, extra_qty: 2 },
          { choice: 'non_veg', rate_paise: 13500, extra_qty: 1 },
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
    assert.equal(schedRes.status, 200);

    // Materialize 2027-02-03 day service
    const matRes = await invokeRouter(platform.api, {
      method: 'POST',
      url: '/admin/services/materialize',
      user: adminUser,
      body: { meal_date: '2027-02-03', shift: 'day' },
    });
    assert.equal(matRes.status, 200);
    const service = matRes.body.data;

    // Preview counts (EMP_ID booked veg on day shift = 1 veg, 0 non_veg)
    const prevRes = await invokeRouter(platform.api, {
      method: 'GET',
      url: `/admin/services/${service.id}/preview`,
      user: adminUser,
    });
    assert.equal(prevRes.status, 200);
    assert.deepEqual(prevRes.body.data.counts, { veg: 1, non_veg: 0 });
    assert.equal(prevRes.body.data.service.publication_window.open, false);

    // Enforces cutoff: cannot publish at 19:00 IST (before 20:00 booking cutoff & 20:30 publish_at)
    const earlyPub = await invokeRouter(platform.api, {
      method: 'POST',
      url: `/admin/services/${service.id}/send-count`,
      user: adminUser,
      headers: { 'idempotency-key': 'early-pub-key-1234' },
      body: {
        expected_version: service.version,
        expected_counts: prevRes.body.data.counts,
        reason: 'Too early',
      },
    });
    assert.equal(earlyPub.status, 409);
    assert.equal(earlyPub.body.code, 'DEADLINE_PASSED');

    // Advance clock past cutoff (20:35 IST) and publish
    now = new Date('2027-02-02T20:35:00+05:30');
    const pubRes = await invokeRouter(platform.api, {
      method: 'POST',
      url: `/admin/services/${service.id}/send-count`,
      user: adminUser,
      headers: { 'idempotency-key': 'pub-key-12345678' },
      body: {
        expected_version: service.version,
        expected_counts: prevRes.body.data.counts,
        reason: 'Verified next-day lunch count',
      },
    });
    assert.equal(pubRes.status, 200);
    assert.equal(pubRes.body.data.current_revision.lines[0].final_qty, 3); // 1 booked + 2 extra

    // 7b. Cron sends vendor-only meal count email (skips internal)
    const unauthCron = await invokeRouter(platform.cron, {
      method: 'POST',
      url: '/vendor-meal-count',
      body: { meal_date: '2027-02-03', shift: 'day' },
    });
    assert.equal(unauthCron.status, 401);

    const cronSend = await invokeRouter(platform.cron, {
      method: 'POST',
      url: '/vendor-meal-count',
      headers: { 'x-cron-secret': process.env.CRON_SECRET },
      body: { meal_date: '2027-02-03', shift: 'day' },
    });
    assert.equal(cronSend.status, 200);
    assert.equal(cronSend.body.data.sent, 1);
    assert.equal(countEmails.length, 1);
    assert.equal(countEmails[0].audience, 'owner');
    assert.deepEqual(countEmails[0].to, ['riya@spiceroute.test']);
    assert.match(countEmails[0].html, /Total Meals to Prepare/);

    // 8. Vendor views published count & accepts
    const listRes = await invokeRouter(platform.api, {
      method: 'GET',
      url: '/services?from=2027-02-01&to=2027-02-07',
      user: vendorActor,
      jwt: refreshedSession.access_token,
    });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data.length, 1);

    const respondRes = await invokeRouter(platform.api, {
      method: 'POST',
      url: `/services/${service.id}/respond`,
      user: vendorActor,
      jwt: refreshedSession.access_token,
      headers: { 'idempotency-key': 'vendor-accept-1234' },
      body: {
        revision_id: pubRes.body.data.current_revision.id,
        expected_version: pubRes.body.data.version,
        decision: 'accept',
      },
    });
    assert.equal(respondRes.status, 200);
    assert.equal(respondRes.body.data.current_revision.response_status, 'accepted');

    // 9. Logout revokes session and blocks subsequent /me and refresh
    const logoutRes = await invokeRouter(platform.api, {
      method: 'POST',
      url: '/logout',
      user: vendorActor,
      jwt: refreshedSession.access_token,
    });
    assert.equal(logoutRes.status, 200);
    assert.equal(logoutRes.body.data.signed_out, true);

    const meAfterLogout = await invokeRouter(platform.api, {
      method: 'GET',
      url: '/me',
      user: vendorActor,
      jwt: refreshedSession.access_token,
    });
    assert.equal(meAfterLogout.status, 403);
    assert.equal(await rotateRefreshToken(rotated.refreshToken, { queryFn }), null);
  } finally {
    await pglite.close();
  }
});
