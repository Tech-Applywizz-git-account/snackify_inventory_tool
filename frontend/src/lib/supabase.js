/**
 * Compatibility shim — Supabase JS removed for AWS cutover.
 * Auth → local sessionStore; profiles/prefs → /api/me/*; bills → API + S3.
 */
import { sessionStore } from './session.js';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '';

async function api(path, options = {}, _retried = false) {
  const { data: sessWrap } = await sessionStore.getSession();
  const token = sessWrap?.session?.access_token;
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  if (res.status === 401 && !_retried) {
    const refreshed = await sessionStore.refreshSession();
    if (refreshed?.data?.session?.access_token) {
      return api(path, options, true);
    }
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { data: null, error: { message: body.error || res.statusText } };
  }
  return { data: body.data !== undefined ? body.data : body, error: null };
}

function profilesBuilder() {
  const state = { mode: 'select', patch: null };
  const builder = {
    select() {
      return builder;
    },
    update(patch) {
      state.mode = 'update';
      state.patch = patch;
      return builder;
    },
    eq() {
      return builder;
    },
    async maybeSingle() {
      if (state.mode === 'update') {
        return api('/api/me/profile', {
          method: 'PATCH',
          body: JSON.stringify(state.patch || {}),
        });
      }
      return api('/api/me/profile');
    },
    async single() {
      return builder.maybeSingle();
    },
    then(resolve, reject) {
      return builder.maybeSingle().then(resolve, reject);
    },
  };
  return builder;
}

function preferencesBuilder() {
  const state = { mode: 'select', row: null };
  const builder = {
    select() {
      return builder;
    },
    upsert(row) {
      state.mode = 'upsert';
      state.row = row;
      return builder;
    },
    eq() {
      return builder;
    },
    async maybeSingle() {
      if (state.mode === 'upsert') {
        return api('/api/me/preferences', {
          method: 'PUT',
          body: JSON.stringify(state.row || {}),
        });
      }
      return api('/api/me/preferences');
    },
    then(resolve, reject) {
      return builder.maybeSingle().then(resolve, reject);
    },
  };
  return builder;
}

export const supabase = {
  auth: {
    ...sessionStore,
    refreshSession: () => sessionStore.refreshSession(),
  },
  from(table) {
    if (table === 'profiles') return profilesBuilder();
    if (table === 'employee_cafeteria_preferences') return preferencesBuilder();
    if (table === 'inventory' || table === 'transactions') {
      return {
        select() {
          const chain = {
            order() {
              return chain;
            },
            limit: async () => ({
              data: [],
              error: { message: `${table} direct access removed — use API routes` },
            }),
            then(resolve, reject) {
              return Promise.resolve({
                data: [],
                error: { message: `${table} direct access removed — use API routes` },
              }).then(resolve, reject);
            },
          };
          return chain;
        },
      };
    }
    throw new Error(`[supabase-shim] Unsupported table "${table}" — use Express API`);
  },
  storage: {
    from(bucket) {
      if (bucket !== 'bills') {
        throw new Error(`Unknown storage bucket: ${bucket}`);
      }
      return {
        async upload(_path, file) {
          const { data: sessWrap } = await sessionStore.getSession();
          const token = sessWrap?.session?.access_token;
          const form = new FormData();
          form.append('file', file);
          // Object key is generated server-side — never send client path
          const res = await fetch(`${API_BASE}/api/bills/browser-upload`, {
            method: 'POST',
            headers: token ? { Authorization: `Bearer ${token}` } : {},
            body: form,
          });
          const body = await res.json().catch(() => ({}));
          if (!res.ok) return { data: null, error: { message: body.error || res.statusText } };
          return {
            data: { path: body.path, publicUrl: body.publicUrl },
            error: null,
          };
        },

        getPublicUrl(path) {
          const base = import.meta.env.VITE_BILLS_PUBLIC_BASE_URL || '';
          return {
            data: {
              publicUrl: base ? `${base.replace(/\/$/, '')}/${path}` : path,
            },
          };
        },
      };
    },
  },
};
