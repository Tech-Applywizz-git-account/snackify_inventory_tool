import { vendorError } from './service.js';
export function createMealScanRepository(db) {
  async function call(name, args) {
    const { data, error } = await db.rpc(name, args);
    if (error) {
      const codes = {
        FORBIDDEN: 403,
        NOT_FOUND: 404,
        FEATURE_DISABLED: 404,
        INVALID_INPUT: 400,
        STALE_VERSION: 409,
        IDEMPOTENCY_CONFLICT: 409,
        SCAN_WINDOW_CLOSED: 409,
        CHECKIN_REQUIRED:409, CHECKIN_WINDOW_CLOSED:409, CHECKIN_SCOPE_CHANGED:409,
        SCAN_MAPPING_REQUIRED: 409,
        CONFIGURATION_INCOMPLETE: 422,
        SERVICE_UNPUBLISHED: 409,
      };
      const message = String(error.message || '');
      const code = Object.keys(codes).find((c) => message.startsWith(c + ':'));
      if (code) throw vendorError(codes[code], code, message.slice(code.length + 1).trim());
      throw error;
    }
    return data;
  }
  return {
    scan: (actor, sid, service, booking, date, revision, side, key) =>
      call('vendor_meal_scan', {
        p_actor: actor,
        p_session: sid,
        p_service: service,
        p_booking: booking,
        p_date: date,
        p_revision: revision,
        p_side: side,
        p_key: key,
      }),
    reverse: (actor, sid, scan, body, key, side) =>
      call('vendor_meal_scan_reverse', {
        p_actor: actor,
        p_session: sid,
        p_scan: scan,
        p_version: body.expected_state_version,
        p_reason: body.reason,
        p_key: key,
        p_side: side,
      }),
    services: (actor, sid, range, side) =>
      call('vendor_meal_scan_services', {
        p_actor: actor,
        p_session: sid,
        p_from: range.from,
        p_to: range.to,
        p_side: side,
      }),
    legacyTarget: (actor, sid, booking, date) =>
      call('vendor_scan_legacy_target', {
        p_actor: actor,
        p_session: sid,
        p_booking: booking,
        p_date: date,
      }),
    officeRoster:(actor,sid,service,input)=>call('vendor_office_meal_roster',{p_actor:actor,p_session:sid,p_service:service,p_input:input}),
    read: (actor, sid, service, side) =>
      call('vendor_meal_scan_read', {
        p_actor: actor,
        p_session: sid,
        p_service: service,
        p_side: side,
      }),
  };
}
