import {createMealRatingClient} from './mealRatingClient.js';
import {createStaffCheckinClient} from './staffCheckinClient.js';
import {createWorkspaceClient} from './workspaceClient.js';
import {createMealScanClient} from './mealScanClient.js';
import {createStaffClient} from './staffClient.js';
import {createPaymentClient} from './paymentClient.js';
import {createInvoiceClient} from './invoiceClient.js';
import { createAllocationClient } from './allocationClient.js';
import { isPushSupported, unsubscribeFromPush } from '../../lib/push.js';
import { supabase } from '../../lib/supabase.js';
const base = import.meta.env.VITE_API_BASE_URL || '';
async function request(
  path,
  { body, authenticated = true, method, headers: extraHeaders = {}, binary = false } = {}
) {
  const headers = { ...(body instanceof FormData ? {} : {'Content-Type':'application/json'}), ...extraHeaders };
  if (authenticated) {
    const { data, error } = await supabase.auth.getSession();
    if (error || !data?.session) throw new Error('Sign in to continue.');
    headers.Authorization = `Bearer ${data.session.access_token}`;
  }
  const res = await fetch(`${base}${path}`, {
    method: method || (body ? 'POST' : 'GET'),
    headers,
    body: body ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined,
    cache: 'no-store',
  });
  if(binary && res.ok)return {blob:await res.blob()};
  const result = await res.json();
  const passwordVerificationFailed = path === '/api/vendor-platform/staff/change-password' && res.status === 401 && result.code === 'INVALID_CREDENTIALS' && result.error === 'Current password could not be verified.';
  if (!res.ok && authenticated && !passwordVerificationFailed && (res.status === 401 || result.code === 'VENDOR_ACCESS_DENIED')) {
    const {data}=await supabase.auth.getSession();
    if(data?.session?.user?.app_metadata?.vendor_platform===true && headers.Authorization === `Bearer ${data.session.access_token}`) await vendorSignOut();
  }
  if (!res.ok)
    throw Object.assign(new Error(result.error || 'Vendor access is unavailable.'), {
      status: res.status,
      code: result.code,
    });
  return result;
}
export async function vendorSignOut() {
  // A stashed impersonation session is also sensitive on an identity-mode switch.
  const {data}=await supabase.auth.getSession();
  if(data?.session?.user?.app_metadata?.vendor_platform===true){
    const response=await fetch(`${base}/api/vendor-platform/logout`,{method:'POST',headers:{Authorization:`Bearer ${data.session.access_token}`},cache:'no-store'});
    if(!response.ok && ![401,403,404].includes(response.status))throw new Error('Could not revoke vendor access. Please retry signing out.');
  }
  if(data?.session && isPushSupported()) await unsubscribeFromPush(data.session.access_token);
  sessionStorage.removeItem('snackify-impersonation-return');
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  if (error) throw new Error('Could not finish signing out. Please try again.');
}
export const vendorClient = {
  ...createMealRatingClient(request),
  ...createStaffCheckinClient(request),
  ...createWorkspaceClient(request),
  ...createMealScanClient(request),
  ...createStaffClient(request),
  ...createPaymentClient(request),
  ...createInvoiceClient(request),
  ...createAllocationClient(request),
  async recoveryStatus(id){return (await request(`/api/vendor-platform/admin/vendors/${id}/recovery`)).data;},
  async restartRecovery(id,body){return (await request(`/api/vendor-platform/admin/vendors/${id}/recovery/restart`,{body})).data;},
  async forgotPassword(email) {
    return request('/api/auth/vendor-platform/forgot-password',{authenticated:false,body:{email}});
  },
  async resetPassword(token_hash,password) {
    await vendorSignOut();
    return request('/api/auth/vendor-platform/reset-password',{authenticated:false,body:{token_hash,password}});
  },
  async login(email, password) {
    await vendorSignOut();
    const staffPhone=email.startsWith('+');
    const result = await request(staffPhone?'/api/auth/vendor-platform/staff/login':'/api/auth/vendor-platform/login', {
      authenticated: false,
      body: staffPhone?{phone:email,password}:{ identifier: email, password },
    });
    const { error } = await supabase.auth.setSession({
      access_token: result.access_token,
      refresh_token: result.refresh_token,
      ...(result.user ? { user: result.user } : {}),
    });
    if (error) {
      await supabase.auth.signOut({ scope: 'local' });
      throw new Error('Could not save your session. Please sign in again.');
    }
    return result;
  },
  async accept(token_hash, password) {
    await vendorSignOut();
    return request('/api/auth/vendor-platform/accept', {
      authenticated: false,
      body: { token_hash, password },
    });
  },
  async me() {
    return (await request('/api/vendor-platform/me')).data;
  },
  async list() {
    return (await request('/api/vendor-platform/admin/vendors')).data;
  },
  async invite(body) {
    return (await request('/api/vendor-platform/admin/vendors', { body })).data;
  },
  async resend(id) {
    return (
      await request(`/api/vendor-platform/admin/vendors/${encodeURIComponent(id)}/invitation`, {
        body: {},
      })
    ).data;
  },
};
