/**
 * MFA on app_users row (no totp_factors table).
 *
 * Fields: mfa_totp_secret, mfa_enrolled_at, mfa_last_used_step, session_version
 * Secret is plain Base32 — never log; never return to client after enrolled_at is set.
 */
import * as OTPAuth from 'otpauth';
import { query } from './db.js';

const PERIOD = 30;

export function generateTotpSecret() {
  return new OTPAuth.Secret({ size: 20 }).base32;
}

function makeTotp(secret) {
  return new OTPAuth.TOTP({
    issuer: 'Snackify',
    algorithm: 'SHA1',
    digits: 6,
    period: PERIOD,
    secret: OTPAuth.Secret.fromBase32(secret),
  });
}

export function totpKeyuri({ email, secret, issuer = 'Snackify' }) {
  const totp = new OTPAuth.TOTP({
    issuer,
    label: email,
    algorithm: 'SHA1',
    digits: 6,
    period: PERIOD,
    secret: OTPAuth.Secret.fromBase32(secret),
  });
  return totp.toString();
}

export function currentTotpStep(nowMs = Date.now()) {
  return Math.floor(nowMs / 1000 / PERIOD);
}

/**
 * Verify OTP against secret; returns { ok, step } or { ok: false }.
 * Caller must enforce last_used_step anti-replay.
 */
export function verifyTotpCodeDetailed(secret, code) {
  const totp = makeTotp(secret);
  const token = String(code || '');
  const delta = totp.validate({ token, window: 1 });
  if (delta === null) return { ok: false };
  const step = currentTotpStep() + delta;
  return { ok: true, step };
}

export function verifyTotpCode(secret, code) {
  return verifyTotpCodeDetailed(secret, code).ok;
}

/** Mint secret if missing; never rotate on normal login. */
export async function ensureTotpSecret(userId) {
  const { rows } = await query(
    `SELECT id, email, mfa_totp_secret, mfa_enrolled_at, mfa_last_used_step, session_version
     FROM app_users WHERE id = $1 LIMIT 1`,
    [userId]
  );
  const user = rows[0];
  if (!user) throw new Error('User not found');

  if (user.mfa_totp_secret) return user;

  const secret = generateTotpSecret();
  const { rows: updated } = await query(
    `UPDATE app_users
     SET mfa_totp_secret = $2, updated_at = now()
     WHERE id = $1 AND mfa_totp_secret IS NULL
     RETURNING id, email, mfa_totp_secret, mfa_enrolled_at, mfa_last_used_step, session_version`,
    [userId, secret]
  );
  return updated[0] || (await ensureTotpSecret(userId));
}

/**
 * Provisioning URI only while unenrolled (secret exists, enrolled_at null).
 * Never returns the raw secret after enrollment.
 */
export async function getMfaProvisioningState(userId) {
  const user = await ensureTotpSecret(userId);
  const enrolled = Boolean(user.mfa_enrolled_at);
  if (enrolled) {
    return {
      enrolled: true,
      enrolled_at: user.mfa_enrolled_at,
      provisioning_uri: null,
      factor_id: user.id,
    };
  }
  return {
    enrolled: false,
    enrolled_at: null,
    provisioning_uri: totpKeyuri({ email: user.email, secret: user.mfa_totp_secret }),
    // Compat with old enroll UI that expected secret during first setup only
    secret_for_enroll_ui: user.mfa_totp_secret,
    factor_id: user.id,
  };
}

/**
 * Accept OTP: anti-replay via mfa_last_used_step; set enrolled_at on first success.
 */
export async function verifyAndConsumeTotp(userId, code) {
  const { rows } = await query(
    `SELECT id, email, mfa_totp_secret, mfa_enrolled_at, mfa_last_used_step, session_version
     FROM app_users WHERE id = $1 LIMIT 1`,
    [userId]
  );
  const user = rows[0];
  if (!user?.mfa_totp_secret) {
    return { ok: false, error: 'MFA secret not minted' };
  }

  const checked = verifyTotpCodeDetailed(user.mfa_totp_secret, code);
  if (!checked.ok) {
    return { ok: false, error: 'Invalid TOTP code' };
  }

  if (user.mfa_last_used_step != null && checked.step <= Number(user.mfa_last_used_step)) {
    return { ok: false, error: 'OTP already used' };
  }

  const { rows: updated } = await query(
    `UPDATE app_users SET
       mfa_enrolled_at = COALESCE(mfa_enrolled_at, now()),
       mfa_last_used_step = $2,
       updated_at = now()
     WHERE id = $1
     RETURNING id, email, mfa_enrolled_at, mfa_last_used_step, session_version`,
    [userId, checked.step]
  );

  return { ok: true, user: updated[0], first_enroll: !user.mfa_enrolled_at };
}

/** MFA reset: new secret, clear enrolled/last-step, bump session_version. */
export async function resetMfa(userId) {
  const secret = generateTotpSecret();
  const { rows } = await query(
    `UPDATE app_users SET
       mfa_totp_secret = $2,
       mfa_enrolled_at = NULL,
       mfa_last_used_step = NULL,
       session_version = session_version + 1,
       updated_at = now()
     WHERE id = $1
     RETURNING id, email, mfa_enrolled_at, session_version`,
    [userId, secret]
  );
  return rows[0] || null;
}

export async function bumpSessionVersion(userId) {
  const { rows } = await query(
    `UPDATE app_users SET session_version = session_version + 1, updated_at = now()
     WHERE id = $1
     RETURNING session_version`,
    [userId]
  );
  return rows[0]?.session_version ?? null;
}

/**
 * Compat: listFactors shape for old admin/auth routes.
 * Only users with mfa_enrolled_at set are treated as verified; unenrolled or
 * recently reset users must appear as unverified so they get QR enrollment.
 */
export async function listFactors(userId) {
  const { rows } = await query(
    `SELECT id, mfa_enrolled_at, mfa_totp_secret IS NOT NULL AS has_secret
     FROM app_users WHERE id = $1`,
    [userId]
  );
  const u = rows[0];
  if (!u?.has_secret) return [];
  return [
    {
      id: u.id,
      friendly_name: 'Authenticator',
      status: u.mfa_enrolled_at ? 'verified' : 'unverified',
      factor_type: 'totp',
      created_at: u.mfa_enrolled_at,
    },
  ];
}

export async function getVerifiedFactor(userId) {
  const { rows } = await query(
    `SELECT id FROM app_users
     WHERE id = $1 AND mfa_enrolled_at IS NOT NULL AND mfa_totp_secret IS NOT NULL
     LIMIT 1`,
    [userId]
  );
  return rows[0] || null;
}

export async function deleteFactor(userId, _factorId) {
  await resetMfa(userId);
}
