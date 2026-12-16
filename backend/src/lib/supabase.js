/**
 * Compatibility shim: former Supabase admin/anon clients now talk to RDS via pg
 * and local JWT/TOTP auth. Call sites keep importing from this module.
 */
import { authAdmin, authAnon, authAsUser } from './authAdmin.js';
import { db } from './db.js';
import { billsStorageBucket } from './s3Bills.js';

function createDataClient() {
  return {
    from: (table) => db.from(table),
    rpc: (fn, args) => db.rpc(fn, args),
    storage: {
      from: (bucket) => {
        if (bucket === 'bills') return billsStorageBucket();
        return {
          async upload() {
            return { data: null, error: { message: `Unknown storage bucket: ${bucket}` } };
          },
          getPublicUrl() {
            return { data: { publicUrl: '' } };
          },
        };
      },
    },
  };
}

const data = createDataClient();

export const supabaseAdmin = {
  ...data,
  auth: authAdmin,
};

export const supabaseAnon = {
  ...data,
  auth: authAnon,
};

export function supabaseAsUser(jwt) {
  const scoped = authAsUser(jwt);
  return {
    ...data,
    auth: scoped.auth,
  };
}
