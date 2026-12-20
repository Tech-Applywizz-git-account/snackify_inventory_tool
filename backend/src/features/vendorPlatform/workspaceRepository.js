import { vendorError } from './service.js';
export function createWorkspaceRepository(db) {
  async function call(name, args) {
    const { data, error } = await db.rpc(name, args);
    if (error) {
      const message = String(error.message || '');
      for (const [code, status] of Object.entries({
        FORBIDDEN: 403,
        INVALID_INPUT: 400,
        CONFIGURATION_INCOMPLETE: 422,
        FEATURE_DISABLED: 404,
      }))
        if (message.startsWith(code + ':'))
          throw vendorError(status, code, message.slice(code.length + 1).trim());
      throw error;
    }
    return data;
  }
  return {
    staff: (actor, sid, from, to) =>
      call('vendor_workspace_staff', { p_actor: actor, p_session: sid, p_from: from, p_to: to }),
    context: (actor, sid, from, to) =>
      call('vendor_workspace_context', { p_actor: actor, p_session: sid, p_from: from, p_to: to }),
    finance: (actor, sid, month) =>
      call('vendor_workspace_finance', { p_actor: actor, p_session: sid, p_month: month }),
  };
}
