// Shared employee/vendor menu rules. Clients obtain choices from the backend.
export const DAY_OPTIONS = Object.freeze({
  1: ['veg'],
  2: ['veg', 'egg'],
  3: ['veg', 'non_veg'],
  4: ['veg', 'egg'],
  5: ['veg', 'non_veg'],
});
export const BLOCKED_MEAL_DATES = new Set(['2026-09-05', '2026-09-06', '2026-09-07']);
export function validMealDate(value) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value || '') &&
    !Number.isNaN(Date.parse(value)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
  );
}
export function menuForDate(value) {
  if (!validMealDate(value) || BLOCKED_MEAL_DATES.has(value)) return [];
  return DAY_OPTIONS[new Date(`${value}T00:00:00Z`).getUTCDay()] || [];
}
