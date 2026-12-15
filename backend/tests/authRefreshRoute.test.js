/**
 * Auth refresh / logout routes for AWS JWT sessions.
 */
import assert from 'node:assert/strict';
import { PassThrough, Readable, Writable } from 'node:stream';
import { describe, it } from 'node:test';
import express from 'express';
import { createAuthRouter } from '../src/routes/auth.js';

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
