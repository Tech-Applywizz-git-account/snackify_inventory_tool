import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { query } from './db.js';
import { getSecret } from './secrets.js';

const ACCESS_TTL = process.env.JWT_ACCESS_TTL || '1h';
const REFRESH_TTL_DAYS = Number(process.env.JWT_REFRESH_TTL_DAYS || 30);

function secret() {
  return getSecret('JWT_SECRET');
}

export function signAccessToken(
  user,
  { aal = 'aal1', sessionVersion, scope = null, sessionId = null } = {}
) {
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
  if (sessionId) claims.session_id = sessionId;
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
export async function issueRefreshToken(
  userId,
  { userAgent = null, aal = 'aal1', scope = null, vendorSessionId = null, queryFn = query } = {}
) {
  const jti = crypto.randomBytes(24).toString('base64url');
  const rowId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000);
  const raw = jwt.sign(
    {
      typ: 'refresh',
      sub: userId,
      aal,
      scope: scope || undefined,
      jti,
      session_id: vendorSessionId || rowId,
    },
    secret(),
    {
      expiresIn: `${REFRESH_TTL_DAYS}d`,
      issuer: 'snackify',
      audience: 'refresh',
    }
  );
  const tokenHash = hashToken(raw);
  if (vendorSessionId) {
    await queryFn(
      `INSERT INTO auth_sessions (id, user_id, token_hash, expires_at, user_agent, vendor_session_id, aal, scope)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [rowId, userId, tokenHash, expiresAt.toISOString(), userAgent, vendorSessionId, aal, scope]
    );
  } else {
    await queryFn(
      `INSERT INTO auth_sessions (user_id, token_hash, expires_at, user_agent, id, aal, scope)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [userId, tokenHash, expiresAt.toISOString(), userAgent, rowId, aal, scope]
    );
  }
  return raw;
}

/**
 * Rotate refresh token. Detects reuse of already-revoked tokens and revokes all sessions.
 * Supports both signed Snackify JWT refresh tokens and migrated legacy Supabase GoTrue
 * opaque refresh tokens (stored as sha256 or legacy:gotrue:<sha256> in auth_sessions).
 * Preserves aal/scope (never silently upgrades; never drops aal2→aal1).
 */
export async function rotateRefreshToken(raw, { queryFn = query } = {}) {
  if (!raw || typeof raw !== 'string') return null;
  const tokenHash = hashToken(raw);
  const legacyHash = `legacy:gotrue:${tokenHash}`;

  const { rows: anyRows } = await queryFn(
    `SELECT * FROM auth_sessions WHERE token_hash = $1 OR token_hash = $2 LIMIT 1`,
    [tokenHash, legacyHash]
  );
  const existing = anyRows[0];

  // Reuse detection: hash exists but already revoked.
  // A just-rotated token can be replayed if the app reloads before the new
  // session is stored. Keep the newer session during that short window.
  if (existing?.revoked_at) {
    const revokedAgo = Date.now() - new Date(existing.revoked_at).getTime();
    if (!Number.isFinite(revokedAgo) || revokedAgo > 20_000) {
      await revokeAllSessionsForUser(existing.user_id, { queryFn });
    }
    const err = new Error('Refresh token reuse detected');
    err.code = 'REFRESH_REUSE';
    err.status = 401;
    throw err;
  }

  let payload = null;
  let isLegacyOpaque = false;
  try {
    payload = jwt.verify(raw, secret(), { issuer: 'snackify', audience: 'refresh' });
  } catch {
    isLegacyOpaque = true;
  }

  if (!existing) return null;
  if (existing.expires_at && new Date(existing.expires_at).getTime() <= Date.now()) {
    return null;
  }

  if (!isLegacyOpaque) {
    if (payload?.typ !== 'refresh' || !payload.sub) return null;
    if (String(existing.user_id) !== String(payload.sub)) return null;
  }

  if (existing.vendor_session_id) {
    const { rows } = await queryFn(
      `SELECT 1 FROM public.vendor_operations o
       JOIN public.vendor_memberships m ON m.id = o.access_member_id
       JOIN public.vendors v ON v.id = m.vendor_id
       JOIN public.profiles p ON p.id = m.profile_id
       WHERE o.kind = 'session' AND o.native_session_id = $1
         AND m.profile_id = $2 AND o.session_generation = m.generation
         AND o.expires_at > now() AND m.active AND v.active AND p.active
         AND m.credential_state = 'ready'`,
      [existing.vendor_session_id, existing.user_id]
    );
    if (!rows.length) return null;
  }

  // Atomically claim & revoke the current refresh token so concurrent requests cannot double-rotate
  const { rows: claimed } = await queryFn(
    `UPDATE auth_sessions SET revoked_at = now()
     WHERE id = $1 AND revoked_at IS NULL
     RETURNING id`,
    [existing.id]
  );
  if (!claimed[0]) {
    const err = new Error('Refresh token reuse detected');
    err.code = 'REFRESH_REUSE';
    err.status = 401;
    throw err;
  }

  const aal = isLegacyOpaque
    ? existing.aal === 'aal2'
      ? 'aal2'
      : 'aal1'
    : payload.aal === 'aal2'
      ? 'aal2'
      : 'aal1';
  const scope = isLegacyOpaque ? existing.scope || null : payload.scope || null;
  const next = await issueRefreshToken(existing.user_id, {
    aal,
    scope,
    vendorSessionId: existing.vendor_session_id || null,
    queryFn,
  });
  return { userId: existing.user_id, refreshToken: next, aal, scope };
}

export async function revokeRefreshToken(raw, { queryFn = query } = {}) {
  if (!raw) return;
  const tokenHash = hashToken(raw);
  const legacyHash = `legacy:gotrue:${tokenHash}`;
  await queryFn(
    `UPDATE auth_sessions SET revoked_at = now() WHERE token_hash = $1 OR token_hash = $2`,
    [tokenHash, legacyHash]
  );
}

export async function revokeAllSessionsForUser(userId, { queryFn = query } = {}) {
  await queryFn(
    `UPDATE auth_sessions SET revoked_at = now()
     WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId]
  );
}

export function buildSession(user, { aal = 'aal1', refreshToken = null, scope = null } = {}) {
  const sessionId = refreshToken ? jwt.decode(refreshToken)?.session_id : null;
  const access_token = signAccessToken(user, {
    aal,
    sessionVersion: user.session_version ?? 0,
    scope,
    sessionId,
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
      email_confirmed_at:
        user.email_confirmed_at ||
        (user.email_confirmed ? user.updated_at || user.created_at : null),
    },
  };
}
