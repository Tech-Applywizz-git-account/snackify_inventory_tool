/**
 * Local session store replacing supabase.auth for the AWS/RDS cutover.
 * Session shape matches former Supabase session: { access_token, refresh_token, user }.
 * Seamlessly adopts existing browser Supabase sessions (`sb-*-auth-token`) on cutover
 * and exchanges them once via /api/auth/refresh into Snackify JWT sessions.
 */
const STORAGE_KEY = 'snackify.session';
const LEGACY_SUPABASE_KEY_RE = /^sb-[a-z0-9_-]+-auth-token$/i;
const API_BASE = import.meta.env.VITE_API_BASE_URL || '';

const listeners = new Set();
let refreshInFlight = null;

function decodeJwtPayload(token) {
  try {
    if (!token || typeof token !== 'string') return null;
    const part = token.split('.')[1];
    if (!part) return null;
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    return JSON.parse(atob(padded));
  } catch {
    return null;
  }
}

function isFreshSnackifyJwt(token) {
  const payload = decodeJwtPayload(token);
  if (!payload || payload.iss !== 'snackify') return false;
  if (typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now() + 30_000) {
    return false;
  }
  return true;
}

function listLegacySupabaseKeys() {
  const keys = [];
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && LEGACY_SUPABASE_KEY_RE.test(key)) {
        keys.push(key);
      }
    }
  } catch {
    /* ignore storage errors */
  }
  return keys;
}

function clearLegacySupabaseKeys() {
  for (const key of listLegacySupabaseKeys()) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  }
}

function normalizeSession(session) {
  if (!session || typeof session !== 'object') return null;
  if (session.user?.id) return session;
  const payload = decodeJwtPayload(session.access_token);
  if (payload?.sub) {
    return {
      ...session,
      user: {
        ...(session.user || {}),
        id: payload.sub,
        email: payload.email || session.user?.email || null,
      },
    };
  }
  return session;
}

function readLegacySupabaseSession() {
  for (const key of listLegacySupabaseKeys()) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const candidate = parsed?.currentSession || parsed;
      const payload = decodeJwtPayload(candidate?.access_token);
      const user = candidate?.user?.id
        ? candidate.user
        : payload?.sub
          ? { id: payload.sub, email: payload.email || null }
          : null;
      if (candidate?.refresh_token && user?.id) {
        return {
          access_token: candidate.access_token || '',
          refresh_token: candidate.refresh_token,
          token_type: candidate.token_type || 'bearer',
          expires_in: candidate.expires_in || 3600,
          user,
          _legacySupabase: true,
        };
      }
    } catch {
      /* ignore malformed entry */
    }
  }
  return null;
}

function read() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = normalizeSession(JSON.parse(raw));
      if (parsed?.user?.id || parsed?.refresh_token) return parsed;
    }
  } catch {
    return null;
  }
  const legacy = readLegacySupabaseSession();
  if (legacy) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(legacy));
    } catch {
      /* ignore */
    }
    return legacy;
  }
  return null;
}

function write(session) {
  if (!session) {
    localStorage.removeItem(STORAGE_KEY);
    clearLegacySupabaseKeys();
  } else {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  }
  for (const fn of listeners) {
    try {
      fn(session ? 'SIGNED_IN' : 'SIGNED_OUT', session);
    } catch {
      /* ignore */
    }
  }
}

async function withCrossTabLock(fn) {
  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    return navigator.locks.request('snackify-session-refresh', fn);
  }
  return fn();
}

async function doRefresh(startingRefreshToken) {
  return withCrossTabLock(async () => {
    const current = read();
    if (!current?.refresh_token) {
      return { data: { session: null }, error: { message: 'No refresh token' } };
    }
    // Another tab or concurrent caller already rotated this refresh token into a fresh Snackify JWT.
    if (
      startingRefreshToken &&
      current.refresh_token !== startingRefreshToken &&
      current.access_token &&
      isFreshSnackifyJwt(current.access_token)
    ) {
      return { data: { session: current }, error: null };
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
        const latest = read();
        // A reload or second tab may already have stored the rotated session.
        if (
          latest?.refresh_token &&
          latest.refresh_token !== startingRefreshToken &&
          latest.access_token
        ) {
          return { data: { session: latest }, error: null };
        }
        if (res.status === 400 || res.status === 401 || res.status === 403) {
          write(null);
        }
        return { data: { session: null }, error: { message: body.error || 'Refresh failed' } };
      }
      const next = normalizeSession({
        access_token: body.access_token,
        refresh_token: body.refresh_token,
        token_type: body.token_type || 'bearer',
        expires_in: body.expires_in,
        user: body.user || current.user,
      });
      clearLegacySupabaseKeys();
      write(next);
      return { data: { session: next }, error: null };
    } catch (err) {
      return { data: { session: null }, error: { message: err.message } };
    }
  });
}

export const sessionStore = {
  async getSession() {
    const current = read();
    if (!current) return { data: { session: null }, error: null };

    // Legacy Supabase JWTs or expired Snackify JWTs must be exchanged before API calls
    if (current.refresh_token && !isFreshSnackifyJwt(current.access_token)) {
      const refreshed = await sessionStore.refreshSession();
      if (refreshed.data?.session) {
        return { data: { session: refreshed.data.session }, error: null };
      }
      const after = read();
      if (!after) {
        return { data: { session: null }, error: refreshed.error || null };
      }
      return { data: { session: after }, error: null };
    }

    return { data: { session: current }, error: null };
  },
  async setSession(session) {
    const normalized = normalizeSession(session);
    if (normalized) clearLegacySupabaseKeys();
    write(normalized);
    return { data: { session: normalized }, error: null };
  },
  async signOut(opts = {}) {
    const current = read();
    if (opts?.scope !== 'local' && current?.refresh_token) {
      try {
        await fetch(`${API_BASE}/api/auth/logout`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(current.access_token && isFreshSnackifyJwt(current.access_token)
              ? { Authorization: `Bearer ${current.access_token}` }
              : {}),
          },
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
    if (!refreshInFlight) {
      const startingRefreshToken = read()?.refresh_token || null;
      refreshInFlight = doRefresh(startingRefreshToken).finally(() => {
        refreshInFlight = null;
      });
    }
    return refreshInFlight;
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
