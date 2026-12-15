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

/** Pending cafeteria/token/meal print work. */
router.get('/pending', async (_req, res, next) => {
  try {
    const [requests, tokens, meals] = await Promise.all([
      supabaseAdmin
        .from('requests')
        .select('*')
        .eq('status', 'pending')
        .order('updated_at', { ascending: false })
        .limit(20),
      supabaseAdmin
        .from('token_usage')
        .select('*')
        .eq('print_status', 'pending')
        .order('created_at', { ascending: true })
        .limit(20),
      supabaseAdmin
        .from('meal_print_jobs')
        .select('*')
        .in('status', ['pending', 'queued'])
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
      ts: new Date().toISOString(),
    });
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
      const { error } = await supabaseAdmin
        .from('meal_print_jobs')
        .update({ status, printed_at: new Date().toISOString() })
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
