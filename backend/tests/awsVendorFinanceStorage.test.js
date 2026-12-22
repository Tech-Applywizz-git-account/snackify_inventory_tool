import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import express from 'express';
import { moveCompactTablesToPublic } from '../spikes/vendor-schema/previewFixtures.mjs';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-that-is-at-least-32-chars-long';
process.env.OTP_HASH_SECRET = process.env.OTP_HASH_SECRET || 'test-otp-hash-secret-32-chars-long';

const { createAwsVendorPlatform } = await import('../src/features/vendorPlatform/awsPlatform.js');
const { createAwsVendorStorage } = await import('../src/features/vendorPlatform/awsS3Storage.js');
const { createCompactDatabase } = await import('../src/features/vendorPlatform/compactStagingDatabase.js');
const { verifyPassword } = await import('../src/lib/password.js');
const { buildSession, issueRefreshToken } = await import('../src/lib/jwtSession.js');
const { clearLoginFailures } = await import('../src/lib/loginLockout.js');

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const FINANCE_ID = '44444444-4444-4444-8444-444444444444';
const EMP_ID = '22222222-2222-4222-8222-222222222222';
const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

function createInMemoryS3Client() {
  const objects = new Map();
  return {
    objects,
    async send(command) {
      const name = command.constructor.name;
      const key = `${command.input.Bucket}:${command.input.Key}`;
      if (name === 'PutObjectCommand') {
        assert.equal(command.input.CacheControl, 'no-store');
        objects.set(key, Buffer.from(command.input.Body));
        return {};
      }
      if (name === 'GetObjectCommand') {
        const buf = objects.get(key);
        if (!buf) {
          const err = new Error('NoSuchKey');
          err.name = 'NoSuchKey';
          throw err;
        }
        return {
          Body: {
            async transformToByteArray() {
              return new Uint8Array(buf);
            },
          },
        };
      }
      if (name === 'DeleteObjectCommand') {
        objects.delete(key);
        return {};
      }
      throw new Error(`Unexpected S3 command: ${name}`);
    },
  };
}

