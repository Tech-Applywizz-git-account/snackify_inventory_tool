import { vendorError } from './service.js';
export function createStaffAssignmentRepository(db) {
  async function call(name, args) {
    const { data, error } = await db.rpc(name, args);
    if (error) {
      const message = String(error.message || '');
      const codes = {
        FORBIDDEN: 403,
        NOT_FOUND: 404,
        FEATURE_DISABLED: 404,
        INVALID_INPUT: 400,
        STALE_VERSION: 409,
        IDEMPOTENCY_CONFLICT: 409,
        STAFF_HELD: 409,
        SERVICE_UNPUBLISHED: 409,
      };
      const code = Object.keys(codes).find((c) => message.startsWith(c + ':'));
      if (code) throw vendorError(codes[code], code, message.slice(code.length + 1).trim());
      throw error;
    }
    return data;
  }
  return {
    serviceStaff: (actor, sid, service, query) =>
      call('vendor_service_staff_read', {
        p_actor: actor,
        p_session: sid,
        p_service: service,
        p_list: query.list,
        p_limit: query.limit,
        p_cursor: query.cursor || null,
      }),
    read: (actor, sid, staff, range) =>
      call('vendor_staff_assignment_read', {
        p_actor: actor,
        p_session: sid,
        p_staff: staff,
        p_from: range.from,
        p_to: range.to,
      }),
    command: (actor, sid, staff, service, kind, body, key) =>
      call('vendor_staff_assignment_command', {
        p_actor: actor,
        p_session: sid,
        p_staff: staff,
        p_service: service,
        p_kind: kind,
        p_input: body,
        p_key: key,
      }),
    assigned: (actor, sid, range) =>
      call('vendor_staff_assigned_services', {
        p_actor: actor,
        p_session: sid,
        p_from: range.from,
        p_to: range.to,
      }),
    scope: (actor, sid, service) =>
      call('vendor_assert_scan_scope', { p_actor: actor, p_session: sid, p_service: service }),
    reversal: (actor, sid, service, recordedActor) =>
      call('vendor_assert_scan_reversal', {
        p_actor: actor,
        p_session: sid,
        p_service: service,
        p_recorded_actor: recordedActor,
      }),
  };
}
