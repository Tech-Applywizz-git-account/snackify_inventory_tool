/**
 * Login failure counters — cache/Redis keyed by email, NOT on the user row.
 * In-memory Map for now; swap get/set with Redis when available.
 */
const FAIL_WINDOW_MS = Number(process.env.LOGIN_FAIL_WINDOW_MS || 15 * 60 * 1000);
const MAX_FAILURES = Number(process.env.LOGIN_MAX_FAILURES || 8);

/** @type {Map<string, { count: number, firstAt: number }>} */
const failures = new Map();

function key(email) {
  return String(email || '').trim().toLowerCase();
}

export function isLoginLocked(email) {
  const k = key(email);
  const row = failures.get(k);
  if (!row) return false;
  if (Date.now() - row.firstAt > FAIL_WINDOW_MS) {
    failures.delete(k);
    return false;
  }
  return row.count >= MAX_FAILURES;
}

export function recordLoginFailure(email) {
  const k = key(email);
  const now = Date.now();
  const row = failures.get(k);
  if (!row || now - row.firstAt > FAIL_WINDOW_MS) {
    failures.set(k, { count: 1, firstAt: now });
    return 1;
  }
  row.count += 1;
  return row.count;
}

export function clearLoginFailures(email) {
  failures.delete(key(email));
}
