/**
 * Cryptographically signed, scoped guest invite + guest-meal accept tokens.
 * Invite JTIs are single-use (redeemed server-side).
 */
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { query } from './db.js';
import { getSecret } from './secrets.js';

const INVITE_TTL = process.env.GUEST_INVITE_TTL || '2h';
const MEAL_ACCEPT_TTL_SEC = Number(process.env.GUEST_MEAL_ACCEPT_TTL_SEC || 48 * 60 * 60);

/** In-process fallback when guest_invite_redemptions table is unavailable (unit tests). */
const memoryRedeemedJtis = new Set();

function guestLoginSecret() {
  return getSecret('GUEST_LOGIN_SECRET');
}

function guestMealSecret() {
  return getSecret('GUEST_MEAL_ACCEPT_SECRET');
}

/**
 * Staff-minted invite: short-lived, purpose-scoped, single-use (jti redeemed on login).
 */
export function issueGuestInviteToken({ issuedBy } = {}) {
  const jti = crypto.randomBytes(16).toString('hex');
  const token = jwt.sign(
    {
      purpose: 'guest_invite',
      scope: 'guest',
      issuedBy: issuedBy || null,
      maxUses: 1,
      jti,
    },
    guestLoginSecret(),
    { expiresIn: INVITE_TTL, issuer: 'snackify', audience: 'guest-login' }
  );
  return { token, jti, expiresIn: INVITE_TTL, maxUses: 1 };
}

/**
 * @returns {{ ok: true, payload: object } | { ok: false, error: string }}
 */
export function verifyGuestInviteToken(token) {
  if (!token || typeof token !== 'string') {
    return { ok: false, error: 'invite_token is required' };
  }
  try {
    const payload = jwt.verify(token, guestLoginSecret(), {
      issuer: 'snackify',
      audience: 'guest-login',
    });
    if (payload.purpose !== 'guest_invite' || payload.scope !== 'guest' || !payload.jti) {
      return { ok: false, error: 'Invalid invite token scope' };
    }
    return { ok: true, payload };
  } catch (err) {
    if (err?.name === 'TokenExpiredError') {
      return { ok: false, error: 'Invite token expired' };
    }
    return { ok: false, error: 'Invalid invite token' };
  }
}

/**
 * Atomically mark invite jti as used. Returns false if already redeemed.
 */
export async function redeemGuestInviteJti(jti, { issuedBy = null } = {}) {
  if (!jti || typeof jti !== 'string') return false;
  try {
    const { rows } = await query(
      `INSERT INTO guest_invite_redemptions (jti, issued_by)
       VALUES ($1, $2)
       ON CONFLICT (jti) DO NOTHING
       RETURNING jti`,
      [jti, issuedBy]
    );
    return rows.length > 0;
  } catch (err) {
    if (process.env.NODE_ENV === 'test' || process.env.ALLOW_INSECURE_DEV_SECRETS === '1') {
      if (memoryRedeemedJtis.has(jti)) return false;
      memoryRedeemedJtis.add(jti);
      return true;
    }
    throw err;
  }
}

/** Test helper — clear in-memory redemption set. */
export function _resetGuestInviteRedemptionsForTests() {
  memoryRedeemedJtis.clear();
}

/**
 * Per-booking accept token (not CRON_SECRET). Single logical use: accept assigns token_number.
 */
export function issueGuestMealAcceptToken(bookingId) {
  const exp = Math.floor(Date.now() / 1000) + MEAL_ACCEPT_TTL_SEC;
  const token = jwt.sign(
    {
      purpose: 'guest_meal_accept',
      bookingId: String(bookingId),
      jti: crypto.randomBytes(12).toString('hex'),
    },
    guestMealSecret(),
    { expiresIn: MEAL_ACCEPT_TTL_SEC, issuer: 'snackify', audience: 'guest-meal-accept' }
  );
  return { token, exp };
}

/**
 * @returns {{ ok: true, bookingId: string } | { ok: false, error: string }}
 */
export function verifyGuestMealAcceptToken(token, expectedBookingId) {
  if (!token || typeof token !== 'string') {
    return { ok: false, error: 'Missing accept token' };
  }
  try {
    const payload = jwt.verify(token, guestMealSecret(), {
      issuer: 'snackify',
      audience: 'guest-meal-accept',
    });
    if (payload.purpose !== 'guest_meal_accept' || !payload.bookingId) {
      return { ok: false, error: 'Invalid accept token' };
    }
    if (expectedBookingId && String(payload.bookingId) !== String(expectedBookingId)) {
      return { ok: false, error: 'Token does not match booking' };
    }
    return { ok: true, bookingId: String(payload.bookingId) };
  } catch (err) {
    if (err?.name === 'TokenExpiredError') {
      return { ok: false, error: 'Accept link expired' };
    }
    return { ok: false, error: 'Invalid accept token' };
  }
}
