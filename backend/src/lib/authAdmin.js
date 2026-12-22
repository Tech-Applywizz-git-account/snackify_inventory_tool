/**
 * Drop-in replacement for supabaseAdmin.auth / supabaseAnon.auth against app_users.
 * MFA fields live on app_users; refresh tokens in auth_sessions.
 */
import crypto from 'node:crypto';
import { query } from './db.js';
import { hashPassword, verifyPassword } from './password.js';
import {
  buildSession,
  issueRefreshToken,
  revokeAllSessionsForUser,
  signAccessToken,
  verifyAccessToken,
} from './jwtSession.js';
import { clearLoginFailures, isLoginLocked, recordLoginFailure } from './loginLockout.js';
import {
  deleteFactor,
  ensureTotpSecret,
  getMfaProvisioningState,
  getVerifiedFactor,
  listFactors,
  resetMfa,
  verifyAndConsumeTotp,
} from './totp.js';

function mapUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    email_confirmed_at: row.email_confirmed ? row.updated_at || row.created_at : null,
    app_metadata: row.app_metadata || {},
    user_metadata: row.user_metadata || {},
    created_at: row.created_at,
    last_sign_in_at: row.last_sign_in_at,
    banned: row.banned,
    session_version: row.session_version ?? 0,
    mfa_enrolled_at: row.mfa_enrolled_at || null,
  };
}

async function getUserRowById(id, queryFn = query) {
  const { rows } = await queryFn(`SELECT * FROM app_users WHERE id = $1 LIMIT 1`, [id]);
  return rows[0] || null;
}

async function getUserRowByEmail(email, queryFn = query) {
  const { rows } = await queryFn(`SELECT * FROM app_users WHERE lower(email) = lower($1) LIMIT 1`, [
    email,
  ]);
  return rows[0] || null;
}

const magicLinkStore = new Map();

