import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createVendorPlatformService } from '../src/features/vendorPlatform/service.js';

function setup() {
  const state = { authEvents: [], claims: new Map(), createdCount: 0, deletedCount: 0, users: [], businesses: [], memberships: [], email: [], sessions: new Map() };
  const repo = {
    async createBusiness({ userId, name, ownerName, email }) { const vendor = { id: 'business-a', name, status: 'active' }; const membership = { id: 'membership-a', profile_id: userId, vendor_id: vendor.id, role: 'owner', status: 'pending', owner_name: ownerName, email, invitation_status: 'pending' }; state.businesses.push(vendor); state.memberships.push(membership); return { vendor, membership }; },
    async listBusinesses() { return state.businesses.map(v => ({ ...v, owner: state.memberships.find(m => m.vendor_id === v.id) })); },
    async pendingOwner(id) { return state.memberships.find(m => m.profile_id === id && m.status === 'pending'); },
    async markInvitation(id, status) { state.memberships.find(m => m.id === id).invitation_status = status; },
    async claimAcceptance(id, nonce) { if (state.claims.has(id)) return false; state.claims.set(id, nonce); return true; },
    async releaseAcceptance(id, nonce) { if (state.claims.get(id) === nonce) state.claims.delete(id); },
    async activate(id) { const m = state.memberships.find(m => m.profile_id === id); if (m?.status !== 'pending') throw Object.assign(new Error('Not pending'), { status: 409 }); m.status = 'active'; },
    async ownerContext(id, sessionId) { const m = state.memberships.find(m => m.profile_id === id && m.status === 'active'); const v = state.businesses.find(v => v.id === m?.vendor_id && v.status === 'active'); return m && v && state.sessions.get(sessionId) === id ? { vendor: v, membership: m, profile: { id, name: m.owner_name } } : null; },
    async invitationForBusiness(id) { return state.memberships.find(m => m.vendor_id === id && m.status === 'pending'); },
  };
  let failEmail = false;
  let failDB = false;
  const native = {
    async findByEmail(email) { return state.users.find(u => u.email === email); },
    async createOwner(email, name) { state.createdCount++; const u = { id: 'owner-a', email, name, app_metadata: { vendor_platform: true, role: 'vendor' } }; state.users.push(u); return u; },
    async deleteUser(id) { state.deletedCount++; state.users = state.users.filter(u => u.id !== id); },
    async generateInvitation(email) { return { token_hash: 'opaque-proof', email }; },
    async verifyInvitation(hash) { if (hash !== 'opaque-proof') throw new Error('Invalid'); return { user: state.users[0], access_token: 'invitation-session' }; },
    async setPassword(id, password) { state.authEvents.push('password-update'); state.users.find(u => u.id === id).password = password; },
    async revokeInvitationSession() { state.authEvents.push('revoke-invitation'); },
    async revokeLoginSession() {},
    async login(email, password) { const u = state.users.find(u => u.email === email && u.password === password); if (!u) throw new Error('Invalid'); state.sessions.set('session-a', u.id); return { user: u, access_token: 'owner-jwt', refresh_token: 'owner-refresh', session_id: 'session-a' }; },
  };
  const service = createVendorPlatformService({ repo: { ...repo, async createBusiness(input) { if (failDB) throw new Error('DB unavailable'); return repo.createBusiness(input); } }, native, sendInvitation: async (email, link) => { if (failEmail) throw new Error('Mail unavailable'); state.email.push({ email, link }); }, appUrl: 'http://localhost:5190' });
  return { state, service, failEmail() { failEmail = true; }, recoverEmail() { failEmail = false; }, failDB() { failDB = true; } };
}
const admin = { id: 'internal-admin', role: 'leadership', aal: 'aal1' };
const details = { name: 'Cedar Kitchen', owner_name: 'Asha Rao', owner_email: 'asha@example.com' };
test('business invitation creates pending membership, sends password-free link and exposes no secret', async () => {
  const f = setup(); const result = await f.service.invite(admin, details);
  assert.equal(result.vendor.name, 'Cedar Kitchen'); assert.equal(result.membership.status, 'pending');
  assert.equal(f.state.email.length, 1); assert.match(f.state.email[0].link, /vendor\/accept#token_hash=opaque-proof/);
  assert.equal(JSON.stringify(result).includes('opaque-proof'), false); assert.equal('password' in result, false);
});
test('employee or existing vendor identity conflicts cannot silently change roles', async () => {
  const f = setup(); f.state.users.push({ id: 'employee', email: 'asha@example.com', app_metadata: { role: 'staff' } });
  await assert.rejects(f.service.invite(admin, details), e => e.code === 'IDENTITY_CONFLICT'); assert.equal(f.state.businesses.length, 0);
});
test('non-admin roles cannot invite or list businesses; admin requires MFA', async () => {
  const f = setup();
  for (const role of ['vendor', 'finance', 'office_boy', 'facility_manager', 'staff']) await assert.rejects(f.service.invite({ id: 'x', role }, details), e => e.status === 403);
  await assert.rejects(f.service.list({ id: 'x', role: 'admin', aal: 'aal1' }), e => e.status === 403);
});
test('owner cannot log in before acceptance; confirmed owner gets only own business context', async () => {
  const f = setup(); await f.service.invite(admin, details);
  await assert.rejects(f.service.login({ identifier: details.owner_email, password: 'NotAccepted1!' }), e => e.status === 401);
  await f.service.accept({ token_hash: 'opaque-proof', password: 'OwnerPassword1!' });
  const result = await f.service.login({ identifier: details.owner_email, password: 'OwnerPassword1!' });
  assert.equal(result.data.membership.role, 'owner'); assert.equal(result.data.vendor.id, 'business-a');
  assert.equal(result.access_token, 'owner-jwt');
  assert.equal(JSON.stringify(result).includes('OwnerPassword1!'), false);
});
test('inactive businesses and missing/revoked native sessions deny owner access', async () => {
  const f = setup(); await f.service.invite(admin, details); await f.service.accept({ token_hash: 'opaque-proof', password: 'OwnerPassword1!' });
  await f.service.login({ identifier: details.owner_email, password: 'OwnerPassword1!' });
  await assert.rejects(f.service.me({ id: 'owner-a', role: 'vendor' }, 'unknown'), e => e.status === 403);
  f.state.businesses[0].status = 'inactive';
  await assert.rejects(f.service.me({ id: 'owner-a', role: 'vendor' }, 'session-a'), e => e.status === 403);
});
test('email failure preserves recoverable pending business; resend reuses identity', async () => {
  const f = setup(); f.failEmail(); const result = await f.service.invite(admin, details);
  assert.equal(result.membership.invitation_status, 'delivery_failed'); assert.equal(f.state.users.length, 1);
  f.recoverEmail(); await f.service.resend(admin, 'business-a'); assert.equal(f.state.users.length, 1); assert.equal(f.state.email.length, 1);
});
test('business setup failure compensates only newly created Auth user', async () => {
  const f = setup(); f.failDB(); await assert.rejects(f.service.invite(admin, details), /DB unavailable/); assert.equal(f.state.createdCount, 1); assert.equal(f.state.deletedCount, 1); assert.equal(f.state.users.length, 0);
});
test('acceptance cannot reactivate accepted or foreign invitations, rejects weak password and phone staff login', async () => {
  const f = setup(); await f.service.invite(admin, details);
  await assert.rejects(f.service.accept({ token_hash: 'wrong', password: 'OwnerPassword1!' }), e => e.status === 400);
  await assert.rejects(f.service.accept({ token_hash: 'opaque-proof', password: 'short' }), e => e.status === 400);
  await f.service.accept({ token_hash: 'opaque-proof', password: 'OwnerPassword1!' });
  await assert.rejects(f.service.accept({ token_hash: 'opaque-proof', password: 'OwnerPassword2!' }), e => e.status === 409);
  await assert.rejects(f.service.login({ identifier: '+12025550101', password: 'PhonePassword1!' }), e => e.status === 400);
});
test('concurrent invitation acceptance has one password setter and one winner', async () => {
  const f = setup(); await f.service.invite(admin, details);
  const outcomes = await Promise.allSettled([
    f.service.accept({ token_hash: 'opaque-proof', password: 'WinnerPassword1!' }),
    f.service.accept({ token_hash: 'opaque-proof', password: 'RacingPassword2!' }),
  ]);
  assert.equal(outcomes.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(outcomes.filter(r => r.status === 'rejected' && r.reason.code === 'ACCEPTANCE_IN_PROGRESS').length, 1);
  assert.equal(f.state.users[0].password, 'WinnerPassword1!');
});

test('invitation session is revoked before native password update can invalidate its bearer', async () => {
  const f=setup();await f.service.invite(admin,details);await f.service.accept({token_hash:'opaque-proof',password:'OwnerPassword1!'});
  assert.deepEqual(f.state.authEvents,['revoke-invitation','password-update']);
});
