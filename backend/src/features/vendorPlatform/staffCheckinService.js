import { z } from 'zod';
import { createHash } from 'node:crypto';
import { vendorError } from './service.js';
import { normalizeCheckinPhoto } from './staffCheckinImage.js';
const uuid = z.string().uuid();
function parse(schema, v) {
  const r = schema.safeParse(v);
  if (!r.success)
    throw vendorError(400, 'INVALID_INPUT', 'Review the service, request key or photo list.');
  return r.data;
}
export function createStaffCheckinService({
  repo,
  storage,
  image = normalizeCheckinPhoto,
  config = {},
}) {
  function gate(a, s, id) {
    if (!config.enabled)
      throw vendorError(404, 'FEATURE_DISABLED', 'Staff photo check-in is not enabled.');
    parse(uuid, a?.id);
    parse(uuid, s);
    parse(uuid, id);
  }
  return {
    async status(a, s, id) {
      gate(a, s, id);
      return repo.status(a.id, s, id);
    },
    async checkIn(a, s, id, file, key) {
      gate(a, s, id);
      parse(z.string().min(8).max(100), key);
      const status = await repo.status(a.id, s, id);
      if (!status.required)
        throw vendorError(403, 'FORBIDDEN', 'Only assigned staff can check in.');
      const photo = await image(file);
      const r = await repo.reserve(a.id, s, id, key, photo);
      if (r.status === 'checked_in') return r;
      // No database transaction is held over Storage I/O. Failed uploads remain locked
      // pending and are reclaimed after their bounded reservation lease.
      await storage.upload(r.object_path, photo.buffer);
      return repo.finalize(a.id, s, id, r);
    },
    async ownerList(a, s, id, query = {}) {
      gate(a, s, id);
      const q = parse(
        z
          .object({
            limit: z.coerce.number().int().min(1).max(50).default(25),
            cursor: uuid.optional(),
          })
          .strict(),
        query
      );
      return repo.ownerList(a.id, s, id, q);
    },
    async photo(a, s, id) {
      gate(a, s, id);
      const access = await repo.photoAccess(a.id, s, id);
      const bytes = await storage.download(access.object_path);
      await repo.photoAccess(a.id, s, id);
      if (
        bytes.length !== access.byte_size ||
        createHash('sha256').update(bytes).digest('hex') !== access.fingerprint
      )
        throw vendorError(503, 'PHOTO_UNAVAILABLE', 'Photo is unavailable.');
      return bytes;
    },
  };
}