export const authAdmin = {
  async getUser(jwt) {
    try {
      const payload = verifyAccessToken(jwt);
      const row = await getUserRowById(payload.sub);
      if (!row || row.banned) return { data: { user: null }, error: { message: 'Invalid user' } };
      const sv = Number(row.session_version ?? 0);
      if (Number(payload.sv ?? 0) !== sv) {
        return { data: { user: null }, error: { message: 'Session revoked' } };
      }
      return { data: { user: mapUser(row) }, error: null };
    } catch (err) {
      return { data: { user: null }, error: { message: err.message } };
    }
  },

  admin: {
    async listUsers({ page = 1, perPage = 50 } = {}) {
      const limit = Math.min(Number(perPage) || 50, 1000);
      const offset = (Math.max(Number(page) || 1, 1) - 1) * limit;
      const { rows } = await query(
        `SELECT * FROM app_users ORDER BY created_at ASC LIMIT $1 OFFSET $2`,
        [limit, offset]
      );
      return { data: { users: rows.map(mapUser) }, error: null };
    },

    async getUserById(id) {
      const row = await getUserRowById(id);
      if (!row) return { data: { user: null }, error: { message: 'User not found' } };
      return { data: { user: mapUser(row) }, error: null };
    },

    async createUser({ email, password, email_confirm = false, user_metadata = {}, app_metadata = {} }) {
      try {
        const password_hash = password ? await hashPassword(password) : null;
        const { rows } = await query(
          `INSERT INTO app_users (email, password_hash, email_confirmed, user_metadata, app_metadata)
           VALUES ($1, $2, $3, $4::jsonb, $5::jsonb)
           RETURNING *`,
          [
            String(email).toLowerCase(),
            password_hash,
            Boolean(email_confirm),
            JSON.stringify(user_metadata || {}),
            JSON.stringify(app_metadata || {}),
          ]
        );
        // Mint MFA secret on create (enrolled_at stays null → QR on first OTP)
        await ensureTotpSecret(rows[0].id);
        return { data: { user: mapUser(rows[0]) }, error: null };
      } catch (err) {
        return { data: { user: null }, error: { message: err.message } };
      }
    },

    async updateUserById(id, patch = {}) {
      try {
        const row = await getUserRowById(id);
        if (!row) return { data: { user: null }, error: { message: 'User not found' } };

        const email = patch.email != null ? String(patch.email).toLowerCase() : row.email;
        const email_confirmed =
          patch.email_confirm != null ? Boolean(patch.email_confirm) : row.email_confirmed;
        const password_hash = patch.password
          ? await hashPassword(patch.password)
          : row.password_hash;
        const user_metadata =
          patch.user_metadata != null
            ? { ...(row.user_metadata || {}), ...patch.user_metadata }
            : row.user_metadata;
        const app_metadata =
          patch.app_metadata != null
            ? { ...(row.app_metadata || {}), ...patch.app_metadata }
            : row.app_metadata;

        const { rows } = await query(
          `UPDATE app_users SET
             email = $2,
             email_confirmed = $3,
             password_hash = $4,
             user_metadata = $5::jsonb,
             app_metadata = $6::jsonb,
             updated_at = now()
           WHERE id = $1
           RETURNING *`,
          [
            id,
            email,
            email_confirmed,
            password_hash,
            JSON.stringify(user_metadata || {}),
            JSON.stringify(app_metadata || {}),
          ]
        );
        return { data: { user: mapUser(rows[0]) }, error: null };
      } catch (err) {
        return { data: { user: null }, error: { message: err.message } };
      }
    },

    async deleteUser(id) {
      try {
        await query(`DELETE FROM app_users WHERE id = $1`, [id]);
        return { data: { user: null }, error: null };
      } catch (err) {
        return { data: null, error: { message: err.message } };
      }
    },

    async inviteUserByEmail(email, opts = {}) {
      return this.createUser({
        email,
        password: crypto.randomBytes(16).toString('base64url') + 'Aa1!',
        email_confirm: false,
        user_metadata: opts.data || {},
        app_metadata: opts.app_metadata || {},
      });
    },

    async generateLink({ type, email }) {
      const row = await getUserRowByEmail(email);
      if (!row) return { data: null, error: { message: 'User not found' } };
      if (type === 'magiclink') {
        const email_otp = String(Math.floor(100000 + Math.random() * 900000));
        magicLinkStore.set(email_otp, {
          userId: row.id,
          email: row.email,
          exp: Date.now() + 10 * 60 * 1000,
        });
        return {
          data: {
            properties: {
              email_otp,
              action_link: `magiclink://verify?email=${encodeURIComponent(row.email)}&otp=${email_otp}`,
            },
            user: mapUser(row),
          },
          error: null,
        };
      }
      return { data: null, error: { message: `Unsupported link type: ${type}` } };
    },

    mfa: {
      async listFactors({ userId }) {
        const factors = await listFactors(userId);
        return { data: { factors, totp: factors.filter((f) => f.factor_type === 'totp') }, error: null };
      },
      async deleteFactor({ userId }) {
        await resetMfa(userId);
        await revokeAllSessionsForUser(userId);
        return { data: {}, error: null };
      },
    },
  },

  mfa: {
    /**
     * Unenrolled: ensure secret, return provisioning URI (+ secret once for QR UI).
     * Enrolled: no URI / no secret.
     */
    async enroll({ factorType = 'totp' }, user) {
      if (factorType !== 'totp') return { data: null, error: { message: 'Only totp supported' } };
      const state = await getMfaProvisioningState(user.id);
      if (state.enrolled) {
        return {
          data: {
            id: state.factor_id,
            type: 'totp',
            totp: { qr_code: null, uri: null },
          },
          error: null,
        };
      }
      return {
        data: {
          id: state.factor_id,
          type: 'totp',
          totp: {
            // Only while unenrolled — clients must not persist after enroll
            secret: state.secret_for_enroll_ui,
            qr_code: state.provisioning_uri,
            uri: state.provisioning_uri,
          },
        },
        error: null,
      };
    },

    async challengeAndVerify({ code }, user) {
      const result = await verifyAndConsumeTotp(user.id, code);
      if (!result.ok) {
        return { data: null, error: { message: result.error || 'Invalid TOTP code' } };
      }
      const row = await getUserRowById(user.id);
      if (!row) return { data: null, error: { message: 'User not found' } };
      // Full session (access + refresh) — auth routes require both tokens.
      const refresh_token = await issueRefreshToken(row.id, { aal: 'aal2' });
      const session = buildSession(mapUser(row), {
        aal: 'aal2',
        refreshToken: refresh_token,
      });
      return {
        data: {
          access_token: session.access_token,
          refresh_token: session.refresh_token,
          token_type: session.token_type,
          expires_in: session.expires_in,
          user: session.user,
        },
        error: null,
      };
    },

    async listFactors(user) {
      const factors = await listFactors(user.id);
      return { data: { totp: factors, all: factors }, error: null };
    },
  },
};

