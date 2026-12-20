import { vendorError } from './service.js';
export function createScanReportRepository(db) {
  async function call(name, args) {
    const { data, error } = await db.rpc(name, args);
    if (error) {
      const codes = {
        FORBIDDEN: 403,
        STALE_VERSION:409,
        NOT_FOUND: 404,
        FEATURE_DISABLED: 404,
        INVALID_INPUT: 400,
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
    roster:(actor,sid,input,context)=>call('vendor_comparison_roster',{p_actor:actor,p_session:sid,p_input:input,p_context:context}),
    report: (actor, sid, input, context) =>
      call('vendor_scan_report', {
        p_actor: actor,
        p_session: sid,
        p_input: input,
        p_context: context,
      }),
    unmatched: (actor, sid, service, input, context) =>
      call('vendor_scan_unmatched', {
        p_actor: actor,
        p_session: sid,
        p_service: service,
        p_input: input,
        p_context: context,
      }),
  };
}
