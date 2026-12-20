import { Router } from 'express';
import { z } from 'zod';
import { getPool } from '../lib/db.js';
import { supabaseAdmin } from '../lib/supabase.js';

const router = Router();

router.get('/profile', async (req, res, next) => {
  try {
    let { data, error } = await supabaseAdmin
      .from('profiles')
      .select('id, full_name, preferred_name, role, email, active, meals_blocked, employee_code')
      .eq('id', req.user.id)
      .maybeSingle();
    if (error && /meals_blocked/i.test(error.message || '')) {
      const retry = await supabaseAdmin
        .from('profiles')
        .select('id, full_name, preferred_name, role, email, active, employee_code')
        .eq('id', req.user.id)
        .maybeSingle();
      data = retry.data ? { ...retry.data, meals_blocked: false } : null;
      error = retry.error;
    }
    if (error) throw new Error(error.message);
    res.json({ data });
  } catch (err) {
    next(err);
  }
});

router.patch('/profile', async (req, res, next) => {
  try {
    const schema = z
      .object({
        full_name: z.string().optional(),
        preferred_name: z.string().optional(),
        employee_code: z
          .string()
          .trim()
          .min(1)
          .max(32)
          .transform((value) => value.toUpperCase())
          .optional(),
        email: z.string().email().optional(),
      })
      .strict();
    const patch = schema.parse(req.body || {});
    const entries = Object.entries(patch).filter(([, value]) => value !== undefined);
    if (!entries.length) {
      const { data, error } = await supabaseAdmin
        .from('profiles')
        .select('id, full_name, preferred_name, role, email, active, meals_blocked, employee_code')
        .eq('id', req.user.id)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return res.json({ data });
    }
    const client = await getPool().connect();
    let data;
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [req.user.id]);
      const setClause = entries.map(([col], idx) => `"${col}" = $${idx + 1}`).join(', ');
      const values = entries.map(([, val]) => val);
      values.push(req.user.id);
      const result = await client.query(
        `UPDATE public.profiles
         SET ${setClause}
         WHERE id = $${values.length}
         RETURNING id, full_name, preferred_name, role, email, active, meals_blocked, employee_code`,
        values
      );
      await client.query('COMMIT');
      data = result.rows[0] || null;
    } catch (txErr) {
      await client.query('ROLLBACK').catch(() => {});
      throw txErr;
    } finally {
      client.release();
    }
    res.json({ data });
  } catch (err) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.message });
    next(err);
  }
});

router.get('/preferences', async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('employee_cafeteria_preferences')
      .select('*')
      .eq('user_id', req.user.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    res.json({ data });
  } catch (err) {
    next(err);
  }
});

router.put('/preferences', async (req, res, next) => {
  try {
    const row = { ...(req.body || {}), user_id: req.user.id };
    const { data, error } = await supabaseAdmin
      .from('employee_cafeteria_preferences')
      .upsert(row, { onConflict: 'user_id' })
      .select('*')
      .maybeSingle();
    if (error) throw new Error(error.message);
    res.json({ data });
  } catch (err) {
    next(err);
  }
});

/** Presigned / proxy upload path for bills (SPA). */
router.post('/bills/upload-url', async (_req, res) => {
  // Browser uploads go through authenticated multipart on bills router (S3).
  res.status(501).json({
    error: 'Use POST /api/bills/browser-upload with multipart file field "file".',
    upload_path: '/api/bills/browser-upload',
  });
});

export default router;
