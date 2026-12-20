import { z } from 'zod';
import { vendorError } from './service.js';
import { isMealDate, verifyMealQrToken } from '../mealCheckin/service.js';
const uuid = z.string().uuid(),
  key = z.string().min(8).max(100);
function parse(schema, value) {
  const r = schema.safeParse(value);
  if (!r.success)
    throw vendorError(400, 'INVALID_INPUT', 'Review the service, token and current version.');
  return r.data;
}
export function createMealScanService({ repo, config = {} }) {
  function gate(a, s, side) {
    if (!config.enabled)
      throw vendorError(404, 'FEATURE_DISABLED', 'Meal scanning is not enabled.');
    if (!s) throw vendorError(401, 'INVALID_SESSION', 'Sign in again.');
    parse(uuid, a?.id);
    parse(uuid, s);
    if (side === 'office' && !(a.role === 'leadership' || a.aal === 'aal2'))
      throw vendorError(403, 'MFA_REQUIRED', 'Complete office verification.');
    if (!['office', 'vendor'].includes(side))
      throw vendorError(403, 'FORBIDDEN', 'Invalid scanner.');
  }
  return {
    async scan(a, s, service, body, k, side) {
      gate(a, s, side);
      const b = parse(
        z.object({ token: z.string().min(1).max(1024), expected_revision_id: uuid }).strict(),
        body
      );
      if (!config.secret || config.secret.length < 32)
        throw vendorError(422, 'CONFIGURATION_INCOMPLETE', 'Meal token signing is not configured.');
      const token = verifyMealQrToken(b.token, config.secret);
      if (!token) throw vendorError(400, 'INVALID_TOKEN', 'This meal token is invalid.');
      return repo.scan(
        a.id,
        s,
        parse(uuid, service),
        token.bookingId,
        token.mealDate,
        b.expected_revision_id,
        side,
        parse(key, k)
      );
    },
    async reverse(a, s, scan, body, k, side) {
      gate(a, s, side);
      return repo.reverse(
        a.id,
        s,
        parse(uuid, scan),
        parse(
          z
            .object({
              expected_state_version: z.number().int().positive(),
              reason: z.string().trim().min(3).max(500),
            })
            .strict(),
          body
        ),
        parse(key, k),
        side
      );
    },
    async officeRoster(a,s,service,input){
      gate(a,s,'office');
      const query=parse(z.object({page:z.coerce.number().int().min(0).max(100000).optional(),limit:z.coerce.number().int().min(1).max(100).optional(),status:z.enum(['all','checked_in','not_checked_in']).optional(),choice:z.enum(['veg','egg','non_veg']).optional(),search:z.string().trim().max(100).optional()}).strict(),input);
      return repo.officeRoster(a.id,s,parse(uuid,service),query);
    },
    async services(a, s, range, side) {
      gate(a, s, side);
      const dates = parse(
        z
          .object({ from: z.string().refine(isMealDate), to: z.string().refine(isMealDate) })
          .strict()
          .refine(
            (r) => r.to >= r.from && (Date.parse(r.to) - Date.parse(r.from)) / 86400000 <= 61
          ),
        range
      );
      return repo.services(a.id, s, dates, side);
    },
    async read(a, s, service, side) {
      gate(a, s, side);
      return repo.read(a.id, s, parse(uuid, service), side);
    },
  };
}
