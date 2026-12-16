/**
 * Poll API for office LAN print agent (replaces Supabase Realtime).
 */
import { Router } from 'express';
import { supabaseAdmin } from '../lib/supabase.js';
import { printAgentAuth } from '../middleware/auth.js';

const router = Router();
router.use(printAgentAuth);

function orderFromTokenUsage(row, linkedRequest = null) {
  if (linkedRequest) {
    return {
      ...linkedRequest,
      tokens_charged: Math.abs(row.tokens_delta || 0),
      token_usage_id: row.id,
    };
  }
  const lines = Array.isArray(row.lines) ? row.lines : [];
  const raw = lines
    .map((line) => {
      const qty = line.qty ?? line.quantity ?? 1;
      const name = line.name || line.item || line.display_name || 'Item';
      return `${qty}x ${name}`;
    })
    .join(', ');
  return {
    id: row.ref_id || row.id,
    user_id: row.user_id,
    created_at: row.created_at,
    raw_text: raw || 'Token order',
    parsed_item: raw || 'Token order',
    tokens_charged: Math.abs(row.tokens_delta || 0),
    token_usage_id: row.id,
    lines,
  };
}

function istTodayDateString() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const m = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${m.year}-${m.month}-${m.day}`;
}

/** Pending cafeteria/token/meal print work. */
router.get('/pending', async (_req, res, next) => {
  try {
    const nowIso = new Date().toISOString();
    const recentCutoffIso = new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString();
    const todayIst = istTodayDateString();
    const [requests, tokens, meals] = await Promise.all([
      supabaseAdmin
        .from('requests')
        .select('*')
        .eq('status', 'pending')
        .or('print_status.is.null,print_status.eq.pending')
        .gte('created_at', recentCutoffIso)
        .order('updated_at', { ascending: false })
        .limit(20),
      supabaseAdmin
        .from('token_usage')
        .select('*')
        .eq('print_status', 'pending')
        .gte('created_at', recentCutoffIso)
        .order('created_at', { ascending: true })
        .limit(20),
      supabaseAdmin
        .from('meal_print_jobs')
        .select('*')
        .in('status', ['pending', 'queued'])
        .gte('meal_date', todayIst)
        .or(`scheduled_for.is.null,scheduled_for.lte.${nowIso}`)
        .order('created_at', { ascending: true })
        .limit(20),
    ]);

    if (requests.error) throw new Error(requests.error.message);
    if (tokens.error) throw new Error(tokens.error.message);
    if (meals.error) throw new Error(meals.error.message);

    const tokenRows = tokens.data || [];
    const requestIds = [
      ...new Set(
        tokenRows
          .filter((row) => row.ref_type === 'request' && row.ref_id)
          .map((row) => row.ref_id)
      ),
    ];
    let requestsById = new Map();
    if (requestIds.length) {
      const linked = await supabaseAdmin.from('requests').select('*').in('id', requestIds);
      if (!linked.error) {
        requestsById = new Map((linked.data || []).map((row) => [row.id, row]));
      }
    }

    const token_usage = tokenRows.map((row) => ({
      ...row,
      source_order: orderFromTokenUsage(row, requestsById.get(row.ref_id) || null),
    }));

    res.json({
      ok: true,
      requests: requests.data || [],
      token_usage,
      meal_print_jobs: meals.data || [],
      ts: nowIso,
    });
  } catch (err) {
    next(err);
  }
});

/** Load filtered bookings + profile map for a meal_print_job (AWS API mode). */
router.get('/meal-job/:id/bookings', async (req, res, next) => {
  try {
    const { data: job, error: jobErr } = await supabaseAdmin
      .from('meal_print_jobs')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    if (jobErr) throw new Error(jobErr.message);
    if (!job) return res.status(404).json({ error: 'Print job not found' });

    let bookings = [];
    if (job.print_type === 'reprint' && job.booking_user_id) {
      const { data, error } = await supabaseAdmin
        .from('meal_bookings')
        .select(
          'id, user_id, choice, token_number, cabin_name, print_count, meal_date, onion_slices, tokens_charged, booked_at, is_guest, guest_name'
        )
        .eq('user_id', job.booking_user_id)
        .eq('meal_date', job.meal_date)
        .neq('choice', 'skip')
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (data) bookings = [data];
    } else {
      const { data, error } = await supabaseAdmin
        .from('meal_bookings')
        .select(
          'id, user_id, choice, token_number, cabin_name, print_count, meal_date, onion_slices, tokens_charged, booked_at, is_guest, guest_name'
        )
        .eq('meal_date', job.meal_date)
        .eq('cabin_name', job.cabin_name)
        .neq('choice', 'skip')
        .order('token_number');
      if (error) throw new Error(error.message);
      bookings = data || [];

      if (bookings.length > 0) {
        const userIds = [...new Set(bookings.map((b) => b.user_id).filter(Boolean))];
        const { data: prefs } = await supabaseAdmin
          .from('employee_cafeteria_preferences')
          .select('user_id, shift')
          .in('user_id', userIds);
        const nightShiftUserIds = new Set(
          (prefs || []).filter((p) => p.shift === 'night').map((p) => p.user_id)
        );
        const isNightBatch = job.print_type === 'night_cabin_batch';
        bookings = bookings.filter((b) =>
          isNightBatch ? nightShiftUserIds.has(b.user_id) : !nightShiftUserIds.has(b.user_id)
        );
      }
    }

    const profileMap = {};
    const userIds = [...new Set(bookings.map((b) => b.user_id).filter(Boolean))];
    if (userIds.length) {
      const { data: profiles } = await supabaseAdmin
        .from('profiles')
        .select('id, full_name, preferred_name, employee_code')
        .in('id', userIds);
      for (const p of profiles || []) profileMap[p.id] = p;
    }

    res.json({ ok: true, bookings, profileMap });
  } catch (err) {
    next(err);
  }
});

/** Atomic claim/rollback/reprint-ack for individual meal_bookings. */
router.post('/meal-booking/claim', async (req, res, next) => {
  try {
    const { id, meal_date, cabin_name } = req.body || {};
    if (!id || !meal_date || !cabin_name) {
      return res.status(400).json({ error: 'id, meal_date, and cabin_name required' });
    }
    const { data, error } = await supabaseAdmin
      .from('meal_bookings')
      .update({ print_count: 1, last_printed_at: new Date().toISOString() })
      .eq('id', id)
      .eq('meal_date', meal_date)
      .eq('cabin_name', cabin_name)
      .eq('print_count', 0)
      .select('id, print_count, last_printed_at')
      .maybeSingle();
    if (error) throw new Error(error.message);
    res.json({ ok: true, claimed: Boolean(data) });
  } catch (err) {
    next(err);
  }
});

router.post('/meal-booking/rollback', async (req, res, next) => {
  try {
    const { id } = req.body || {};
    if (!id) return res.status(400).json({ error: 'id required' });
    const { error } = await supabaseAdmin
      .from('meal_bookings')
      .update({ print_count: 0, last_printed_at: null })
      .eq('id', id)
      .eq('print_count', 1);
    if (error) throw new Error(error.message);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/meal-booking/reprint-ack', async (req, res, next) => {
  try {
    const { id, next_count } = req.body || {};
    if (!id) return res.status(400).json({ error: 'id required' });
    const count = Math.max(1, Number(next_count) || 1);
    const { error } = await supabaseAdmin
      .from('meal_bookings')
      .update({ print_count: count, last_printed_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw new Error(error.message);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/**
 * Atomic claim: pending → printing. Prevents duplicate print when multiple agents poll.
 */
router.post('/claim', async (req, res, next) => {
  try {
    const { kind, id } = req.body || {};
    if (!kind || !id) return res.status(400).json({ error: 'kind and id required' });

    if (kind === 'request') {
      const { data, error } = await supabaseAdmin
        .from('requests')
        .update({ print_status: 'printing' })
        .eq('id', id)
        .or('print_status.is.null,print_status.eq.pending')
        .select('id')
        .maybeSingle();
      if (error) throw new Error(error.message);
      return res.json({ ok: true, claimed: Boolean(data) });
    }
    if (kind === 'token_usage') {
      const { data, error } = await supabaseAdmin
        .from('token_usage')
        .update({ print_status: 'printing' })
        .eq('id', id)
        .eq('print_status', 'pending')
        .select('id')
        .maybeSingle();
      if (error) throw new Error(error.message);
      return res.json({ ok: true, claimed: Boolean(data) });
    }
    if (kind === 'meal_print_job') {
      const { data, error } = await supabaseAdmin
        .from('meal_print_jobs')
        .update({ status: 'printing' })
        .eq('id', id)
        .in('status', ['pending', 'queued'])
        .select('id')
        .maybeSingle();
      if (error) throw new Error(error.message);
      return res.json({ ok: true, claimed: Boolean(data) });
    }
    return res.status(400).json({ error: 'Unknown kind' });
  } catch (err) {
    next(err);
  }
});

router.post('/ack', async (req, res, next) => {
  try {
    const { kind, id, status = 'printed' } = req.body || {};
    if (!kind || !id) return res.status(400).json({ error: 'kind and id required' });

    if (kind === 'request') {
      const { error } = await supabaseAdmin
        .from('requests')
        .update({ print_status: status, printed_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw new Error(error.message);
    } else if (kind === 'token_usage') {
      const { error } = await supabaseAdmin
        .from('token_usage')
        .update({
          print_status: status,
          printed_at: status === 'printed' ? new Date().toISOString() : undefined,
          print_error: status === 'failed' ? req.body?.error || null : null,
        })
        .eq('id', id);
      if (error) throw new Error(error.message);
    } else if (kind === 'meal_print_job') {
      const patch = {
        status,
        ...(status === 'completed' || status === 'printed'
          ? { completed_at: new Date().toISOString(), retryable: false }
          : {}),
        ...(req.body?.token_count != null ? { token_count: Number(req.body.token_count) } : {}),
        ...(req.body?.error_message !== undefined ? { error_message: req.body.error_message } : {}),
        ...(req.body?.retryable !== undefined ? { retryable: Boolean(req.body.retryable) } : {}),
      };
      const { error } = await supabaseAdmin
        .from('meal_print_jobs')
        .update(patch)
        .eq('id', id);
      if (error) throw new Error(error.message);
    } else {
      return res.status(400).json({ error: 'Unknown kind' });
    }

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/** Receipt design for agent (table may not exist on all installs). */
router.get('/receipt-design', async (_req, res) => {
  try {
    const { data, error } = await supabaseAdmin.from('receipt_design').select('*').limit(1).maybeSingle();
    if (error) return res.json({ ok: true, design: null });
    res.json({ ok: true, design: data });
  } catch {
    res.json({ ok: true, design: null });
  }
});

export default router;
