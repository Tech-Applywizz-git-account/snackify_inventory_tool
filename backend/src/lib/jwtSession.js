import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { query } from './db.js';
import { getSecret } from './secrets.js';

const ACCESS_TTL = process.env.JWT_ACCESS_TTL || '1h';
const REFRESH_TTL_DAYS = Number(process.env.JWT_REFRESH_TTL_DAYS || 30);

function secret() {
  return getSecret('JWT_SECRET');
}

export function signAccessToken(user, { aal = 'aal1', sessionVersion, scope = null } = {}) {
  const sv = Number(
    sessionVersion != null
      ? sessionVersion
      : user.session_version != null
        ? user.session_version
        : 0
  );
  const claims = {
    sub: user.id,
    email: user.email,
    aal,
    sv,
    role: 'authenticated',
  };
  if (scope) claims.scope = scope;
  return jwt.sign(claims, secret(), { expiresIn: ACCESS_TTL, issuer: 'snackify' });
}

export function verifyAccessToken(token) {
  return jwt.verify(token, secret(), { issuer: 'snackify' });
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/**
 * Issue refresh token as signed JWT (carries aal) + persist hash in auth_sessions.
 */
export async function issueRefreshToken(userId, { userAgent = null, aal = 'aal1', scope = null } = {}) {
  const jti = crypto.randomBytes(24).toString('base64url');
  const expiresAt = new Date(Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000);
  const raw = jwt.sign(
    {
      typ: 'refresh',
      sub: userId,
      aal,
      scope: scope || undefined,
      jti,
    },
    secret(),
    {
      expiresIn: `${REFRESH_TTL_DAYS}d`,
      issuer: 'snackify',
      audience: 'refresh',
    }
  );
  const tokenHash = hashToken(raw);
  await query(
    `INSERT INTO auth_sessions (user_id, token_hash, expires_at, user_agent)
     VALUES ($1, $2, $3, $4)`,
    [userId, tokenHash, expiresAt.toISOString(), userAgent]
  );
  return raw;
}

/**
 * Rotate refresh token. Detects reuse of already-revoked tokens and revokes all sessions.
 * Preserves aal/scope from the refresh JWT (never silently upgrades; never drops aal2→aal1).
 */
export async function rotateRefreshToken(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const tokenHash = hashToken(raw);

  // Reuse detection: hash exists but already revoked
  const { rows: anyRows } = await query(
    `SELECT * FROM auth_sessions WHERE token_hash = $1 LIMIT 1`,
    [tokenHash]
  );
  const existing = anyRows[0];
  if (existing?.revoked_at) {
    await revokeAllSessionsForUser(existing.user_id);
    const err = new Error('Refresh token reuse detected');
    err.code = 'REFRESH_REUSE';
    err.status = 401;
    throw err;
  }

  let payload = null;
  try {
    payload = jwt.verify(raw, secret(), { issuer: 'snackify', audience: 'refresh' });
  } catch {
    // Legacy opaque refresh tokens: allow rotation only if active row exists
    if (!existing) return null;
    await query(`UPDATE auth_sessions SET revoked_at = now() WHERE id = $1`, [existing.id]);
    const next = await issueRefreshToken(existing.user_id, { aal: 'aal1' });
    return { userId: existing.user_id, refreshToken: next, aal: 'aal1', scope: null };
  }

  if (payload?.typ !== 'refresh' || !payload.sub) return null;

  if (!existing) return null;
  if (String(existing.user_id) !== String(payload.sub)) return null;

  await query(`UPDATE auth_sessions SET revoked_at = now() WHERE id = $1`, [existing.id]);

  const aal = payload.aal === 'aal2' ? 'aal2' : 'aal1';
  const scope = payload.scope || null;
  const next = await issueRefreshToken(existing.user_id, { aal, scope });
  return { userId: existing.user_id, refreshToken: next, aal, scope };
}

export async function revokeRefreshToken(raw) {
  if (!raw) return;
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

export function buildSession(user, { aal = 'aal1', refreshToken = null, scope = null } = {}) {
  const access_token = signAccessToken(user, {
    aal,
    sessionVersion: user.session_version ?? 0,
    scope,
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
