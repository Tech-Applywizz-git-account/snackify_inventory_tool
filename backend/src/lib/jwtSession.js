import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { query } from './db.js';

const ACCESS_TTL = process.env.JWT_ACCESS_TTL || '1h';
const REFRESH_TTL_DAYS = Number(process.env.JWT_REFRESH_TTL_DAYS || 30);

function secret() {
  const s = process.env.JWT_SECRET;
  if (!s) {
    console.warn('[jwt] JWT_SECRET missing — using insecure dev default');
    return 'insecure-dev-jwt-secret';
  }
  return s;
}

export function signAccessToken(user, { aal = 'aal1', sessionVersion } = {}) {
  const sv = Number(
    sessionVersion != null
      ? sessionVersion
      : user.session_version != null
        ? user.session_version
        : 0
  );
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      aal,
      sv,
      role: 'authenticated',
    },
    secret(),
    { expiresIn: ACCESS_TTL, issuer: 'snackify' }
  );
}

export function verifyAccessToken(token) {
  return jwt.verify(token, secret(), { issuer: 'snackify' });
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/** Persist refresh token in auth_sessions (single session store). */
export async function issueRefreshToken(userId, { userAgent = null } = {}) {
  const raw = crypto.randomBytes(48).toString('base64url');
  const tokenHash = hashToken(raw);
  const expiresAt = new Date(Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000);
  await query(
    `INSERT INTO auth_sessions (user_id, token_hash, expires_at, user_agent)
     VALUES ($1, $2, $3, $4)`,
    [userId, tokenHash, expiresAt.toISOString(), userAgent]
  );
  return raw;
}

export async function rotateRefreshToken(raw) {
  const tokenHash = hashToken(raw);
  const { rows } = await query(
    `SELECT * FROM auth_sessions
     WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()
     LIMIT 1`,
    [tokenHash]
  );
  const row = rows[0];
  if (!row) return null;
  await query(`UPDATE auth_sessions SET revoked_at = now() WHERE id = $1`, [row.id]);
  const next = await issueRefreshToken(row.user_id);
  return { userId: row.user_id, refreshToken: next };
}

export async function revokeRefreshToken(raw) {
  const tokenHash = hashToken(raw);
  await query(`UPDATE auth_sessions SET revoked_at = now() WHERE token_hash = $1`, [tokenHash]);
}

export async function revokeAllSessionsForUser(userId) {
  await query(
    `UPDATE auth_sessions SET revoked_at = now()
     WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId]
  );
}

export function buildSession(user, { aal = 'aal1', refreshToken = null } = {}) {
  const access_token = signAccessToken(user, {
    aal,
    sessionVersion: user.session_version ?? 0,
  });
  return {
    access_token,
    refresh_token: refreshToken,
    token_type: 'bearer',
    expires_in: 3600,
    user: {
      id: user.id,
      email: user.email,
      app_metadata: user.app_metadata || {},
      user_metadata: user.user_metadata || {},
      email_confirmed_at: user.email_confirmed ? user.updated_at || user.created_at : null,
    },
  };
}
