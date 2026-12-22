// SDK transport assertions only. Response bodies are simulated, not evidence of GoTrue behavior.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createClient } from '@supabase/supabase-js';
const url = 'http://127.0.0.1:1';
const phone = '+12025550101';
const staffId = '11111111-1111-4111-8111-111111111111';
const user = { id: staffId, phone, app_metadata: { role: 'vendor' }, user_metadata: {} };
const jwt = `e30.${Buffer.from(JSON.stringify({ sub: staffId, session_id: 'mock-session', exp: 4102444800 })).toString('base64url')}.mock`;
const tokenBody = { access_token: jwt, refresh_token: 'simulated-refresh', token_type: 'bearer', expires_in: 3600, user };
function fixture() {
  const calls = [];
  let responseBody = { user };
  const mockFetch = async (input, init) => {
    const target = new URL(typeof input === 'string' ? input : input.url);
    calls.push({ path: target.pathname, query: target.searchParams, method: init.method, body: init.body ? JSON.parse(init.body) : null });
    return new Response(JSON.stringify(responseBody), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const sdk = createClient(url, 'dummy-local-test-key', { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: mockFetch } });
  return { calls, sdk, reply(body) { responseBody = body; } };
}
test('SDK serializes admin phone/password creation without OTP/SMS endpoint', async () => {
  const f = fixture();
  const result = await f.sdk.auth.admin.createUser({ phone, password: 'fictional-password', phone_confirm: true, app_metadata: { role: 'vendor' } });
  assert.equal(result.error, null);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].path, '/auth/v1/admin/users');
  assert.equal(f.calls[0].body.phone_confirm, true);
  assert.equal(f.calls[0].body.phone, phone);
  assert.equal('email' in f.calls[0].body, false);
});
test('SDK serializes phone/password login and native refresh grants', async () => {
  const f = fixture(); f.reply(tokenBody);
  assert.equal((await f.sdk.auth.signInWithPassword({ phone, password: 'fictional-password' })).error, null);
  assert.equal(f.calls[0].query.get('grant_type'), 'password');
  assert.equal(f.calls[0].body.phone, phone);
  assert.equal((await f.sdk.auth.refreshSession({ refresh_token: 'simulated-refresh' })).error, null);
  assert.equal(f.calls[1].query.get('grant_type'), 'refresh_token');
});
test('SDK serializes admin password reset, user ban and session-local logout', async () => {
  const f = fixture();
  assert.equal((await f.sdk.auth.admin.updateUserById(staffId, { password: 'another-fictional-password' })).error, null);
  assert.equal(f.calls[0].path, `/auth/v1/admin/users/${staffId}`);
  assert.equal(f.calls[0].method, 'PUT');
  assert.equal((await f.sdk.auth.admin.updateUserById(staffId, { ban_duration: '24h' })).error, null);
  assert.equal(f.calls[1].body.ban_duration, '24h');
  assert.equal((await f.sdk.auth.admin.signOut(jwt, 'local')).error, null);
  assert.equal(f.calls[2].path, '/auth/v1/logout');
  assert.equal(f.calls[2].query.get('scope'), 'local');
});
