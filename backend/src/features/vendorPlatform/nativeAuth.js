import { randomBytes } from 'node:crypto';
import { vendorError } from './service.js';
export function jwtSessionId(jwt) {
  try {
    const id = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).session_id;
    return /^[0-9a-f-]{36}$/i.test(id) ? id : null;
  } catch {
    return null;
  }
}
export function createNativeVendorAuth(admin, anonymousClient, { stagingMailboxes } = {}) {
  const checked = (result) => {
    if (result.error) throw result.error;
    return result.data;
  };
  const checkStagingMailbox=email=>{
    if(stagingMailboxes&&!stagingMailboxes.has(email.toLowerCase()))
      throw vendorError(403,'FORBIDDEN','Use an approved staging test mailbox.');
  };
  return {
    async findByEmail(email) {
      for (let page = 1; ; page++) {
        const { users } = checked(await admin.auth.admin.listUsers({ page, perPage: 500 }));
        const match = users.find((u) => u.email?.toLowerCase() === email);
        if (match || users.length < 500) return match;
      }
    },
    async findByPhone(phone) {
      for(let page=1;;page++){const {users}=checked(await admin.auth.admin.listUsers({page,perPage:500}));const found=users.find(u=>'+'+String(u.phone||'').replace(/^\+/, '')===phone);if(found||users.length<500)return found;}
    },
    async createStaff(phone,name,password,operation){return checked(await admin.auth.admin.createUser({phone:phone.slice(1),phone_confirm:true,password,app_metadata:{role:'vendor',vendor_platform:true,vendor_staff_operation:operation},user_metadata:{full_name:name}})).user;},
    async staffLogin(phone,password){const{user,session}=checked(await anonymousClient().auth.signInWithPassword({phone:phone.slice(1),password}));if(!user||!session?.access_token)throw new Error('Staff sign-in failed');return{user,...session,session_id:jwtSessionId(session.access_token)};},
    async setStaffPassword(id,password,operation){checked(await admin.auth.admin.updateUserById(id,{app_metadata:{vendor_staff_operation:operation}}));checked(await admin.auth.admin.updateUserById(id,{password,app_metadata:{vendor_staff_operation:operation}}));},
    async createOwner(email, name) {
      checkStagingMailbox(email);
      const result = await admin.auth.admin.createUser({
        email,
        password: randomBytes(48).toString('base64url'),
        email_confirm: false,
        app_metadata: { role: 'vendor', vendor_platform: true },
        user_metadata: { full_name: name },
      });
      if (result.error?.code === 'email_exists')
        throw vendorError(
          409,
          'IDENTITY_CONFLICT',
          'An account already uses this email. Ask an administrator to resolve it.'
        );
      return checked(result).user;
    },
    async deleteUser(id) {
      checked(await admin.auth.admin.deleteUser(id));
    },
    async generateInvitation(email) {
      checkStagingMailbox(email);
      const { properties } = checked(
        await admin.auth.admin.generateLink({ type: 'recovery', email })
      );
      return { token_hash: properties.hashed_token };
    },
    async verifyInvitation(tokenHash) {
      const { user, session } = checked(
        await anonymousClient().auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' })
      );
      if (!session?.access_token || !user) throw new Error('Invalid invitation');
      return { user, access_token: session.access_token };
    },
    async verifyRecovery(tokenHash) {
      const {user,session}=checked(await anonymousClient().auth.verifyOtp({token_hash:tokenHash,type:'recovery'}));
      if(!user || !session?.access_token) throw new Error('Invalid recovery');
      return {user,access_token:session.access_token};
    },
    async setPassword(id, password, operation) {
      if(operation)checked(await admin.auth.admin.updateUserById(id,{app_metadata:{vendor_recovery_operation:operation}}));
      checked(await admin.auth.admin.updateUserById(id, { password, email_confirm: true, ...(operation?{app_metadata:{vendor_recovery_operation:operation}}:{}) }));
    },
    async revokeLoginSession(token) {
      checked(await admin.auth.admin.signOut(token, 'local'));
    },
    async revokeInvitationSession(token) {
      checked(await admin.auth.admin.signOut(token, 'global'));
    },
    async login(email, password) {
      const { user, session } = checked(
        await anonymousClient().auth.signInWithPassword({ email, password })
      );
      if (!user?.email_confirmed_at || !session?.access_token) throw new Error('Unconfirmed');
      return { user, ...session, session_id: jwtSessionId(session.access_token) };
    },
  };
}
