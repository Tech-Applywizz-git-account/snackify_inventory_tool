import { vendorError } from './service.js';
export function createAllocationRepository(db) {
  async function call(name, params) {
    const { data, error } = await db.rpc(name, params);
    if (error) {
      const text = String(error.message || '');
      const codes = {
        NOTIFICATION_IN_PROGRESS: 409,
        STALE_VERSION: 409,
        TRANSITION_CONFLICT: 409,
        CONFIGURATION_INCOMPLETE: 422,
        NOT_FOUND: 404,
        FORBIDDEN: 403,
        IDEMPOTENCY_CONFLICT: 409,
        RESPONSE_CONFLICT: 409,
        DEADLINE_PASSED: 409,
        BOOKINGS_CHANGED: 409,
        SCHEDULE_OVERLAP: 409,
        INVALID_INPUT: 400,
      };
      const code = Object.keys(codes).find((c) => text.startsWith(c));
      if (code)
        throw vendorError(codes[code], code, text.split(':').slice(1).join(':').trim() || code);
      throw error;
    }
    return data;
  }
  return {
    confirmDelivery: (actor,sessionId,id,input,key) => call('vendor_service_delivery',{p_actor:actor,p_session_id:sessionId,p_id:id,p_input:input,p_key:key}),
    weekly: (id) => call('vendor_weekly_list', { p_actor: id }),
    saveSchedule: (id, input) => call('vendor_weekly_save', { p_actor: id, p_input: input }),
    scheduleLifecycle: (actor, id, input, key) => call('vendor_weekly_lifecycle', { p_actor: actor, p_id: id, p_input: input, p_key: key }),
    materialize: (id, input) => call('vendor_materialize_service', { p_actor: id, p_input: input }),
    services: (vendor, range) =>
      call('vendor_services_list', { p_vendor: vendor, p_from: range.from, p_to: range.to }),
    service: (id) => call('vendor_service_document', { p_id: id }),
    preview: (actor, id) => call('vendor_service_preview', { p_actor: actor, p_id: id }),
    publish: (actor, id, input, key, now) =>
      call('vendor_service_publish', {
        p_actor: actor,
        p_id: id,
        p_input: input,
        p_key: key,
        p_now: now,
      }),
    fulfil: (actor, sessionId, vendor, id, input, key) =>
      call('vendor_service_fulfil', {p_actor: actor, p_session_id: sessionId, p_vendor: vendor, p_id: id, p_input: input, p_key: key}),
    respond: (actor, vendor, id, input, key, now, sessionId) =>
      call('vendor_service_respond', {
        ...(sessionId ? {p_session_id:sessionId} : {}),
        p_actor: actor,
        p_vendor: vendor,
        p_id: id,
        p_input: input,
        p_key: key,
        p_now: now,
      }),
  };
}
