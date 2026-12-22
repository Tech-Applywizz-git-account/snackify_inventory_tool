import { randomUUID } from 'node:crypto';
import { z } from 'zod';

export function vendorError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}
const inviteSchema = z.object({
  name: z.string().trim().min(2).max(120),
  owner_name: z.string().trim().min(2).max(100),
  owner_email: z
    .string()
    .trim()
    .email()
    .max(254)
    .transform((v) => v.toLowerCase()),
});
function parse(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success)
    throw vendorError(400, 'INVALID_INPUT', 'Please check the supplied details.');
  return result.data;
}
export function requireVendorAdmin(actor) {
  if (
    !actor ||
    !['admin', 'leadership'].includes(actor.role) ||
    (actor.role === 'admin' && actor.aal !== 'aal2')
  )
    throw vendorError(403, 'FORBIDDEN', 'Administrator access is required.');
}

export function createVendorPlatformService({ repo, native, sendInvitation, sendRecovery, appUrl, sessionGuardEnabled = false, recoveryEnabled = false }) {
  async function requireSessionPolicy(){
    if(sessionGuardEnabled && !await repo.policyEnabled())throw vendorError(503,'SESSION_GUARD_NOT_ENABLED','Vendor session security is not configured.');
  }
  async function deliver(membership) {
    try {
      const proof = await native.generateInvitation(membership.email);
      const link = new URL('/vendor/accept', appUrl);
      link.hash = new URLSearchParams({ token_hash: proof.token_hash }).toString();
      await sendInvitation(membership.email, link.toString());
      await repo.markInvitation(membership.id, 'sent');
      return { ...membership, invitation_status: 'sent' };
    } catch {
      await repo.markInvitation(membership.id, 'delivery_failed');
      return { ...membership, invitation_status: 'delivery_failed' };
    }
  }
  return {
    async forgotPassword(body) {
      if(!recoveryEnabled || !sessionGuardEnabled) throw vendorError(404,'FEATURE_DISABLED','Owner recovery is not enabled.');
      await requireSessionPolicy();
      const {email} = parse(z.object({email:z.string().trim().email().max(254).transform(v=>v.toLowerCase())}),body);
      // Uniform response even when lookup, provider or delivery fails.
      try {
        const user = await native.findByEmail(email);
        if(user?.app_metadata?.vendor_platform === true && user.app_metadata.role === 'vendor' &&
          await repo.recoverableOwner(user.id) && !await repo.recoveryPending(user.id)) {
          const proof = await native.generateInvitation(email);
          const link = new URL('/vendor/recover',appUrl);
          link.hash = new URLSearchParams({token_hash:proof.token_hash}).toString();
          await sendRecovery(email,link.toString());
        }
      } catch { /* No identity disclosure or secrets in logs. */ }
      return {accepted:true};
    },
    async resetPassword(body) {
      if(!recoveryEnabled || !sessionGuardEnabled) throw vendorError(404,'FEATURE_DISABLED','Owner recovery is not enabled.');
      await requireSessionPolicy();
      const input=parse(z.object({token_hash:z.string().min(8).max(512),password:z.string().min(12).max(128)}),body);
      let proof;
      try { proof=await native.verifyRecovery(input.token_hash); }
      catch { throw vendorError(400,'INVALID_RECOVERY','This recovery link is invalid or expired. Request a new one.'); }
      if(proof.user?.app_metadata?.vendor_platform !== true || proof.user.app_metadata.role !== 'vendor' || !await repo.recoverableOwner(proof.user.id)) {
        await native.revokeLoginSession(proof.access_token).catch(()=>{});
        throw vendorError(400,'INVALID_RECOVERY','This recovery link is not available for this account.');
      }
      const operation=randomUUID();
      try { await repo.beginRecovery(proof.user.id,operation,proof.generation); }
      catch (error) {
        await native.revokeLoginSession(proof.access_token).catch(()=>{});
        throw error;
      }
      // Pending lock intentionally remains on ANY failure: no automatic role/reactivation or retry takeover.
      await native.revokeInvitationSession(proof.access_token);
      await native.setPassword(proof.user.id,input.password,operation);
      await repo.completeRecovery(proof.user.id,operation);
      return {accepted:true};
    },
    async list(actor) {
      requireVendorAdmin(actor);
      return repo.listBusinesses();
    },
    async invite(actor, body) {
      requireVendorAdmin(actor);
      const input = parse(inviteSchema, body);
      if (await native.findByEmail(input.owner_email))
        throw vendorError(
          409,
          'IDENTITY_CONFLICT',
          'An account already uses this email. Ask an administrator to resolve it; no role was changed.'
        );
      if (native.createOwnerBusiness) {
        const created = await native.createOwnerBusiness({
          name: input.name, ownerName: input.owner_name, email: input.owner_email, actorId: actor.id,
        });
        return { vendor: created.vendor, membership: await deliver(created.membership) };
      }
      const user = await native.createOwner(input.owner_email, input.owner_name);
      let created;
      try {
        created = await repo.createBusiness({
          userId: user.id,
          name: input.name,
          ownerName: input.owner_name,
          email: input.owner_email,
          actorId: actor.id,
        });
      } catch (error) {
        try {
          await native.deleteUser(user.id);
        } catch {
          throw vendorError(
            503,
            'ONBOARDING_REPAIR_REQUIRED',
            'Account setup needs administrator repair. Do not create another invitation.'
          );
        }
        throw error;
      }
      return { vendor: created.vendor, membership: await deliver(created.membership) };
    },
    async resend(actor, vendorId) {
      requireVendorAdmin(actor);
      const membership = await repo.invitationForBusiness(vendorId);
      if (!membership) throw vendorError(404, 'NOT_FOUND', 'No pending invitation found.');
      return { membership: await deliver(membership) };
    },
    async accept(body) {
      const input = parse(
        z.object({ token_hash: z.string().min(8).max(512), password: z.string().min(12).max(128) }),
        body
      );
      if (native.acceptOwnerInvitation) return native.acceptOwnerInvitation(input.token_hash, input.password);
      let proof;
      try {
        proof = await native.verifyInvitation(input.token_hash);
      } catch {
        throw vendorError(
          400,
          'INVALID_INVITATION',
          'This invitation is invalid or expired. Ask your administrator to resend it.'
        );
      }
      if (proof.user?.app_metadata?.vendor_platform !== true)
        throw vendorError(400, 'INVALID_INVITATION', 'This invitation is not for Vendor access.');
      const pending = await repo.pendingOwner(proof.user.id);
      if (!pending)
        throw vendorError(
          409,
          'INVITATION_NOT_PENDING',
          'This invitation is no longer pending. Sign in or ask your administrator for help.'
        );
      const claim = randomUUID();
      if (!(await repo.claimAcceptance(proof.user.id, claim)))
        throw vendorError(
          409,
          'ACCEPTANCE_IN_PROGRESS',
          'Invitation acceptance is already in progress. Please wait before retrying.'
        );
      try {
        // Revoke while the bearer is still valid: native password updates may delete sessions.
        await native.revokeInvitationSession(proof.access_token);
        await native.setPassword(proof.user.id, input.password);
        await repo.activate(proof.user.id, claim);
      } catch (error) {
        await repo.releaseAcceptance(proof.user.id, claim);
        throw error;
      }
      return { accepted: true };
    },
    async login(body) {
      const input = parse(
        z.object({
          identifier: z
            .string()
            .trim()
            .email()
            .transform((v) => v.toLowerCase()),
          password: z.string().min(1).max(128),
        }),
        body
      );
      let session;
      let candidate, ticket;
      try {
        if(sessionGuardEnabled){
          candidate=await native.findByEmail(input.identifier);
          if(candidate?.app_metadata?.vendor_platform!==true)throw new Error('Not an owner');
          ticket=await repo.loginTicket(candidate.id);
        }
        session = await native.login(input.identifier, input.password);
        if (session.user?.app_metadata?.vendor_platform !== true)
          throw new Error('Not a platform owner');
        if(sessionGuardEnabled){
          if(session.user.id!==candidate.id)throw new Error('Identity changed');
          await repo.admitSession(session.user.id,session.session_id,ticket);
        }
        const context = await repo.ownerContext(session.user.id, session.session_id);
        if (!context) throw new Error('Inactive or missing owner context');
        return {
          access_token: session.access_token,
          refresh_token: session.refresh_token,
          user: { id: session.user.id, email: session.user.email,
            app_metadata: { role: 'vendor', vendor_platform: true },
            user_metadata: { full_name: context.profile?.name } },
          data: context,
        };
      } catch {
        if(sessionGuardEnabled && session?.session_id)await repo.revokeSession(session.user.id,session.session_id).catch(()=>{});
        if (session?.access_token)
          await native.revokeLoginSession(session.access_token).catch(() => {});
        throw vendorError(
          401,
          'INVALID_CREDENTIALS',
          'Unable to sign in. Check your credentials and invitation status.'
        );
      }
    },
    async logout(actor, sessionId) {
      if(actor?.role!=='vendor')throw vendorError(403,'FORBIDDEN','Vendor access required.');
      if(sessionGuardEnabled)await repo.revokeSession(actor.id,sessionId);
      return {signed_out:true};
    },
    async recoveryStatus(actor,vendorId){
      requireVendorAdmin(actor);
      if(!sessionGuardEnabled || !await repo.policyEnabled())return {enabled:false};
      return {enabled:true,can_restart:recoveryEnabled,...await repo.recoveryStatus(actor.id,parse(z.string().uuid(),vendorId))};
    },
    async restartRecovery(actor,vendorId,body){
      requireVendorAdmin(actor);
      if(!sessionGuardEnabled || !recoveryEnabled)throw vendorError(404,'FEATURE_DISABLED','Recovery is not enabled.');
      await requireSessionPolicy();
      const input=parse(z.object({reason:z.string().trim().min(3).max(500),identity_verified:z.literal(true)}),body);
      await repo.restartRecovery(actor.id,parse(z.string().uuid(),vendorId),input.reason);
      return {restarted:true};
    },
    async me(actor, sessionId) {
      await requireSessionPolicy();
      if (actor?.role !== 'vendor')
        throw vendorError(403, 'FORBIDDEN', 'Vendor owner access is required.');
      const context = await repo.ownerContext(actor.id, sessionId);
      if (!context)
        throw vendorError(
          403,
          'VENDOR_ACCESS_DENIED',
          'Your vendor membership or session is not active. Contact your administrator.'
        );
      return context;
    },
  };
}
