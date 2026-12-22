import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { authAnon } from '../../lib/authAdmin.js';
import { buildSession, issueRefreshToken, verifyAccessToken } from '../../lib/jwtSession.js';
import { hashPassword, verifyPassword } from '../../lib/password.js';
import { vendorError } from './service.js';

const tokenHash = (token) => createHash('sha256').update(token).digest('hex');
const invalidInvitation = () =>
  vendorError(
    400,
    'INVALID_INVITATION',
    'This invitation is invalid or expired. Ask your administrator to resend it.'
  );
const identityConflict = () =>
  vendorError(
    409,
    'IDENTITY_CONFLICT',
    'An account already uses this email. Ask an administrator to resolve it; no role was changed.'
  );

export function createAwsVendorOwnerAuth(db, ownerRepository, { anonymousAuth = authAnon } = {}) {
  return {
    async findByEmail(email) {
      const { rows } = await db.query(
        'SELECT id, email, app_metadata FROM public.app_users WHERE lower(email)=lower($1)',
        [email]
      );
      return rows[0] ?? null;
    },

    async createOwnerBusiness(input) {
      const passwordHash = await hashPassword(randomBytes(48).toString('base64url'));
      try {
        return await db.transaction(async (tx) => {
          if (
            (
              await tx.query('SELECT 1 FROM public.app_users WHERE lower(email)=lower($1)', [
                input.email,
              ])
            ).rows.length
          ) {
            throw identityConflict();
          }
          const {
            rows: [user],
          } = await tx.query(
            `INSERT INTO public.app_users (email, password_hash, email_confirmed, app_metadata, user_metadata)
             VALUES ($1,$2,false,$3::jsonb,$4::jsonb) RETURNING id`,
            [
              input.email,
              passwordHash,
              JSON.stringify({ role: 'vendor', vendor_platform: true, active: false }),
              JSON.stringify({ full_name: input.ownerName }),
            ]
          );
          // RDS normally creates the profile in its app_users trigger.
          await tx.query(
            `INSERT INTO public.profiles (id, email, full_name, role, active)
             VALUES ($1,$2,$3,'vendor',false)
             ON CONFLICT (id) DO UPDATE SET email=excluded.email, full_name=excluded.full_name,
               role=excluded.role, active=false`,
            [user.id, input.email, input.ownerName]
          );
          return ownerRepository.createBusiness({ ...input, userId: user.id }, tx);
        });
      } catch (error) {
        if (error.code === '23505') throw identityConflict();
        throw error;
      }
    },

    async generateInvitation(email) {
      const proof = randomBytes(32).toString('base64url');
      const { rows } = await db.query(
        `UPDATE public.vendor_memberships m
         SET invitation_token_hash=$2, invitation_expires_at=now()+interval '24 hours'
         FROM public.app_users u, public.vendors v
         WHERE m.profile_id=u.id AND m.vendor_id=v.id
           AND m.role='owner' AND m.credential_state='invited' AND NOT m.active
           AND v.active AND NOT u.banned AND u.app_metadata->>'vendor_platform'='true'
           AND lower(u.email)=lower($1)
         RETURNING m.id`,
        [email, tokenHash(proof)]
      );
      if (rows.length !== 1) throw invalidInvitation();
      return { token_hash: proof };
    },

    async acceptOwnerInvitation(proof, password) {
      if (Buffer.byteLength(password, 'utf8') > 72) {
        throw vendorError(400, 'INVALID_INPUT', 'Choose a password of at most 72 bytes.');
      }
      const passwordHash = await hashPassword(password);
      return db.transaction(async (tx) => {
        const {
          rows: [member],
        } = await tx.query(
          `SELECT m.id, m.profile_id, m.vendor_id FROM public.vendor_memberships m
           JOIN public.app_users u ON u.id=m.profile_id
           JOIN public.vendors v ON v.id=m.vendor_id
           JOIN public.profiles p ON p.id=m.profile_id
           WHERE m.invitation_token_hash=$1 AND m.invitation_expires_at>now()
             AND m.role='owner' AND m.credential_state='invited' AND NOT m.active
             AND NOT u.banned AND u.app_metadata->>'vendor_platform'='true'
             AND u.app_metadata->>'role'='vendor' AND v.active AND p.role='vendor'
           FOR UPDATE OF m,u,p FOR SHARE OF v`,
          [tokenHash(proof)]
        );
        if (!member) throw invalidInvitation();
        await tx.query(
          `UPDATE public.app_users SET password_hash=$2,email_confirmed=true,
             app_metadata=app_metadata || '{"active":true}'::jsonb,
             session_version=session_version+1,updated_at=now()
           WHERE id=$1`,
          [member.profile_id, passwordHash]
        );
        await tx.query(
          'UPDATE public.auth_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',
          [member.profile_id]
        );
        await tx.query(
          `UPDATE public.vendor_memberships SET active=true,credential_state='ready',
             acceptance_claim=NULL,invitation_token_hash=NULL,invitation_expires_at=NULL
           WHERE id=$1`,
          [member.id]
        );
        await tx.query("UPDATE public.profiles SET active=true WHERE id=$1 AND role='vendor'", [
          member.profile_id,
        ]);
        await tx.query(
          `INSERT INTO public.vendor_events(vendor_id,actor_id,subject_id,action)
           VALUES ($1,$2,$2,'owner_activated')`,
          [member.vendor_id, member.profile_id]
        );
        return { accepted: true };
      });
    },

    async login(email, password) {
      if (Buffer.byteLength(password, 'utf8') > 72) throw new Error('Invalid password');
      const sessionId = randomUUID();
      const { data, error } = await anonymousAuth.signInWithPassword({
        email,
        password,
        vendorSessionId: sessionId,
      });
      if (error || !data?.session?.access_token || !data.user?.email_confirmed_at) {
        throw new Error('Unable to sign in as a vendor owner');
      }
      return { ...data.session, user: data.user, session_id: sessionId };
    },

    async revokeLoginSession(token) {
      const { sub, session_id: sessionId } = verifyAccessToken(token);
      await db.query(
        'UPDATE public.auth_sessions SET revoked_at=now() WHERE vendor_session_id=$1 AND user_id=$2 AND revoked_at IS NULL',
        [sessionId, sub]
      );
    },

    async findByPhone(phone) {
      const { rows } = await db.query(
        'SELECT id, phone, email, app_metadata FROM public.app_users WHERE phone IN ($1, substr($1, 2)) LIMIT 1',
        [phone]
      );
      return rows[0] ?? null;
    },

    async createStaff(phone, name, password, operation) {
      const passwordHash = await hashPassword(password);
      return db.transaction(async (tx) => {
        const {
          rows: [user],
        } = await tx.query(
          `INSERT INTO public.app_users (phone, email_confirmed, password_hash, app_metadata, user_metadata)
           VALUES ($1, true, $2, $3::jsonb, $4::jsonb)
           RETURNING id`,
          [
            phone,
            passwordHash,
            JSON.stringify({
              role: 'vendor',
              vendor_platform: true,
              vendor_staff_operation: operation,
            }),
            JSON.stringify({ full_name: name }),
          ]
        );
        await tx.query(
          `INSERT INTO public.profiles (id, full_name, role, active)
           VALUES ($1, $2, 'vendor', true)
           ON CONFLICT (id) DO UPDATE SET full_name=excluded.full_name, role='vendor', active=true`,
          [user.id, name]
        );
        return { id: user.id };
      });
    },

    async setStaffPassword(id, password, operation) {
      const passwordHash = await hashPassword(password);
      await db.query(
        `UPDATE public.app_users
         SET password_hash=$2,
             app_metadata=app_metadata || jsonb_build_object('vendor_staff_operation', $3::text),
             session_version=session_version+1,
             updated_at=now()
         WHERE id=$1`,
        [id, passwordHash, operation]
      );
    },

    async staffLogin(phone, password) {
      if (Buffer.byteLength(password, 'utf8') > 72) throw new Error('Invalid password');
      const { rows } = await db.query(
        'SELECT * FROM public.app_users WHERE phone IN ($1, substr($1, 2)) LIMIT 1',
        [phone]
      );
      const row = rows[0];
      if (!row || row.banned || row.app_metadata?.vendor_platform !== true) {
        throw new Error('Staff sign-in failed');
      }
      const ok = await verifyPassword(password, row.password_hash);
      if (!ok) throw new Error('Staff sign-in failed');
      const sessionId = randomUUID();
      const refreshToken = await issueRefreshToken(row.id, {
        aal: 'aal1',
        vendorSessionId: sessionId,
        queryFn: (sql, params) => db.query(sql, params),
      });
      const session = buildSession(row, { aal: 'aal1', refreshToken });
      return { ...session, user: session.user, session_id: sessionId };
    },
  };
}
