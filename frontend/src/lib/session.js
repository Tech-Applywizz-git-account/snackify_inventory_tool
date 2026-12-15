/**
 * Local session store replacing supabase.auth for the AWS/RDS cutover.
 * Session shape matches former Supabase session: { access_token, refresh_token, user }.
 */
const STORAGE_KEY = 'snackify.session';
const API_BASE = import.meta.env.VITE_API_BASE_URL || '';

const listeners = new Set();

function read() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function write(session) {
  if (!session) localStorage.removeItem(STORAGE_KEY);
  else localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  for (const fn of listeners) {
    try {
      fn(session ? 'SIGNED_IN' : 'SIGNED_OUT', session);
    } catch {
      /* ignore */
    }
  }
}

export const sessionStore = {
  async getSession() {
    return { data: { session: read() }, error: null };
  },
  async setSession(session) {
    write(session);
    return { data: { session }, error: null };
  },
  async signOut() {
    const current = read();
    if (current?.refresh_token) {
      try {
        await fetch(`${API_BASE}/api/auth/logout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: current.refresh_token }),
        });
      } catch {
        /* best-effort revoke */
      }
    }
    write(null);
    return { error: null };
  },
  async refreshSession() {
    const current = read();
    if (!current?.refresh_token) {
      return { data: { session: null }, error: { message: 'No refresh token' } };
    }
    try {
      const res = await fetch(`${API_BASE}/api/auth/refresh`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(current.access_token ? { Authorization: `Bearer ${current.access_token}` } : {}),
        },
        body: JSON.stringify({ refresh_token: current.refresh_token }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        write(null);
        return { data: { session: null }, error: { message: body.error || 'Refresh failed' } };
      }
      const next = {
        access_token: body.access_token,
        refresh_token: body.refresh_token,
        token_type: body.token_type || 'bearer',
        expires_in: body.expires_in,
        user: body.user || current.user,
      };
      write(next);
      return { data: { session: next }, error: null };
    } catch (err) {
      return { data: { session: null }, error: { message: err.message } };
    }
  },
  onAuthStateChange(cb) {
    listeners.add(cb);
    return {
      data: {
        subscription: {
          unsubscribe() {
            listeners.delete(cb);
          },
        },
      },
    };
  },
};
