export const createWorkspaceClient = (request) => ({
  workspace: async ({ date, scope }) =>
    (await request('/api/vendor-platform/workspace?' + new URLSearchParams({ date, ...(scope ? { scope } : {}) }))).data,
});
