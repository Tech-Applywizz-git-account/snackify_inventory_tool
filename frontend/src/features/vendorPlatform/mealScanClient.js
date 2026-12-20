export function createMealScanClient(request) {
  const root = (side) => (side === 'office' ? '/api/meal-checkin' : '/api/vendor-platform');
  return {
    comparisonRoster:async(query,side='vendor')=>(await request(`${root(side)}/comparison-roster?${new URLSearchParams(query)}`)).data,
    scanReport: async (query, side = 'vendor') =>
      (await request(`${root(side)}/scan-reports?${new URLSearchParams(query)}`)).data,
    scanUnmatched: async (id, query, side = 'vendor') =>
      (
        await request(
          `${root(side)}/services/${encodeURIComponent(id)}/scan-unmatched?${new URLSearchParams(query)}`
        )
      ).data,
    scanServices: async (range, side = 'vendor') =>
      (await request(`${root(side)}/scan-services?${new URLSearchParams(range)}`)).data,
    officeRoster:async(id,query)=>(await request(`/api/meal-checkin/services/${encodeURIComponent(id)}/office-roster?${new URLSearchParams(query)}`)).data,
    readScans: async (id, side = 'vendor') =>
      (await request(`${root(side)}/services/${encodeURIComponent(id)}/${side}-scans`)).data,
    scanMeal: async (id, body, key, side = 'vendor') =>
      (
        await request(`${root(side)}/services/${encodeURIComponent(id)}/${side}-scan`, {
          body,
          headers: { 'Idempotency-Key': key },
        })
      ).data,
    reverseMealScan: async (id, body, key, side = 'vendor') =>
      (
        await request(`${root(side)}/scans/${encodeURIComponent(id)}/reverse`, {
          body,
          headers: { 'Idempotency-Key': key },
        })
      ).data,
  };
}
