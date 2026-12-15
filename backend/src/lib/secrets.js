/**
 * Fail-closed secret loading for production.
 * Never log secret values.
 */
import { timingSafeEqual } from 'node:crypto';

/** Known leaked / placeholder values — never accept in production. */
export const KNOWN_WEAK_SECRETS = new Set([
  'insecure-dev-jwt-secret',
  'app_wizz_cron_secret_change_in_production',
  'app_wizz_secure_782',
  'app_wizz_telegram_secret',
  'generate-with-openssl-rand-hex-32',
  'generate-a-long-random-string',
  'changeme',
  'secret',
  'password',
]);

/** Deterministic values for NODE_ENV=test only (not production defaults). */
const TEST_ONLY_DEFAULTS = {
  JWT_SECRET: 'test-only-jwt-secret-not-for-production-use-32b',
  CRON_SECRET: 'test-only-cron-secret-not-for-production',
  BILL_WEBHOOK_KEY: 'test-only-bill-webhook-key-32chars',
  TELEGRAM_WEBHOOK_KEY: 'test-only-telegram-webhook-key!!',
  GUEST_LOGIN_SECRET: 'test-only-guest-login-secret-32chars!',
  GUEST_MEAL_ACCEPT_SECRET: 'test-only-guest-meal-accept-secret!',
};

const REQUIRED_AT_STARTUP = [
  'JWT_SECRET',
  'CRON_SECRET',
  'BILL_WEBHOOK_KEY',
  'TELEGRAM_WEBHOOK_KEY',
  'GUEST_LOGIN_SECRET',
  'GUEST_MEAL_ACCEPT_SECRET',
];

export function isProductionRuntime() {
  return process.env.NODE_ENV === 'production';
}

export function isStrictSecretsMode() {
  return isProductionRuntime() || process.env.STRICT_SECRETS === '1';
}

function isAcceptableSecret(value) {
  if (!value || typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length < 16) return false;
  if (KNOWN_WEAK_SECRETS.has(trimmed)) return false;
  return true;
}

/**
 * Resolve a secret. Throws in production/strict mode when missing or weak.
 * Local dev requires ALLOW_INSECURE_DEV_SECRETS=1 when using weak/missing values.
 * NODE_ENV=test uses TEST_ONLY_DEFAULTS when unset.
 */
export function getSecret(name, { required = true } = {}) {
  const raw = process.env[name];
  if (isAcceptableSecret(raw)) {
    return raw.trim();
  }

  if (isStrictSecretsMode()) {
    if (!required) return null;
    const err = new Error(
      `[secrets] ${name} is missing, empty, weak, or equals a known development default`
    );
    err.code = 'SECRET_CONFIG';
    err.status = 503;
    throw err;
  }

  if (process.env.NODE_ENV === 'test') {
    if (raw && String(raw).trim().length >= 8) return String(raw).trim();
    if (TEST_ONLY_DEFAULTS[name]) return TEST_ONLY_DEFAULTS[name];
    if (!required) return null;
    const err = new Error(`[secrets] ${name} has no test default`);
    err.code = 'SECRET_CONFIG';
    throw err;
  }

  // development / non-production
  if (process.env.ALLOW_INSECURE_DEV_SECRETS === '1') {
    if (raw && String(raw).trim()) return String(raw).trim();
    if (TEST_ONLY_DEFAULTS[name]) return TEST_ONLY_DEFAULTS[name];
    return `dev-insecure-${name}-not-for-production`;
  }

  if (raw && !KNOWN_WEAK_SECRETS.has(raw.trim()) && raw.trim().length >= 16) {
    return raw.trim();
  }

  if (!required) return null;
  const err = new Error(
    `[secrets] ${name} is required. Set a strong value (≥16 chars, not a known default), or set ALLOW_INSECURE_DEV_SECRETS=1 for local development only.`
  );
  err.code = 'SECRET_CONFIG';
  err.status = 503;
  throw err;
}

/** Call once at process startup (skipped for NODE_ENV=test). */
export function assertRequiredSecretsAtStartup() {
  if (process.env.NODE_ENV === 'test') return;
  if (process.env.SERVERLESS === '1' && !isStrictSecretsMode()) return;
  for (const name of REQUIRED_AT_STARTUP) {
    getSecret(name, { required: true });
  }
}

export function secretsEqual(provided, expected) {
  if (provided == null || expected == null) return false;
  const a = Buffer.from(String(provided));
  const b = Buffer.from(String(expected));
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function readCronSecretFromRequest(req) {
  return req.query?.secret || req.body?.secret || req.headers?.['x-cron-secret'];
}

/** @returns {boolean} true when authorized */
export function assertCronAuthorized(req) {
  let expected;
  try {
    expected = getSecret('CRON_SECRET');
  } catch {
    return false;
  }
  return secretsEqual(readCronSecretFromRequest(req), expected);
}
