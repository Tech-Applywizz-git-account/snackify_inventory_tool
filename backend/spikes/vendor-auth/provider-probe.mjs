// Isolated capability probe only; NEVER imported by the application or its normal test suite.
// Requires a disposable localhost Supabase with no external SMS/SMTP provider or webhooks.
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';

const url = process.env.SPIKE_SUPABASE_URL;
if (!url || !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname)
    || process.env.SPIKE_CONFIRM_LOCAL_TEST !== 'disposable-no-external-notifications'
    || !process.env.SPIKE_SERVICE_ROLE_KEY || !process.env.SPIKE_ANON_KEY) {
  console.error('BLOCKED: supply explicit SPIKE_* credentials for a disposable localhost Supabase, with SPIKE_CONFIRM_LOCAL_TEST=disposable-no-external-notifications. Remote URLs and normal .env files are never used.');
  process.exit(2);
}
// Refuse redirects too: credentials must never follow a local redirect to a remote host.
const localFetch = (input, init) => {
  const target = new URL(typeof input === 'string' ? input : input.url);
  if (target.origin !== new URL(url).origin) throw new Error('Nonlocal request refused');
  return fetch(input, { ...init, redirect: 'error', signal: AbortSignal.timeout(10000) });
};
const options = { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: localFetch } };
const admin = createClient(url, process.env.SPIKE_SERVICE_ROLE_KEY, options);
const client = () => createClient(url, process.env.SPIKE_ANON_KEY, options);
const created = [];
const results = [];
const password = () => `Spike!aA9${randomBytes(20).toString('hex')}`;
const oldPassword = password();
const newPassword = password();
const phone = '+12025550101'; // fictional NANP number; no OTP/SMS endpoint is called
const record = (name, passed, note) => results.push({ name, status: passed ? 'PASS' : 'FAIL', note });
const must = (result, operation) => { if (result.error) throw new Error(`${operation}: ${result.error.code || result.error.status || 'provider-error'}`); return result.data; };
try {
  const staff = must(await admin.auth.admin.createUser({ phone, password: oldPassword, phone_confirm: true, app_metadata: { role: 'vendor', must_change_password: true }, user_metadata: { full_name: 'Disposable Spike Staff' } }), 'create staff');
  created.push(staff.user.id);
  const login = await client().auth.signInWithPassword({ phone, password: oldPassword });
  const session = must(login, 'phone login').session;
  record('native phone/password without SMS call', Boolean(session?.access_token), 'Admin-created and manually confirmed; this is not proof of phone ownership.');
  record('native mandatory first-password restriction', !session?.access_token, 'A normal session means the provider alone does not enforce application first-password scope.');
  const refreshed = await client().auth.refreshSession({ refresh_token: session.refresh_token });
  const liveSession = must(refreshed, 'refresh').session;
  record('native refresh', Boolean(liveSession?.access_token), 'Provider capability only; not Employee/Vendor cache isolation.');
  must(await admin.auth.admin.updateUserById(staff.user.id, { password: newPassword }), 'admin password reset');
  record('old password rejected after admin reset', Boolean((await client().auth.signInWithPassword({ phone, password: oldPassword })).error), 'Admin API only; owner-to-staff authorization does not exist yet.');
  const previousJwt = await admin.auth.getUser(liveSession.access_token);
  record('old access rejected by native getUser after reset', Boolean(previousJwt.error), 'Observe getUser separately from stateless JWT verification.');
  const previousRefresh = await client().auth.refreshSession({ refresh_token: liveSession.refresh_token });
  record('old refresh rejected after reset', Boolean(previousRefresh.error), 'No assumed provider revocation semantics.');
  const next = must(await client().auth.signInWithPassword({ phone, password: newPassword }), 'new password login').session;
  must(await admin.auth.admin.signOut(next.access_token, 'local'), 'local logout');
  record('logout rejects old refresh', Boolean((await client().auth.refreshSession({ refresh_token: next.refresh_token })).error));
  record('logout rejects old access via getUser', Boolean((await admin.auth.getUser(next.access_token)).error), 'Native JWT expiry remains distinct from a current-session lookup.');
  const beforeBan = must(await client().auth.signInWithPassword({ phone, password: newPassword }), 'login before ban').session;
  must(await admin.auth.admin.updateUserById(staff.user.id, { ban_duration: '24h' }), 'ban');
  record('banned user denied fresh login', Boolean((await client().auth.signInWithPassword({ phone, password: newPassword })).error));
  record('banned user old access denied by getUser', Boolean((await admin.auth.getUser(beforeBan.access_token)).error));
  results.push({ name: 'owner reset authorization / membership deactivation / mobile mode switch', status: 'NOT_RUN', note: 'Not implemented; no substitute infrastructure built by this probe.' });
} catch (error) {
  results.push({ name: 'provider probe', status: 'BLOCKED', note: error.message });
  process.exitCode = 1;
} finally {
  for (const id of created) {
    try {
      const result = await admin.auth.admin.deleteUser(id);
      if (result.error) throw result.error;
      results.push({ name: 'delete disposable staff', status: 'PASS' });
    } catch {
      results.push({ name: 'cleanup', status: 'FAIL', user_id: id, note: 'Delete only this created test user manually in disposable local project.' });
      process.exitCode = 1;
    }
  }
  console.log(JSON.stringify({ scope: 'local native-provider capability probe; no custom session system', results }, null, 2));
  if (results.some(r => r.status === 'FAIL')) process.exitCode = 1;
}
