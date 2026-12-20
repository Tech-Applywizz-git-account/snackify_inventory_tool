// Characterization only. No provider traffic, application changes or new session implementation.
import assert from 'node:assert/strict';
import { test } from 'node:test';

// Deliberately override ambient configuration before importing the existing client.
process.env.SUPABASE_URL = 'http://127.0.0.1:1';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'spike-no-network';
process.env.SUPABASE_ANON_KEY = 'spike-no-network';
const { supabaseAdmin } = await import('../../src/lib/supabase.js');
const { authMiddleware } = await import('../../src/middleware/auth.js');
const { isVendorAuthorizedForResource, requireVendorAccess } = await import('../../src/lib/vendorAccess.js');

test('existing middleware boundaries (mocked provider, not live Supabase verification)', async (t) => {
  const originalGetUser = supabaseAdmin.auth.getUser;
  const originalFrom = supabaseAdmin.from;
  let active = true;
  let role = 'vendor';
  let selected;
  let providerCalls = 0;
  supabaseAdmin.auth.getUser = async () => {
    providerCalls++;
    return { data: { user: { id: 'spike-user', app_metadata: { must_change_password: true } } }, error: null };
  };
  supabaseAdmin.from = (table) => {
    assert.equal(table, 'profiles');
    const query = {
      select(fields) { selected = fields; return query; },
      eq() { return query; },
      async single() { return { data: { id: 'spike-user', role, active }, error: null }; },
    };
    return query;
  };
  async function request() {
    const result = { status: null, next: false };
    const req = { path: '/services', header: () => 'Bearer simulated-old-session' };
    const res = { status(code) { result.status = code; return res; }, json(body) { result.body = body; return res; } };
    await authMiddleware(req, res, error => { if (error) throw error; result.next = true; });
    return result;
  }
  try {
    await t.test('active employee is still admitted by existing middleware', async () => {
      role = 'staff'; assert.equal((await request()).next, true); role = 'vendor';
    });
    await t.test('deactivated profile is denied on the very next request with same token', async () => {
      assert.equal((await request()).next, true);
      active = false;
      assert.equal((await request()).status, 403);
      active = true;
    });
    await t.test('GAP: first-password metadata alone does not restrict legacy middleware', async () => {
      assert.equal((await request()).next, true);
      assert.equal(selected.includes('must_change_password'), false);
    });
    await t.test('GAP: an old JWT accepted by getUser has no additional session/version check', async () => {
      assert.equal((await request()).next, true);
      assert.ok(providerCalls >= 4);
    });
    await t.test('GAP: unscoped legacy vendor resources are permitted', () => {
      assert.equal(isVendorAuthorizedForResource({ user: { id: 'spike-user', role: 'vendor' }, resource: {} }), true);
      assert.equal(isVendorAuthorizedForResource({ user: { id: 'spike-user', role: 'vendor' }, resource: { vendor_id: 'another-user' } }), false);
    });
    await t.test('GAP: no vendor-specific request fields bypass legacy resource resolution', async () => {
      let resolved = false;
      let passed = false;
      const guard = requireVendorAccess({ getResource: async () => { resolved = true; return { vendor_id: 'another-user' }; } });
      await guard({ user: { id: 'spike-user', role: 'vendor' }, params: {}, query: {}, body: {} }, {}, () => { passed = true; });
      assert.equal(resolved, false); assert.equal(passed, true);
    });
  } finally {
    supabaseAdmin.auth.getUser = originalGetUser;
    supabaseAdmin.from = originalFrom;
  }
});
