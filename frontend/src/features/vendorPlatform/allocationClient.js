export function createAllocationClient(request) {
  const get = async (path) => (await request(path)).data;
  const mutate = async (path, body, { method = 'POST', key } = {}) =>
    (await request(path, { body, method, headers: key ? { 'Idempotency-Key': key } : {} })).data;
  const query = (range) => new URLSearchParams(range || {}).toString();
  return {
    deliveries: range => get(`/api/vendor-platform/operations/services?${query(range)}`),
    confirmDelivery: (id,body,key) => mutate(`/api/vendor-platform/operations/services/${id}/delivery`,body,{key}),
    reviewCountEmailRetry:(id,body,key)=>mutate(`/api/vendor-platform/admin/services/${id}/count-email-retry`,body,{key}),
    countEmailStatus:id=>get(`/api/vendor-platform/admin/services/${id}/count-email-status`),
    weekly: () => get('/api/vendor-platform/admin/weekly-schedule'),
    saveWeekly: (body) =>
      mutate('/api/vendor-platform/admin/weekly-schedule', body, { method: 'PUT' }),
    scheduleLifecycle: (id, body, key) => mutate(`/api/vendor-platform/admin/weekly-schedule/${id}/lifecycle`, body, { method: 'PUT', key }),
    dailyOperations: range => get(`/api/vendor-platform/admin/daily-operations?${query(range)}`),
    adminServices: (range) => get(`/api/vendor-platform/admin/services?${query(range)}`),
    materialize: (body) => mutate('/api/vendor-platform/admin/services/materialize', body),
    previewCount: (id) => get(`/api/vendor-platform/admin/services/${id}/preview`),
    publishCount: (id, body, key) =>
      mutate(`/api/vendor-platform/admin/services/${id}/send-count`, body, { key }),
    ownerServices: (range) => get(`/api/vendor-platform/services?${query(range)}`),
    ownerService: (id) => get(`/api/vendor-platform/services/${id}`),
    updateFulfilment: (id, body, key) =>
      mutate(`/api/vendor-platform/services/${id}/fulfilment`, body, { key }),
    respondToCount: (id, body, key) =>
      mutate(`/api/vendor-platform/services/${id}/respond`, body, { key }),
  };
}
