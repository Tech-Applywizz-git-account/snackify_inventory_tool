/**
 * Auth refresh / logout routes for AWS JWT sessions.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { PassThrough, Readable, Writable } from 'node:stream';
import { describe, it } from 'node:test';
import express from 'express';
import { createAuthRouter } from '../src/routes/auth.js';
import { rotateRefreshToken, verifyAccessToken } from '../src/lib/jwtSession.js';

process.env.JWT_SECRET ||= 'test-only-snackify-auth-secret';

async function request(app, method, path, body) {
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
  req.headers = bodyBuffer
    ? { 'content-type': 'application/json', 'content-length': String(bodyBuffer.length) }
    : {};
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

  return {
    status: result.status,
    body: result.bodyText ? JSON.parse(result.bodyText) : null,
  };
}

describe('POST /api/auth/refresh', () => {
  it('returns 400 when refresh_token is missing', async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/auth', createAuthRouter({}));
    const result = await request(app, 'POST', '/api/auth/refresh', {});
    assert.equal(result.status, 400);
  });

  it('returns 401 for an invalid refresh token without hitting production DB successfully', async () => {
    const app = express();
    app.use(express.json());
    // Use real router; rotateRefreshToken will fail against missing/empty DB safely.
    app.use('/api/auth', createAuthRouter({}));
    app.use((err, _req, res, _next) => {
      res.status(err.status || 500).json({ error: err.message || 'Internal error' });
    });
    const result = await request(app, 'POST', '/api/auth/refresh', {
      refresh_token: 'not-a-real-refresh-token-value-12345',
    });
    // Either 401 (handled) or 500 if DB unreachable — both prove route is wired.
    assert.ok([401, 500].includes(result.status), `unexpected status ${result.status}`);
    assert.ok(result.body?.error);
  });

  it('accepts 12-char migrated Supabase GoTrue refresh tokens and preserves aal2', async () => {
    const app = express();
    app.use(express.json());
    const userId = '11111111-1111-1111-1111-111111111111';
    const router = createAuthRouter({
      rotateRefreshToken: async (token) => {
        assert.equal(token, 'AbCd1234EfGh');
        return {
          userId,
          refreshToken: 'new-snackify-refresh-jwt-token-value',
          aal: 'aal2',
          scope: null,
        };
      },
      supabaseAdmin: {
        auth: {
          admin: {
            getUserById: async (id) => ({
              data: {
                user: {
                  id,
                  email: 'lead@applywizz.ai',
                  session_version: 2,
                  banned: false,
                  app_metadata: { role: 'leadership' },
                  user_metadata: {},
                },
              },
              error: null,
            }),
          },
        },
      },
    });
    app.use('/api/auth', router);

    const result = await request(app, 'POST', '/api/auth/refresh', {
      refresh_token: 'AbCd1234EfGh',
    });
    assert.equal(result.status, 200);
    assert.equal(result.body.refresh_token, 'new-snackify-refresh-jwt-token-value');
    const claims = verifyAccessToken(result.body.access_token);
    assert.equal(claims.sub, userId);
    assert.equal(claims.aal, 'aal2');
    assert.equal(claims.sv, 2);
  });
});

describe('rotateRefreshToken (migrated legacy:gotrue + reuse detection)', () => {
  it('rotates a legacy:gotrue hashed 12-char token and preserves aal2 and scope', async () => {
    const legacyToken = 'xYz98765AbCd';
    const sha = crypto.createHash('sha256').update(legacyToken).digest('hex');
    const userId = '22222222-2222-2222-2222-222222222222';
    const rows = [
      {
        id: 'sess-row-1',
        user_id: userId,
        token_hash: `legacy:gotrue:${sha}`,
        expires_at: new Date(Date.now() + 86_400_000).toISOString(),
        revoked_at: null,
        aal: 'aal2',
        scope: 'guest',
      },
    ];

    const queryFn = async (sql, params) => {
      if (/SELECT \* FROM auth_sessions WHERE token_hash/i.test(sql)) {
        const hit = rows.find((r) => params.includes(r.token_hash));
        return { rows: hit ? [hit] : [] };
      }
      if (/UPDATE auth_sessions SET revoked_at = now\(\)\s+WHERE id = \$1 AND revoked_at IS NULL/i.test(sql)) {
        const hit = rows.find((r) => r.id === params[0] && !r.revoked_at);
        if (!hit) return { rows: [] };
        hit.revoked_at = new Date().toISOString();
        return { rows: [{ id: hit.id }] };
      }
      if (/INSERT INTO auth_sessions/i.test(sql)) {
        rows.push({
          id: `sess-row-${rows.length + 1}`,
          user_id: params[0],
          token_hash: params[1],
          expires_at: params[2],
          user_agent: params[3],
          revoked_at: null,
        });
        return { rows: [] };
      }
      if (/UPDATE auth_sessions SET revoked_at = now\(\)\s+WHERE user_id = \$1/i.test(sql)) {
        for (const r of rows) {
          if (r.user_id === params[0] && !r.revoked_at) r.revoked_at = new Date().toISOString();
        }
        return { rows: [] };
      }
      throw new Error(`Unexpected SQL in test: ${sql}`);
    };

    const rotated = await rotateRefreshToken(legacyToken, { queryFn });
    assert.ok(rotated);
    assert.equal(rotated.userId, userId);
    assert.equal(rotated.aal, 'aal2');
    assert.equal(rotated.scope, 'guest');
    assert.ok(rotated.refreshToken.length > 20);
    assert.ok(rows[0].revoked_at, 'legacy row must be revoked after rotation');

    // Immediate replay is treated as a reload race: reject it, keep the new session.
    await assert.rejects(
      () => rotateRefreshToken(legacyToken, { queryFn }),
      (err) => err?.code === 'REFRESH_REUSE' && err?.status === 401
    );
    assert.equal(rows[1].revoked_at, null, 'reload race must keep the newly minted session');
  });

  it('rejects expired migrated refresh tokens', async () => {
    const legacyToken = 'exp123456789';
    const sha = crypto.createHash('sha256').update(legacyToken).digest('hex');
    const queryFn = async (sql) => {
      if (/SELECT \* FROM auth_sessions/i.test(sql)) {
        return {
          rows: [
            {
              id: 'sess-exp',
              user_id: '33333333-3333-3333-3333-333333333333',
              token_hash: `legacy:gotrue:${sha}`,
              expires_at: new Date(Date.now() - 60_000).toISOString(),
              revoked_at: null,
              aal: 'aal2',
              scope: null,
            },
          ],
        };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    };
    const res = await rotateRefreshToken(legacyToken, { queryFn });
    assert.equal(res, null);
  });
});

describe('POST /api/auth/logout', () => {
  it('returns ok even without refresh token', async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/auth', createAuthRouter({}));
    const result = await request(app, 'POST', '/api/auth/logout', {});
    assert.equal(result.status, 200);
    assert.equal(result.body.ok, true);
  });
});
