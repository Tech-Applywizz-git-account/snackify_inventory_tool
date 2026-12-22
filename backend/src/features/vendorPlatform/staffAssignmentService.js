import { z } from 'zod';
import { vendorError } from './service.js';
import { validMealDate } from '../../lib/mealMenu.js';
const uuid = z.string().uuid(),
  key = z.string().min(8).max(100),
  reason = z.string().trim().min(3).max(500),
  version = z.number().int().nonnegative();
function parse(schema, value) {
  const r = schema.safeParse(value);
  if (!r.success)
    throw vendorError(
      400,
      'INVALID_INPUT',
      'Review dates, permissions, reason and current version.'
    );
  return r.data;
}
const dates = z
  .object({ from: z.string().refine(validMealDate), to: z.string().refine(validMealDate) })
  .strict()
  .refine((r) => r.to >= r.from && (Date.parse(r.to) - Date.parse(r.from)) / 86400000 <= 61);
export function createStaffAssignmentService({ repo, config = {} }) {
  function gate(a, s) {
    if (!config.enabled)
      throw vendorError(404, 'FEATURE_DISABLED', 'Service assignments are not enabled.');
    parse(uuid, a?.id);
    parse(uuid, s);
  }
  return {
    async serviceStaff(a, s, id, query = {}) {
      gate(a, s);
      if (a.role !== 'vendor') throw vendorError(403, 'FORBIDDEN', 'Vendor owner access required.');
      const input = parse(
        z
          .object({
            list: z.enum(['assigned', 'available']).default('assigned'),
            limit: z
              .union([z.number(), z.string().regex(/^\d+$/)])
              .pipe(z.coerce.number().int().min(1).max(50))
              .default(25),
            cursor: uuid.optional(),
          })
          .strict(),
        query
      );
      return repo.serviceStaff(a.id, s, parse(uuid, id), input);
    },
    async permissions(a, s, id, range) {
      gate(a, s);
      return repo.read(a.id, s, parse(uuid, id), parse(dates, range));
    },
    async setPermissions(a, s, id, body, k) {
      gate(a, s);
      const input = parse(
        z
          .object({
            expected_version: version,
            scan_meals: z.boolean(),
            reverse_own_scans: z.boolean(),
            reason,
          })
          .strict()
          .refine((v) => !v.reverse_own_scans || v.scan_meals),
        body
      );
      return repo.command(a.id, s, parse(uuid, id), null, 'permissions', input, parse(key, k));
    },
    async assignService(a, s, id, service, body, k) {
      gate(a, s);
      const input = parse(
        z.object({ expected_version: version, active: z.boolean(), reason }).strict(),
        body
      );
      return repo.command(
        a.id,
        s,
        parse(uuid, id),
        parse(uuid, service),
        'assignment',
        input,
        parse(key, k)
      );
    },
    async assignedServices(a, s, range) {
      gate(a, s);
      return repo.assigned(a.id, s, parse(dates, range));
    },
  };
}
