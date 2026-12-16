import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase.js';

const router = Router();

router.get('/profile', async (req, res, next) => {
  try {
    let { data, error } = await supabaseAdmin
      .from('profiles')
      .select('id, full_name, preferred_name, role, email, active, meals_blocked')
      .eq('id', req.user.id)
      .maybeSingle();
    if (error && /meals_blocked/i.test(error.message || '')) {
      const retry = await supabaseAdmin
        .from('profiles')
        .select('id, full_name, preferred_name, role, email, active')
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
        email: z.string().email().optional(),
      })
      .strict();
    const patch = schema.parse(req.body || {});
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .update(patch)
      .eq('id', req.user.id)
      .select('id, full_name, preferred_name, role, email, active, meals_blocked')
      .maybeSingle();
    if (error) throw new Error(error.message);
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
