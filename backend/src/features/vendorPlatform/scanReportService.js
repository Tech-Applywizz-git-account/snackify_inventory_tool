import { z } from 'zod';
import { vendorError } from './service.js';
import { isMealDate } from '../mealCheckin/service.js';
const uuid = z.string().uuid(),
  choice = z.enum(['veg', 'non_veg', 'egg']).optional();
function parse(schema, value) {
  const r = schema.safeParse(value);
  if (!r.success)
    throw vendorError(
      400,
      'INVALID_INPUT',
      'Review dates, filters and page size. Refresh after changing filters.'
    );
  return r.data;
}
export function createScanReportService({ repo, config = {} }) {
  function gate(a, s, context) {
    if (!config.enabled)
      throw vendorError(404, 'FEATURE_DISABLED', 'Scan comparison is not enabled.');
    if (!s) throw vendorError(401, 'INVALID_SESSION', 'Sign in again.');
    parse(uuid, a?.id);
    parse(uuid, s);
    if (context === 'office' && !(a.role === 'leadership' || a.aal === 'aal2'))
      throw vendorError(403, 'MFA_REQUIRED', 'Complete office verification.');
    if (!['vendor', 'office'].includes(context))
      throw vendorError(403, 'FORBIDDEN', 'Invalid report access.');
    if (
      !Number.isInteger(config.maxDays) ||
      config.maxDays < 1 ||
      config.maxDays > 62 ||
      !Number.isInteger(config.maxPageSize) ||
      config.maxPageSize < 1 ||
      config.maxPageSize > 200
    )
      throw vendorError(
        422,
        'CONFIGURATION_INCOMPLETE',
        'Approve comparison date and page limits.'
      );
  }
  function page() {
    return {
      choice,
      cursor: uuid.optional(),
      limit: z.coerce.number().int().min(1).max(config.maxPageSize).optional(),
    };
  }
  return {
    async roster(a,s,input,context='vendor'){
      gate(a,s,context);
      const query=parse(z.object({date:z.string().refine(isMealDate),shift:z.enum(['day','night']),choice,service_id:uuid.optional(),vendor_id:uuid.optional(),group:z.enum(['all','one_side','office_only','vendor_only','neither','matched']).optional(),search:z.string().trim().max(100).optional(),page:z.coerce.number().int().min(0).max(100000).optional(),limit:z.coerce.number().int().min(1).max(Math.min(100,config.maxPageSize)).optional(),snapshot_id:z.string().regex(/^[a-f0-9]{32}$/).optional()}).strict(),input);
      return repo.roster(a.id,s,{...query,_page_cap:config.maxPageSize},context);
    },
    async report(a, s, input, context = 'vendor') {
      gate(a, s, context);
      const query = parse(
        z
          .object({
            from: z.string().refine(isMealDate),
            to: z.string().refine(isMealDate),
            service_id: uuid.optional(),
            shift: z.enum(['day', 'night']).optional(),
            ...page(),
          })
          .strict()
          .refine(
            (r) =>
              r.to >= r.from &&
              (Date.parse(r.to) - Date.parse(r.from)) / 86400000 + 1 <= config.maxDays
          ),
        input
      );
      return repo.report(a.id, s, { ...query, _page_cap: config.maxPageSize }, context);
    },
    async unmatched(a, s, id, input, context = 'vendor') {
      gate(a, s, context);
      const query = parse(
        z.object({ side: z.enum(['matched', 'office_only', 'vendor_only']), ...page() }).strict(),
        input
      );
      return repo.unmatched(
        a.id,
        s,
        parse(uuid, id),
        { ...query, _page_cap: config.maxPageSize },
        context
      );
    },
  };
}
