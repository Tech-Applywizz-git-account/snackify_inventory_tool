// Exercise existing router handlers with injected dependencies, without listening or external I/O.
import assert from 'node:assert/strict';
import { test } from 'node:test';
process.env.SUPABASE_URL = 'http://127.0.0.1:1';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'spike-no-network';
process.env.SUPABASE_ANON_KEY = 'spike-no-network';
const { createAuthRouter } = await import('../../src/routes/auth.js');
function fixture({ active = true, confirmed = true } = {}) {
  let signIns = 0;
  const user = { id: 'spike-vendor', email: 'owner@example.com', email_confirmed_at: confirmed ? '2026-01-01' : null, app_metadata: { must_change_password: true } };
  const router = createAuthRouter({
    supabaseAdmin: {
      auth: { admin: { listUsers: async () => ({ data: { users: [user] }, error: null }) } },
      from() { const q = { select() { return q; }, eq() { return q; }, async maybeSingle() { return { data: { id: user.id, role: 'vendor', active }, error: null }; } }; return q; },
    },
    supabaseAnon: { auth: { async signInWithPassword() { signIns++; return { data: { session: { access_token: 'mock-access', refresh_token: 'mock-refresh' } }, error: null }; } } },
    sendOtpEmail: async () => { throw new Error('Unexpected email attempted'); },
    generateOtp: async () => { throw new Error('Unexpected OTP attempted'); },
  });
  async function post(path, body) {
    const handler = router.stack.find(layer => layer.route?.path === path)?.route.stack[0].handle;
    assert.ok(handler, 'Existing route must exist');
    const result = { status: 200 };
    const res = { status(code) { result.status = code; return res; }, json(value) { result.body = value; return res; } };
    await handler({ body }, res, error => { throw error; });
    return result;
  }
  return { post, get signIns() { return signIns; } };
}
test('legacy confirmed owner email/password login remains available', async () => {
  const f = fixture();
  assert.equal((await f.post('/start-login', { email: 'owner@example.com' })).body.nextStep, 'vendor-password');
  assert.equal((await f.post('/verify-vendor-password', { email: 'owner@example.com', password: 'fictional' })).status, 200);
  assert.equal(f.signIns, 1);
});
test('legacy inactive/unconfirmed owners are rejected before password exchange', async () => {
  for (const state of [{ active: false }, { confirmed: false }]) {
    const f = fixture(state);
    assert.equal((await f.post('/verify-vendor-password', { email: 'owner@example.com', password: 'fictional' })).status, 401);
    assert.equal(f.signIns, 0);
  }
});
test('GAP: legacy vendor password route rejects phone-only login schema', async () => {
  const f = fixture();
  assert.equal((await f.post('/verify-vendor-password', { phone: '+12025550101', password: 'fictional' })).status, 400);
  assert.equal(f.signIns, 0);
});
test('GAP: legacy vendor login returns unrestricted tokens despite first-password metadata', async () => {
  const f = fixture();
  const result = await f.post('/verify-vendor-password', { email: 'owner@example.com', password: 'fictional' });
  assert.equal(result.status, 200);
  assert.equal(result.body.access_token, 'mock-access');
  assert.equal(result.body.must_change_password, undefined);
  assert.equal(result.body.session_scope, undefined);
});