export const authAnon = {
  async signInWithPassword({ email, password, vendorSessionId = null }, { queryFn = query } = {}) {
    if (isLoginLocked(email)) {
      return {
        data: { session: null, user: null },
        error: { message: 'Too many failed attempts. Try again later.' },
      };
    }

    const row = await getUserRowByEmail(email, queryFn);
    if (!row || row.banned || ((row.app_metadata?.vendor_platform === true) !== Boolean(vendorSessionId))
        || (vendorSessionId && !row.email_confirmed)) {
      recordLoginFailure(email);
      return { data: { session: null, user: null }, error: { message: 'Invalid login credentials' } };
    }
    const ok = await verifyPassword(password, row.password_hash);
    if (!ok) {
      recordLoginFailure(email);
      return { data: { session: null, user: null }, error: { message: 'Invalid login credentials' } };
    }

    clearLoginFailures(email);
    // Do NOT mint MFA secrets on password login — that would replace migrated
    // Supabase TOTP secrets and force re-enrollment. Secrets are minted only
    // via explicit enroll / admin createUser / resetMfa.
    await queryFn(`UPDATE app_users SET last_sign_in_at = now() WHERE id = $1`, [row.id]);
    const fresh = await getUserRowById(row.id, queryFn);
    const refresh = await issueRefreshToken(row.id, { aal: 'aal1', vendorSessionId, queryFn });
    // Password alone → aal1; TOTP challenge upgrades to aal2
    const session = buildSession(mapUser(fresh), { aal: 'aal1', refreshToken: refresh });
    return { data: { session, user: session.user }, error: null };
  },

  async verifyOtp({ type, token, email }) {
    if (type !== 'magiclink') {
      return { data: { session: null }, error: { message: 'Unsupported OTP type' } };
    }
    const entry = magicLinkStore.get(String(token));
    if (!entry || entry.exp < Date.now()) {
      return { data: { session: null }, error: { message: 'Invalid or expired OTP' } };
    }
    if (email && entry.email.toLowerCase() !== String(email).toLowerCase()) {
      return { data: { session: null }, error: { message: 'OTP email mismatch' } };
    }
    magicLinkStore.delete(String(token));
    const row = await getUserRowById(entry.userId);
    if (!row) return { data: { session: null }, error: { message: 'User not found' } };
    // Same as password login: never mint/rotate TOTP here.
    const fresh = await getUserRowById(row.id);
    // Magic-link alone is aal1 — must not skip MFA
    const refresh = await issueRefreshToken(row.id, { aal: 'aal1' });
    const session = buildSession(mapUser(fresh), { aal: 'aal1', refreshToken: refresh });
    return { data: { session, user: session.user }, error: null };
  },
};

export function authAsUser(jwt) {
  let payload;
  try {
    payload = verifyAccessToken(jwt);
  } catch {
    payload = null;
  }
  return {
    auth: {
      mfa: {
        async enroll(args) {
          if (!payload) return { data: null, error: { message: 'Unauthorized' } };
          const row = await getUserRowById(payload.sub);
          return authAdmin.mfa.enroll(args, mapUser(row));
        },
        async challengeAndVerify(args) {
          if (!payload) return { data: null, error: { message: 'Unauthorized' } };
          const row = await getUserRowById(payload.sub);
          return authAdmin.mfa.challengeAndVerify(args, mapUser(row));
        },
        async listFactors() {
          if (!payload) return { data: null, error: { message: 'Unauthorized' } };
          return authAdmin.mfa.listFactors(mapUser(await getUserRowById(payload.sub)));
        },
      },
      async getUser() {
        if (!payload) return { data: { user: null }, error: { message: 'Unauthorized' } };
        return authAdmin.getUser(jwt);
      },
    },
  };
}

export async function createSessionForUserId(userId, { aal = 'aal1', scope = null } = {}) {
  const row = await getUserRowById(userId);
  if (!row) throw new Error('User not found');
  const refresh = await issueRefreshToken(row.id, { aal, scope });
  return buildSession(mapUser(row), { aal, refreshToken: refresh, scope });
}

export { resetMfa, revokeAllSessionsForUser, getMfaProvisioningState, deleteFactor, getVerifiedFactor };
