import { vendorError } from './service.js';
export function createStaffCheckinRepository(db) {
  async function call(name, args) {
    const { data, error } = await db.rpc('vendor_staff_checkin_' + name, args);
    if (error) {
      const message = String(error.message || '');
      const codes = {
        FORBIDDEN: 403,
        NOT_FOUND: 404,
        FEATURE_DISABLED: 404,
        INVALID_INPUT: 400,
        INVALID_SESSION: 401,
        CHECKIN_WINDOW_CLOSED: 409,
        CHECKIN_REQUIRED: 409,
        CHECKIN_PENDING: 409,
        CHECKIN_SCOPE_CHANGED: 409,
        CHECKIN_UPLOAD_EXPIRED: 409,
        IDEMPOTENCY_CONFLICT: 409,
        PHOTO_EXPIRED: 410,
      };
      const code = Object.keys(codes).find((c) => message.startsWith(c + ':'));
      if (code) throw vendorError(codes[code], code, message.slice(code.length + 1).trim());
      throw error;
    }
    return data;
  }
  const scope = (a, s, id) => ({ p_actor: a, p_session: s, p_service: id });
  return {
    status: (a, s, id) => call('status', scope(a, s, id)),
    reserve: (a, s, id, k, photo) =>
      call('reserve', {
        ...scope(a, s, id),
        p_key: k,
        p_hash: photo.fingerprint,
        p_bytes: photo.buffer.length,
        p_width: photo.width,
        p_height: photo.height,
      }),
    finalize: (a, s, id, r) =>
      call('finalize', { ...scope(a, s, id), p_upload: r.upload_id, p_lease: r.lease_id }),
    ownerList: (a, s, id, q) =>
      call('owner_list', { ...scope(a, s, id), p_limit: q.limit, p_cursor: q.cursor || null }),
    photoAccess: (a, s, id) => call('photo_access', { p_actor: a, p_session: s, p_id: id }),
    cleanupClaim: (limit) => call('cleanup_claim', { p_limit: limit }),
    cleanupFinish: (id, token) => call('cleanup_finish', { p_upload: id, p_token: token }),
  };
}
