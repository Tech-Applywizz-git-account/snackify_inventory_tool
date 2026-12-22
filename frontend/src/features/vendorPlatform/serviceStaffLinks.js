const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const date = (value) =>
  /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value || '') &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
export function readServiceReturnContext(search = '') {
  const p = new URLSearchParams(search),
    id = p.get('service_id'),
    from = p.get('from'),
    to = p.get('to');
  return uuid.test(id || '') && date(from) && to === from ? { service_id: id, from, to } : null;
}
export function ownerServiceHref(context) {
  return context ? '/vendor/services?' + new URLSearchParams(context) : '/vendor/services';
}
export function staffSetupHref(staffId, service) {
  return (
    '/vendor/staff/' +
    staffId +
    '/access?' +
    new URLSearchParams({ service_id: service.id, from: service.meal_date, to: service.meal_date })
  );
}
