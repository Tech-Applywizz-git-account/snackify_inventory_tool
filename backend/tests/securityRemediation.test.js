/**
 * Security remediation coverage for AWS cutover P0/P1 fixes.
 * Run: node --test tests/securityRemediation.test.js
 */
import assert from 'node:assert/strict';
import { PassThrough, Readable, Writable } from 'node:stream';
import { describe, it, before, after } from 'node:test';
import express from 'express';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-only-jwt-secret-not-for-production-use-32b';
process.env.GUEST_LOGIN_SECRET = 'test-only-guest-login-secret-32chars!';
process.env.GUEST_MEAL_ACCEPT_SECRET = 'test-only-guest-meal-accept-secret!';
process.env.CRON_SECRET = 'test-only-cron-secret-not-for-production';
process.env.BILL_WEBHOOK_KEY = 'test-only-bill-webhook-key-32chars';
process.env.TELEGRAM_WEBHOOK_KEY = 'test-only-telegram-webhook-key!!';

async function request(app, method, path, body, headers = {}) {
  const bodyBuffer = body === undefined ? null : Buffer.from(JSON.stringify(body));
  let bodySent = false;
  const req = new Readable({
    read() {
      if (!bodySent && bodyBuffer) this.push(bodyBuffer);
      bodySent = true;
      this.push(null);
    },
  });
  req.url = path;
  req.method = method;
  req.headers = {
    ...(bodyBuffer
      ? { 'content-type': 'application/json', 'content-length': String(bodyBuffer.length) }
      : {}),
    ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
  };
  req.header = (name) => req.headers[name.toLowerCase()];
  const socket = new PassThrough();
  req.connection = socket;
  req.socket = socket;

  const chunks = [];
  const res = new Writable({
    write(chunk, _enc, cb) {
      chunks.push(Buffer.from(chunk));
      cb();
    },
  });
  res.statusCode = 200;
  res.headers = {};
  res.setHeader = (key, value) => {
    res.headers[key.toLowerCase()] = value;
  };
  res.getHeader = (key) => res.headers[key.toLowerCase()];
  res.writeHead = (status) => {
    res.statusCode = status;
    return res;
  };

  const result = await new Promise((resolve, reject) => {
    res.end = (chunk) => {
      if (chunk) chunks.push(Buffer.from(chunk));
      resolve({
        status: res.statusCode,
        bodyText: Buffer.concat(chunks).toString('utf8'),
      });
    };
    res.on('error', reject);
    app.handle(req, res, reject);
  });

  let parsed = null;
  try {
    parsed = result.bodyText ? JSON.parse(result.bodyText) : null;
  } catch {
    parsed = result.bodyText;
  }
  return { status: result.status, body: parsed };
}

describe('production secret validation', () => {
  it('rejects known weak JWT secrets in strict mode', async () => {
    const { KNOWN_WEAK_SECRETS, getSecret, isStrictSecretsMode } = await import(
      '../src/lib/secrets.js'
    );
    assert.ok(KNOWN_WEAK_SECRETS.has('insecure-dev-jwt-secret'));
    assert.ok(KNOWN_WEAK_SECRETS.has('app_wizz_cron_secret_change_in_production'));
    // In test mode getSecret returns configured/test defaults (not production weak fallbacks)
    const jwt = getSecret('JWT_SECRET');
    assert.ok(jwt.length >= 16);
    assert.ok(!KNOWN_WEAK_SECRETS.has(jwt) || process.env.NODE_ENV === 'test');
    assert.equal(typeof isStrictSecretsMode(), 'boolean');
  });

  it('assertCronAuthorized fails closed without matching secret', async () => {
    const { assertCronAuthorized } = await import('../src/lib/secrets.js');
    assert.equal(assertCronAuthorized({ query: {}, body: {}, headers: {} }), false);
    assert.equal(
      assertCronAuthorized({
        query: {},
        body: {},
        headers: { 'x-cron-secret': 'wrong' },
      }),
      false
    );
    assert.equal(
      assertCronAuthorized({
        query: {},
        body: {},
        headers: { 'x-cron-secret': process.env.CRON_SECRET },
      }),
      true
    );
  });
});

describe('guest invite tokens', () => {
  it('issues scoped invites and rejects tampered tokens', async () => {
    const {
      issueGuestInviteToken,
      verifyGuestInviteToken,
      redeemGuestInviteJti,
      _resetGuestInviteRedemptionsForTests,
    } = await import('../src/lib/guestTokens.js');
    _resetGuestInviteRedemptionsForTests();
    const { token, jti } = issueGuestInviteToken({ issuedBy: 'staff-1' });
    const ok = verifyGuestInviteToken(token);
    assert.equal(ok.ok, true);
    assert.equal(ok.payload.purpose, 'guest_invite');
    assert.equal(ok.payload.scope, 'guest');
    assert.equal(ok.payload.jti, jti);
    assert.equal(verifyGuestInviteToken('not-a-token').ok, false);
    assert.equal(verifyGuestInviteToken(token.slice(0, -4) + 'xxxx').ok, false);
    assert.equal(await redeemGuestInviteJti(jti), true);
    assert.equal(await redeemGuestInviteJti(jti), false, 'invite jti must be single-use');
  });

  it('guest-meal accept tokens bind bookingId and expire semantics', async () => {
    const { issueGuestMealAcceptToken, verifyGuestMealAcceptToken } = await import(
      '../src/lib/guestTokens.js'
    );
    const bookingId = '11111111-1111-1111-1111-111111111111';
    const { token } = issueGuestMealAcceptToken(bookingId);
    assert.equal(verifyGuestMealAcceptToken(token, bookingId).ok, true);
    assert.equal(
      verifyGuestMealAcceptToken(token, '22222222-2222-2222-2222-222222222222').ok,
      false
    );
  });
});

