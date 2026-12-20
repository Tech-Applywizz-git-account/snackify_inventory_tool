// Reader stays on the active projection after cutover even if new writes are disabled.
// Set SCHEMA_READY only after reviewed0072 is applied; do not unset after cutover.
export function activeMealCheckinsTable(env = process.env) {
  return env.VENDOR_MEAL_SCAN_SCHEMA_READY === 'true'
    ? 'vendor_active_office_checkins'
    : 'meal_checkins';
}
