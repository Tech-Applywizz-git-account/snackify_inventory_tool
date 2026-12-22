function data(result) {
  if (result.error) throw result.error;
  return result.data;
}
export function createVendorRepository(db) {
  const ownerSelect =
    'id,profile_id,vendor_id,role,status,invitation_status,profiles!vendor_memberships_profile_id_fkey(full_name,email)';
  const flatten = (row) =>
    row && {
      ...row,
      email: row.profiles?.email,
      owner_name: row.profiles?.full_name,
      profiles: undefined,
    };
  return {
    async policyEnabled(){return data(await db.rpc('vendor_session_policy',{}));},
    async loginTicket(id){return data(await db.rpc('vendor_login_ticket',{p_owner_id:id}));},
    async admitSession(id,sid,generation){return data(await db.rpc('vendor_admit_session',{p_owner_id:id,p_session_id:sid,p_generation:generation}));},
    async revokeSession(id,sid){return data(await db.rpc('vendor_revoke_session',{p_owner_id:id,p_session_id:sid}));},
    async recoveryStatus(actor,vendor){return data(await db.rpc('vendor_recovery_admin_status',{p_actor:actor,p_vendor:vendor}));},
    async restartRecovery(actor,vendor,reason){return data(await db.rpc('vendor_restart_owner_recovery',{p_actor:actor,p_vendor:vendor,p_reason:reason}));},
    async recoverableOwner(id) {
      return data(await db.rpc('vendor_recoverable_owner',{p_owner_id:id}));
    },
    async recoveryPending(id) {
      return data(await db.rpc('vendor_recovery_pending',{p_owner_id:id}));
    },
    async beginRecovery(id,operation) {
      const result=await db.rpc('vendor_begin_owner_recovery',{p_owner_id:id,p_operation_id:operation});
      if(result.error?.message?.includes('RECOVERY_IN_PROGRESS')) throw Object.assign(new Error('Recovery needs administrator repair.'),{status:409,code:'RECOVERY_IN_PROGRESS'});
      return data(result);
    },
    async completeRecovery(id,operation) {
      return data(await db.rpc('vendor_complete_owner_recovery',{p_owner_id:id,p_operation_id:operation}));
    },
    async createBusiness(p) {
      return data(
        await db.rpc('vendor_create_business', {
          p_owner_id: p.userId,
          p_name: p.name,
          p_owner_name: p.ownerName,
          p_email: p.email,
          p_actor_id: p.actorId,
        })
      );
    },
    async listBusinesses() {
      const vendors = data(
        await db
          .from('vendors')
          .select('id,name,status,created_at')
          .order('created_at', { ascending: false })
          .limit(200)
      );
      if (!vendors.length) return [];
      const owners = data(
        await db
          .from('vendor_memberships')
          .select(ownerSelect)
          .eq('role', 'owner')
          .in(
            'vendor_id',
            vendors.map((v) => v.id)
          )
      );
      return vendors.map((v) => ({
        ...v,
        owner: flatten(owners.find((m) => m.vendor_id === v.id && m.status !== 'inactive')),
      }));
    },
    async pendingOwner(id) {
      return flatten(
        data(
          await db
            .from('vendor_memberships')
            .select(ownerSelect)
            .eq('profile_id', id)
            .eq('role', 'owner')
            .eq('status', 'pending')
            .maybeSingle()
        )
      );
    },
    async invitationForBusiness(id) {
      return flatten(
        data(
          await db
            .from('vendor_memberships')
            .select(ownerSelect)
            .eq('vendor_id', id)
            .eq('role', 'owner')
            .eq('status', 'pending')
            .maybeSingle()
        )
      );
    },
    async markInvitation(id, status) {
      data(
        await db
          .from('vendor_memberships')
          .update({
            invitation_status: status,
            invitation_sent_at: status === 'sent' ? new Date().toISOString() : null,
          })
          .eq('id', id)
          .eq('status', 'pending')
      );
    },
    async claimAcceptance(id, nonce) {
      return data(await db.rpc('vendor_claim_acceptance', { p_owner_id: id, p_nonce: nonce }));
    },
    async releaseAcceptance(id, nonce) {
      data(await db.rpc('vendor_release_acceptance', { p_owner_id: id, p_nonce: nonce }));
    },
    async activate(id, nonce) {
      data(await db.rpc('vendor_activate_owner', { p_owner_id: id, p_nonce: nonce }));
    },
    async ownerContext(id, sessionId) {
      if (!sessionId) return null;
      return data(
        await db.rpc('vendor_owner_context', { p_owner_id: id, p_session_id: sessionId })
      );
    },
  };
}
