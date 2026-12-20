import { z } from 'zod';
import { vendorError } from './service.js';

export function createVendorOwnerRpcRepository(client) {
  async function rpc(name, args) {
    const { data, error } = await client.rpc(name, args);
    if (error?.code === '42501') throw vendorError(403, 'FORBIDDEN', 'Vendor access is no longer approved.');
    if (error) throw error;
    return data;
  }

  const acceptance = (user, claim, action) => rpc('vendor_owner_accept', {
    p_user: user, p_claim: claim, p_action: action,
  });
  const session = (user, action, sessionId = null, generation = null) => rpc('vendor_owner_session', {
    p_user: user, p_session: sessionId, p_generation: generation, p_action: action,
  });

  return {
    policyEnabled: async () => true,
    recoveryStatus: async () => ({ enabled: false }),
    listBusinesses: () => rpc('vendor_business_directory'),
    createBusiness: ({ actorId, userId, name, ownerName, email }) => rpc('vendor_owner_invite', {
      p_actor: actorId, p_user: userId, p_name: name, p_owner_name: ownerName, p_email: email,
    }),
    markInvitation: (id, status) => rpc('vendor_owner_delivery', { p_membership: id, p_status: status }),
    pendingOwner: (user) => rpc('vendor_owner_pending', { p_user: user, p_vendor: null }),
    invitationForBusiness: (vendor) => rpc('vendor_owner_pending', { p_user: null, p_vendor: vendor }),
    claimAcceptance: (user, claim) => acceptance(user, claim, 'claim'),
    releaseAcceptance: (user, claim) => acceptance(user, claim, 'release'),
    activate: (user, claim) => acceptance(user, claim, 'activate'),
    loginTicket: (user) => session(user, 'ticket'),
    admitSession: (user, id, generation) => session(user, 'admit', id, generation),
    ownerContext: (user, id) => id ? session(user, 'context', id) : null,
    revokeSession: (user, id) => session(user, 'revoke', id),
  };
}

const publishedRange = z.object({
  from: z.string().date(),
  to: z.string().date(),
}).refine(({ from, to }) => from <= to && Date.parse(to) - Date.parse(from) <= 30 * 86400000);

export function createVendorOwnerPublishedCounts(client, ownerService) {
  async function read(actor, session, { from = null, to = null, service = null }) {
    await ownerService.me(actor, session);
    const { data, error } = await client.rpc('vendor_owner_published_counts', {
      p_user: actor.id, p_session: session, p_from: from, p_to: to, p_service: service,
    });
    if (error?.code === '42501') throw vendorError(403, 'FORBIDDEN', 'Vendor access is no longer approved.');
    if (error) throw error;
    return data;
  }
  return {
    list(actor, session, query) {
      const date = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      const range = publishedRange.safeParse({ from: query.from ?? date, to: query.to ?? query.from ?? date });
      if (!range.success) throw vendorError(400, 'INVALID_INPUT', 'Choose a date range of up to 31 days.');
      return read(actor, session, range.data);
    },
    async detail(actor, session, service) {
      if (!z.string().uuid().safeParse(service).success) throw vendorError(400, 'INVALID_INPUT', 'Invalid service ID.');
      const [result] = await read(actor, session, { service });
      if (!result) throw vendorError(404, 'NOT_FOUND', 'Service not found.');
      return { ...result, fulfilment_enabled: false };
    },
  };
}