async function setupAwsP5Db() {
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
    'finance-proof.sql',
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
            ($2, 'finance@applywizz.ai', true, '{"role":"finance"}'::jsonb),
            ($3, 'emp@applywizz.ai', true, '{"role":"staff"}'::jsonb)`,
    [ADMIN_ID, FINANCE_ID, EMP_ID]
  );
  await pglite.query(
    `INSERT INTO public.profiles (id, full_name, email, role, active)
     VALUES ($1, 'Lead Admin', 'admin@applywizz.ai', 'leadership', true),
            ($2, 'Finance Lead', 'finance@applywizz.ai', 'finance', true),
            ($3, 'Emp One', 'emp@applywizz.ai', 'staff', true)`,
    [ADMIN_ID, FINANCE_ID, EMP_ID]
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

function invokeRouter(router, { method = 'GET', url = '/', body, file, user, jwt, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      if (user) req.user = user;
      if (jwt) req.jwt = jwt;
      if (file) req.file = file;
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

test('AWS S3 storage adapter fails closed when unconfigured, rejects traversal, and handles upload/download/remove', async () => {
  const unconfigured = createAwsVendorStorage({ bucket: '' });
  assert.equal(unconfigured.configured(), false);
  await assert.rejects(() => unconfigured.upload('a/b.pdf', PDF_BYTES, 'application/pdf'), /BILLS_S3_BUCKET/);

  const client = createInMemoryS3Client();
  const storage = createAwsVendorStorage({ bucket: 'snackify-bills', prefix: 'vendor-invoices', client });
  assert.equal(storage.configured(), true);
  await assert.rejects(() => storage.upload('../secret.pdf', PDF_BYTES, 'application/pdf'), /Invalid/);
  await storage.upload('invoices/inv-1.pdf', PDF_BYTES, 'application/pdf');
  assert.ok(client.objects.has('snackify-bills:vendor-invoices/invoices/inv-1.pdf'));
  const downloaded = await storage.download('invoices/inv-1.pdf');
  assert.deepEqual(downloaded, PDF_BYTES);
  await storage.remove('invoices/inv-1.pdf');
  await assert.rejects(() => storage.download('invoices/inv-1.pdf'), /NoSuchKey/);
  await storage.remove('invoices/missing.pdf');
});

test('AWS P5+P6: invoice candidates -> S3 upload/download -> submit -> finance approve -> partial & full payment -> statement', async () => {
  const { pglite, pool, queryFn } = await setupAwsP5Db();
  let now = new Date('2027-02-02T20:35:00+05:30');
  const sentEmails = [];
  const s3Client = createInMemoryS3Client();
  const vendorStorage = createAwsVendorStorage({ bucket: 'snackify-bills', prefix: 'vendor-invoices', client: s3Client });

  try {
    const db = createCompactDatabase(pool, { identityProvider: 'aws' });
    const platform = createAwsVendorPlatform({
      db,
      env: { NODE_ENV: 'development', APP_PUBLIC_URL: 'http://localhost:5173', BILLS_S3_BUCKET: 'snackify-bills' },
      sendMail: async (to, subject, html) => sentEmails.push({ to, subject, html }),
      anonymousAuth: createTestAnonymousAuth(queryFn),
      vendorStorage,
      clock: () => now,
    });

    const admin = { id: ADMIN_ID, role: 'leadership', aal: 'aal2' };
    const finance = { id: FINANCE_ID, role: 'finance', aal: 'aal2' };
    const financeJwt = buildSession(
      { id: FINANCE_ID, email: 'finance@applywizz.ai', email_confirmed: true },
      { aal: 'aal2', refreshToken: await issueRefreshToken(FINANCE_ID, { aal: 'aal2', queryFn }) }
    ).access_token;

    // Onboard owner, publish, accept, confirm delivery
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
      headers: { 'idempotency-key': 'p5-pub-key-123456' },
      body: {
        expected_version: mat.body.data.version,
        expected_counts: prev.body.data.counts,
        reason: 'Published for P5 test',
      },
    });
    const revId = pub.body.data.current_revision.id;
    const acc = await invokeRouter(platform.api, {
      method: 'POST',
      url: `/services/${serviceId}/respond`,
      user: ownerUser,
      jwt: ownerJwt,
      headers: { 'idempotency-key': 'p5-acc-key-123456' },
      body: { revision_id: revId, expected_version: pub.body.data.version, decision: 'accept' },
    });
    const adminJwt = buildSession(
      { id: ADMIN_ID, email: 'admin@applywizz.ai', email_confirmed: true },
      { aal: 'aal2', refreshToken: await issueRefreshToken(ADMIN_ID, { aal: 'aal2', queryFn }) }
    ).access_token;
    const deliv = await invokeRouter(platform.api, {
      method: 'POST',
      url: `/operations/services/${serviceId}/delivery`,
      user: admin,
      jwt: adminJwt,
      headers: { 'idempotency-key': 'p5-deliv-key-1234' },
      body: { revision_id: revId, expected_version: acc.body.data.version, result: 'delivered', reason: 'Delivered' },
    });
    assert.equal(deliv.status, 200, JSON.stringify(deliv.body));

    // Advance clock past meal service end time (within 24h session)
    now = new Date('2027-02-03T15:00:00+05:30');

    // 1. Candidate services for 2027-02 (2 veg meals * 11000 = 22000 paise)
    const cand = await invokeRouter(platform.api, {
      method: 'GET',
      url: '/invoices/candidates?month=2027-02',
      user: ownerUser,
      jwt: ownerJwt,
    });
    assert.equal(cand.status, 200);
    assert.equal(cand.body.data.length, 1);
    assert.equal(cand.body.data[0].invoice_eligibility.eligible, true);

    // 2. Upload invoice PDF to private S3
    const upload = await invokeRouter(platform.api, {
      method: 'POST',
      url: '/invoice-files',
      user: ownerUser,
      jwt: ownerJwt,
      headers: { 'idempotency-key': 'p5-upload-key-1234' },
      file: { buffer: PDF_BYTES, mimetype: 'application/pdf', originalname: 'feb-inv.pdf' },
    });
    assert.equal(upload.status, 200);
    const fileId = upload.body.data.id;
    assert.equal(s3Client.objects.size, 1);

    // 3. Submit invoice
    const submit = await invokeRouter(platform.api, {
      method: 'POST',
      url: '/invoices',
      user: ownerUser,
      jwt: ownerJwt,
      headers: { 'idempotency-key': 'p5-submit-key-1234' },
      body: {
        invoice_number: 'INV-2027-001',
        invoice_date: '2027-02-03',
        billing_month: '2027-02',
        declared_total_paise: 22000,
        file_id: fileId,
        service_ids: [serviceId],
        expected_version: 0,
      },
    });
    assert.equal(submit.status, 200);
    const invoiceId = submit.body.data.id;

    // 4. Finance approves invoice
    const approve = await invokeRouter(platform.api, {
      method: 'POST',
      url: `/invoices/${invoiceId}/review`,
      user: finance,
      jwt: financeJwt,
      headers: { 'idempotency-key': 'p5-approve-key-123' },
      body: { expected_version: submit.body.data.version, decision: 'approve' },
    });
    assert.equal(approve.status, 200);
    assert.equal(approve.body.data.status, 'approved');

    // 5. Partial payment (10000 paise)
    const pay1 = await invokeRouter(platform.api, {
      method: 'POST',
      url: `/invoices/${invoiceId}/payments`,
      user: finance,
      jwt: financeJwt,
      headers: { 'idempotency-key': 'p5-pay1-key-12345' },
      body: {
        amount_paise: 10000,
        payment_date: '2027-02-03',
        method: 'bank_transfer',
        reference: 'UTR-001',
        expected_payment_version: 0,
        expected_outstanding_paise: 22000,
      },
    });
    assert.equal(pay1.status, 200);
    assert.equal(pay1.body.data.financials.outstanding_paise, 12000);

    // Overpayment rejected
    const overpay = await invokeRouter(platform.api, {
      method: 'POST',
      url: `/invoices/${invoiceId}/payments`,
      user: finance,
      jwt: financeJwt,
      headers: { 'idempotency-key': 'p5-overpay-12345' },
      body: {
        amount_paise: 15000,
        payment_date: '2027-02-03',
        method: 'bank_transfer',
        reference: 'UTR-002',
        expected_payment_version: 1,
        expected_outstanding_paise: 12000,
      },
    });
    assert.equal(overpay.status, 409);

    // Final payment (12000 paise) -> Paid
    const pay2 = await invokeRouter(platform.api, {
      method: 'POST',
      url: `/invoices/${invoiceId}/payments`,
      user: finance,
      jwt: financeJwt,
      headers: { 'idempotency-key': 'p5-pay2-key-12345' },
      body: {
        amount_paise: 12000,
        payment_date: '2027-02-03',
        method: 'bank_transfer',
        reference: 'UTR-003',
        expected_payment_version: 1,
        expected_outstanding_paise: 12000,
      },
    });
    assert.equal(pay2.status, 200);
    assert.equal(pay2.body.data.financials.outstanding_paise, 0);
    assert.equal(pay2.body.data.financials.status, 'paid');

    // Statement reflects paid invoice
    const stmt = await invokeRouter(platform.api, {
      method: 'GET',
      url: '/payment-statement?month=2027-02',
      user: ownerUser,
      jwt: ownerJwt,
    });
    assert.equal(stmt.status, 200);
    assert.equal(stmt.body.data.totals.net_paid_paise, '22000');
    assert.equal(stmt.body.data.totals.outstanding_paise, '0');
  } finally {
    await pglite.close();
  }
});