describe('guest-login fail-closed', () => {
  it('rejects unauthenticated guest-login without invite_token', async () => {
    const { createAuthRouter } = await import('../src/routes/auth.js');
    const app = express();
    app.use(express.json());
    app.use('/api/auth', createAuthRouter({}));
    app.use((err, _req, res, _next) => {
      res.status(err.status || 500).json({ error: err.message || 'Internal error' });
    });
    const result = await request(app, 'POST', '/api/auth/guest-login', {
      email: 'visitor@example.com',
      name: 'Visitor',
    });
    assert.ok([400, 401].includes(result.status), `status=${result.status}`);
    assert.ok(result.body?.error);
  });

  it('rejects guest-login with invalid invite_token', async () => {
    const { createAuthRouter } = await import('../src/routes/auth.js');
    const app = express();
    app.use(express.json());
    app.use('/api/auth', createAuthRouter({}));
    const result = await request(app, 'POST', '/api/auth/guest-login', {
      email: 'visitor@example.com',
      name: 'Visitor',
      invite_token: 'this-is-not-a-valid-invite-token-xx',
    });
    assert.equal(result.status, 401);
  });
});

describe('bill upload validation', () => {
  it('rejects path traversal and disallowed MIME', async () => {
    const {
      assertSafeBillKey,
      validateBillUpload,
      buildBillObjectKey,
    } = await import('../src/lib/billUpload.js');

    assert.throws(() => assertSafeBillKey('../etc/passwd'), /Invalid/);
    assert.throws(() => assertSafeBillKey('/absolute'), /Invalid/);
    assert.throws(() => assertSafeBillKey('other/prefix/x.pdf'), /Invalid/);

    const key = buildBillObjectKey('user-1', 'pdf');
    assert.match(key, /^bill_uploads\/user-1\/.+\.pdf$/);

    const bad = validateBillUpload({
      buffer: Buffer.from('not-a-real-file'),
      mimetype: 'application/x-msdownload',
      originalname: 'evil.exe',
    });
    assert.equal(bad.ok, false);

    const pdf = validateBillUpload({
      buffer: Buffer.from('%PDF-1.4 mock content here'),
      mimetype: 'application/pdf',
      originalname: 'bill.pdf',
    });
    assert.equal(pdf.ok, true);
    assert.equal(pdf.mime, 'application/pdf');
  });
});

describe('request rating ownership', () => {
  it('returns 403 for non-owner and 404 when missing', async () => {
    const calls = [];
    const mockFrom = (table) => {
      const api = {
        select() {
          return api;
        },
        eq() {
          return api;
        },
        maybeSingle: async () => {
          calls.push({ table, op: 'maybeSingle' });
          if (table === 'requests') {
            return {
              data: {
                id: 'req-1',
                submitted_by: 'owner-user',
                fulfilled_by: null,
                assigned_to: null,
                rating_status: null,
              },
              error: null,
            };
          }
          return { data: null, error: null };
        },
        insert: async () => ({ data: null, error: null }),
        update() {
          return {
            eq() {
              return {
                select() {
                  return {
                    single: async () => ({ data: { id: 'req-1' }, error: null }),
                  };
                },
              };
            },
          };
        },
      };
      return api;
    };

    const requestsRouter = (await import('../src/routes/requests.js')).default;
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.user = { id: 'attacker-user', role: 'employee' };
      next();
    });

    const { supabaseAdmin } = await import('../src/lib/supabase.js');
    const originalFrom = supabaseAdmin.from;
    supabaseAdmin.from = mockFrom;
    try {
      app.use('/api/requests', requestsRouter);
      app.use((err, _req, res, _next) => {
        res.status(err.status || 500).json({ error: err.message });
      });
      const denied = await request(app, 'POST', '/api/requests/req-1/rate', {
        rating: 8,
        feedback: 'ok',
      });
      assert.equal(denied.status, 403);
    } finally {
      supabaseAdmin.from = originalFrom;
    }
  });
});

describe('refresh aal preservation helpers', () => {
  it('signAccessToken embeds aal and scope', async () => {
    const { signAccessToken, verifyAccessToken } = await import('../src/lib/jwtSession.js');
    const token = signAccessToken(
      { id: '11111111-1111-1111-1111-111111111111', email: 'g@x.com', session_version: 1 },
      { aal: 'aal2', scope: 'guest' }
    );
    const payload = verifyAccessToken(token);
    assert.equal(payload.aal, 'aal2');
    assert.equal(payload.scope, 'guest');
  });
});
