const validDate = (value) =>
  /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value || '') &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
export function workspaceFilters(days = 30) {
  const params = new URLSearchParams(globalThis.location?.search || '');
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const from = params.get('from'),
    to = params.get('to'),
    valid =
      validDate(from) &&
      validDate(to) &&
      from <= to &&
      Date.parse(to) - Date.parse(from) <= 30 * 86400000;
  return {
    from: valid ? from : today,
    to: valid ? to : new Date(Date.parse(today) + days * 86400000).toISOString().slice(0, 10),
    month: /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(params.get('month') || '')
      ? params.get('month')
      : today.slice(0, 7),
  };
}
