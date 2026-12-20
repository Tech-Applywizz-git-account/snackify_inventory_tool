import { supabaseAdmin } from '../lib/supabase.js';
import { verifyAccessToken } from '../lib/jwtSession.js';

/**
 * Validates Authorization: Bearer <jwt> (Snackify JWT) and loads profile onto req.user.
 */
export async function authMiddleware(req, res, next) {
  try {
    if (
      req.path === '/guest-meal/accept' ||
      req.path === '/api/guest-meal/accept' ||
      req.originalUrl?.split('?')[0] === '/api/guest-meal/accept'
    ) {
      return next();
    }

    const header = req.header('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing bearer token' });

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }

    const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
    if (userErr || !userData?.user) {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }
    // getUser already rejects JWT when session_version (sv) mismatches

    let { data: profile, error: profileErr } = await supabaseAdmin
      .from('profiles')
      .select('id, full_name, preferred_name, role, active, meals_blocked')
      .eq('id', userData.user.id)
      .single();

    if (profileErr && /meals_blocked/i.test(profileErr.message || '')) {
      const retry = await supabaseAdmin
        .from('profiles')
        .select('id, full_name, preferred_name, role, active')
        .eq('id', userData.user.id)
        .single();
      profile = retry.data ? { ...retry.data, meals_blocked: false } : null;
      profileErr = retry.error;
    }

    if (profileErr || !profile) {
      return res.status(403).json({ error: 'No profile found for user' });
    }

    if (!profile.active) {
      return res.status(403).json({ error: 'Account is disabled.' });
    }

    if (payload.scope === 'guest' && profile.role !== 'guest') {
      return res.status(403).json({ error: 'Guest token cannot access a staff account.' });
    }
    // Dedicated external owners cannot inherit legacy employee/vendor API access.
    if (userData.user.app_metadata?.vendor_platform === true && !req.path.startsWith('/vendor-platform/')) {
      return res.status(403).json({ error: 'Use Vendor access for this account.', code: 'VENDOR_ACCESS_ONLY' });
    }

    req.user = {
      id: userData.user.id,
      email: userData.user.email,
      ...profile,
      meals_blocked: Boolean(profile.meals_blocked),
      aal: payload.aal || 'aal1',
      scope: payload.scope || null,
    };
    req.jwt = token;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Unauthenticated' });
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: `Requires role: ${roles.join(', ')}` });
    }
    next();
  };
}

/** Service token for office print agent (PRINT_AGENT_TOKEN). */
export function printAgentAuth(req, res, next) {
  const expected = process.env.PRINT_AGENT_TOKEN;
  if (!expected) {
    return res.status(503).json({ error: 'PRINT_AGENT_TOKEN not configured' });
  }
  const header = req.header('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : req.header('x-print-agent-token');
  if (!token || token !== expected) {
    return res.status(401).json({ error: 'Invalid print agent token' });
  }
  next();
}
