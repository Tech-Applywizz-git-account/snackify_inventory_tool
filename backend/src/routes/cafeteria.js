import { Router } from 'express';
import { supabaseAdmin } from '../lib/supabase.js';
import { postLeaveAlertToTeams } from '../lib/teams.js';
import { requireRole } from '../middleware/auth.js';
import { attachTokenPrice, loadCatalog } from '../lib/tokens.js';
import { applyCafeteriaDiscount, applyDiscounts, updateDiscount } from '../lib/cafeteriaDiscounts.js';
import {
  attachSpecialsToItems,
  getItemSpecial,
  getUserClaimedCounts,
  isWithinAvailabilityWindow,
  mergeSpecialMeta,
  upsertItemSpecial,
} from '../lib/cafeteriaSpecials.js';

const router = Router();

// GET /api/cafeteria/theme — active UI theme ('default' | 'christmas')
router.get('/theme', async (_req, res) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('app_settings')
      .select('value')
      .eq('key', 'ui_theme')
      .maybeSingle();
    if (error) return res.json({ theme: 'christmas' });
    const theme = data?.value?.theme === 'default' ? 'default' : 'christmas';
    res.json({ theme });
  } catch {
    res.json({ theme: 'christmas' });
  }
});

// PATCH /api/cafeteria/theme — leadership/admin/facility_manager
router.patch('/theme', requireRole('leadership', 'admin', 'facility_manager'), async (req, res, next) => {
  try {
    const theme = req.body?.theme === 'christmas' ? 'christmas' : 'default';
    const { error } = await supabaseAdmin
      .from('app_settings')
      .upsert(
        {
          key: 'ui_theme',
          value: { theme },
          updated_by: req.user?.id || null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'key' }
      );
    if (error) throw error;
    res.json({ theme });
  } catch (e) {
    next(e);
  }
});

// GET /api/cafeteria/items — all authenticated users
// Returns only employee-safe items (visible_to_employees = true or null for legacy rows).
// Finance, equipment, and internal-supply records are excluded.
router.get('/items', async (req, res, next) => {
  try {
    const includeScheduled = req.query.include_scheduled === 'true';
    const { data, error } = await supabaseAdmin
      .from('cafeteria_items')
      .select('*')
      .eq('available', true)
      .neq('visible_to_employees', false)
      .order('sort_order', { ascending: true });
    if (error) throw error;
    const now = new Date();
    const withSpecials = await attachSpecialsToItems(supabaseAdmin, data || []);
    const visibleItems = includeScheduled
      ? withSpecials
      : withSpecials.filter((row) => isWithinAvailabilityWindow(row, now));
    const claimedMap = await getUserClaimedCounts(supabaseAdmin, req.user?.id, visibleItems);
    const catalog = await loadCatalog().catch(() => []);
    const priced = visibleItems.map((row) => {
      const withPrice = attachTokenPrice(row, catalog);
      const maxPerUser = row.max_per_user != null ? Number(row.max_per_user) : null;
      const bookedCount = claimedMap[row.id] || 0;
      const remainingQuota =
        maxPerUser != null && maxPerUser > 0 ? Math.max(0, maxPerUser - bookedCount) : null;
      return {
        ...withPrice,
        user_booked_count: bookedCount,
        remaining_user_quota: remainingQuota,
      };
    });
    res.json(await applyDiscounts(priced));
  } catch (e) {
    next(e);
  }
});

// GET /api/cafeteria/discounts — staff pricing controls use the same catalog
router.get('/discounts', requireRole('office_boy', 'facility_manager', 'leadership', 'admin'), async (_req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('cafeteria_items')
      .select('*')
      .neq('visible_to_employees', false)
      .order('sort_order', { ascending: true });
    if (error) throw error;
    const catalog = await loadCatalog().catch(() => []);
    const priced = (data || []).map((row) => attachTokenPrice(row, catalog));
    res.json(await applyDiscounts(priced));
  } catch (e) {
    next(e);
  }
});

router.patch('/discounts/:id', requireRole('facility_manager', 'leadership', 'admin'), async (req, res, next) => {
  try {
    const { enabled = false, discount_coins = 0 } = req.body || {};
    const coins = Number(discount_coins);
    if (typeof enabled !== 'boolean' || !Number.isInteger(coins) || coins < 0) {
      return res.status(400).json({ error: 'enabled must be boolean and discount_coins must be a non-negative integer' });
    }
    const { data, error } = await supabaseAdmin
      .from('cafeteria_items')
      .select('*')
      .eq('id', req.params.id)
      .single();
    if (error) throw error;
    const catalog = await loadCatalog().catch(() => []);
    const priced = attachTokenPrice(data, catalog);
    const discount = await updateDiscount(req.params.id, { enabled, discount_coins: coins }, priced.token_price);
    res.json(await applyCafeteriaDiscount(priced, { items: { [req.params.id]: discount } }));
  } catch (e) {
    next(e);
  }
});

// POST /api/cafeteria/items — leadership only
router.post('/items', requireRole('leadership', 'admin', 'office_boy'), async (req, res, next) => {
  try {
    const {
      item_name,
      display_name,
      category = 'food',
      emoji = '🍽️',
      description = '',
      tags = [],
      coin_price,
      stock_quantity = 0,
      frontend_name,
      sandwich_type = 'regular',
      is_special_occasion = false,
      occasion_tag = null,
      available_from = null,
      available_until = null,
      max_per_user = null,
      limit_window = 'campaign',
    } = req.body;
    const itemName = String(item_name || '').trim();
    const frontName = String(frontend_name || display_name || itemName).trim();
    const coinPrice = Number(coin_price);
    const stockQuantity = Number(stock_quantity);
    const parsedMaxPerUser =
      max_per_user === null || max_per_user === undefined || max_per_user === ''
        ? null
        : Number(max_per_user);
    const normalizedWindow = ['campaign', 'daily', 'weekly'].includes(limit_window)
      ? limit_window
      : 'campaign';

    if (!itemName || !frontName || !category) {
      return res.status(400).json({ error: 'item_name, frontend_name, and category are required' });
    }
    if (!Number.isInteger(coinPrice) || coinPrice < 0) {
      return res.status(400).json({ error: 'coin_price must be a non-negative integer' });
    }
    if (!Number.isInteger(stockQuantity) || stockQuantity < 0) {
      return res.status(400).json({ error: 'stock_quantity must be a non-negative integer' });
    }
    if (parsedMaxPerUser !== null && (!Number.isInteger(parsedMaxPerUser) || parsedMaxPerUser <= 0)) {
      return res.status(400).json({ error: 'max_per_user must be a positive integer or empty' });
    }

    const skuCode = `CAF_${itemName.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '')}`;
    const { data, error } = await supabaseAdmin
      .from('cafeteria_items')
      .insert({
        item_name: itemName,
        display_name: String(display_name || frontName).trim(),
        frontend_name: frontName,
        category,
        emoji,
        description,
        tags,
        available: true,
        orderable: true,
        stock_today: stockQuantity,
        stock_servings: stockQuantity,
        sandwich_type,
        visible_to_employees: true,
      })
      .select()
      .single();
    if (error) throw error;

    let specialRow = null;
    if (
      is_special_occasion ||
      parsedMaxPerUser !== null ||
      available_from ||
      available_until ||
      occasion_tag
    ) {
      specialRow = await upsertItemSpecial(supabaseAdmin, data.id, {
        is_special_occasion: Boolean(is_special_occasion),
        occasion_tag: occasion_tag ? String(occasion_tag).trim() : null,
        available_from: available_from || null,
        available_until: available_until || null,
        max_per_user: parsedMaxPerUser,
        limit_window: normalizedWindow,
      });
    }

    const { error: tokenError } = await supabaseAdmin.from('token_items').upsert(
      {
        sku_code: skuCode,
        display_name: frontName,
        kind: category === 'meal' ? 'meal' : 'snack',
        tokens: coinPrice,
        aliases: [itemName, frontName],
        cafeteria_item_id: data.id,
        active: true,
      },
      { onConflict: 'sku_code' }
    );
    if (tokenError) throw tokenError;

    const catalog = await loadCatalog().catch(() => []);
    res.status(201).json(attachTokenPrice(mergeSpecialMeta(data, specialRow), catalog));
  } catch (e) {
    next(e);
  }
});

// PATCH /api/cafeteria/items/:id
// stock_today + stock_note: office_boy / facility_manager / leadership
// all other fields: leadership only
router.patch(
  '/items/:id',
  requireRole('office_boy', 'facility_manager', 'leadership', 'admin'),
  async (req, res, next) => {
    try {
      const isLeadership = ['leadership', 'admin'].includes(req.user.role);
      // Non-leadership can only update stock fields
      const stockOnly = ['stock_today', 'stock_note', 'stock_servings'];
      const fullAllowed = [
        'item_name',
        'display_name',
        'category',
        'emoji',
        'description',
        'available',
        'orderable',
        'tags',
        'sort_order',
        'stock_today',
        'stock_note',
        'stock_servings',
        'servings_per_unit',
        'unit_label',
        'pack_weight',
        'supplier',
        'sides_option',
        'dependencies',
      ];
      const specialFields = [
        'is_special_occasion',
        'occasion_tag',
        'available_from',
        'available_until',
        'max_per_user',
        'limit_window',
        'quota_reset_at',
      ];
      const allowed = isLeadership ? fullAllowed : stockOnly;
      const update = Object.fromEntries(
        Object.entries(req.body).filter(([k]) => allowed.includes(k))
      );
      const specialUpdate = isLeadership
        ? Object.fromEntries(Object.entries(req.body).filter(([k]) => specialFields.includes(k)))
        : {};

      // Auto-reset per-user quotas when re-enabling an unavailable item or scheduling a new available_from
      if (isLeadership && (update.available === true || specialUpdate.available_from !== undefined || req.body?.reset_quotas === true)) {
        const [{ data: existingItem }, existingSpecial] = await Promise.all([
          supabaseAdmin
            .from('cafeteria_items')
            .select('available')
            .eq('id', req.params.id)
            .maybeSingle(),
          getItemSpecial(supabaseAdmin, req.params.id),
        ]);

        const wasDisabled = existingItem && existingItem.available === false && update.available === true;
        const scheduleChanged =
          specialUpdate.available_from !== undefined &&
          specialUpdate.available_from !== existingSpecial?.available_from;

        if ((wasDisabled || scheduleChanged || req.body?.reset_quotas === true) && !specialUpdate.quota_reset_at) {
          specialUpdate.quota_reset_at = new Date().toISOString();
        }
      }

      let itemData = null;
      if (Object.keys(update).length > 0) {
        const { data, error } = await supabaseAdmin
          .from('cafeteria_items')
          .update(update)
          .eq('id', req.params.id)
          .select()
          .single();
        if (error) throw error;
        itemData = data;
      } else {
        const { data, error } = await supabaseAdmin
          .from('cafeteria_items')
          .select('*')
          .eq('id', req.params.id)
          .single();
        if (error) throw error;
        itemData = data;
      }

      let specialRow = null;
      if (Object.keys(specialUpdate).length > 0) {
        specialRow = await upsertItemSpecial(supabaseAdmin, req.params.id, specialUpdate);
      } else {
        specialRow = await getItemSpecial(supabaseAdmin, req.params.id);
      }
      res.json(mergeSpecialMeta(itemData, specialRow));
    } catch (e) {
      next(e);
    }
  }
);

// DELETE /api/cafeteria/items/:id — leadership/admin/facility_manager
router.delete(
  '/items/:id',
  requireRole('leadership', 'admin', 'facility_manager'),
  async (req, res, next) => {
    try {
      const { id } = req.params;
      await supabaseAdmin.from('token_items').delete().eq('cafeteria_item_id', id);
      const { error } = await supabaseAdmin.from('cafeteria_items').delete().eq('id', id);
      if (error) {
        // Fallback to soft-hide if referenced by a foreign key
        const { error: hideErr } = await supabaseAdmin
          .from('cafeteria_items')
          .update({ available: false, orderable: false, visible_to_employees: false })
          .eq('id', id);
        if (hideErr) throw hideErr;
        return res.json({ ok: true, soft_deleted: true });
      }
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  }
);

// POST /api/cafeteria/items/:id/reset-quotas — start a fresh booking round for an item
router.post(
  '/items/:id/reset-quotas',
  requireRole('leadership', 'admin', 'facility_manager'),
  async (req, res, next) => {
    try {
      const { data: itemData, error: itemErr } = await supabaseAdmin
        .from('cafeteria_items')
        .select('*')
        .eq('id', req.params.id)
        .single();
      if (itemErr) throw itemErr;

      const specialRow = await upsertItemSpecial(supabaseAdmin, req.params.id, {
        quota_reset_at: new Date().toISOString(),
      });
      res.json(mergeSpecialMeta(itemData, specialRow));
    } catch (e) {
      next(e);
    }
  }
);

// DELETE /api/cafeteria/items/:id — leadership/admin/facility_manager
router.delete(
  '/items/:id',
  requireRole('leadership', 'admin', 'facility_manager'),
  async (req, res, next) => {
    try {
      const { id } = req.params;
      await supabaseAdmin.from('token_items').delete().eq('cafeteria_item_id', id);
      const { error } = await supabaseAdmin.from('cafeteria_items').delete().eq('id', id);
      if (error) {
        // Fallback to soft-hide if referenced by a foreign key
        const { error: hideErr } = await supabaseAdmin
          .from('cafeteria_items')
          .update({ available: false, orderable: false, visible_to_employees: false })
          .eq('id', id);
        if (hideErr) throw hideErr;
        return res.json({ ok: true, soft_deleted: true });
      }
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  }
);

// ── GET /api/cafeteria/self-pickup-status ─────────────────────────────────────
// Returns whether OB is on leave right now (determines self-pickup mode)
router.get('/self-pickup-status', async (_req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('v_today_leave')
      .select('id, ob_user_id, ob_name, leave_type, half_day_slot, leave_date')
      .limit(1)
      .maybeSingle();
    if (error) throw error;

    if (data) {
      res.json({
        is_self_pickup_day: true,
        ob_name: data.ob_name,
        leave_type: data.leave_type,
        half_day_slot: data.half_day_slot || null,
        message:
          data.leave_type === 'full_day'
            ? `${data.ob_name} is on leave today — Self pickup only`
            : `${data.ob_name} is on leave this ${data.half_day_slot} — Self pickup only`,
      });
    } else {
      res.json({ is_self_pickup_day: false });
    }
  } catch (e) {
    next(e);
  }
});

// ── POST /api/cafeteria/ob-leave — OB applies leave (self-approval) ──────────
router.post('/ob-leave', requireRole('office_boy', 'facility_manager'), async (req, res, next) => {
  try {
    const { leave_date, leave_type, half_day_slot, reason } = req.body;
    if (!leave_date || !leave_type) {
      return res.status(400).json({ error: 'leave_date and leave_type are required' });
    }
    if (leave_type === 'half_day' && !half_day_slot) {
      return res
        .status(400)
        .json({ error: 'half_day_slot (morning/afternoon) required for half day leave' });
    }

    const { data, error } = await supabaseAdmin
      .from('ob_leave')
      .insert({
        ob_user_id: req.user.id,
        leave_date,
        leave_type,
        half_day_slot: leave_type === 'half_day' ? half_day_slot : null,
        reason: reason || null,
      })
      .select()
      .single();
    if (error) throw error;

    // Notify leadership via Teams
    const obName = req.user.preferred_name || req.user.full_name || 'Office Boy';
    postLeaveAlertToTeams({
      ob_name: obName,
      leave_date: leave_date,
      leave_type: leave_type,
      half_day_slot: half_day_slot || null,
      reason: reason || null,
    }).catch(() => {});

    // Push to all employees if it's today
    const today = new Date().toISOString().slice(0, 10);
    if (leave_date === today) {
      const { sendPushToUsers } = await import('./push.js');
      const { data: empRows } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .eq('role', 'employee');
      if (empRows?.length) {
        const slotTxt = leave_type === 'full_day' ? 'today' : `this ${half_day_slot}`;
        sendPushToUsers(
          empRows.map((u) => u.id),
          {
            title: '🏃 Self-Pickup Mode Active',
            body: `${obName} is on leave ${slotTxt}. Come collect your orders from the pantry.`,
            url: '/',
            tag: 'self-pickup-day',
          }
        ).catch(() => {});
      }
    }

    res.status(201).json(data);
  } catch (e) {
    next(e);
  }
});

// ── GET /api/cafeteria/ob-leave — OB views their own leave records ────────────
router.get(
  '/ob-leave',
  requireRole('office_boy', 'facility_manager', 'leadership'),
  async (req, res, next) => {
    try {
      const isLeadership = req.user.role === 'leadership';
      let q = supabaseAdmin
        .from('ob_leave')
        .select('*, profiles(full_name)')
        .order('leave_date', { ascending: false })
        .limit(30);
      if (!isLeadership) q = q.eq('ob_user_id', req.user.id);
      const { data, error } = await q;
      if (error) throw error;
      res.json(data || []);
    } catch (e) {
      next(e);
    }
  }
);

// ── DELETE /api/cafeteria/ob-leave/:id — OB cancels own leave ────────────────
router.delete(
  '/ob-leave/:id',
  requireRole('office_boy', 'facility_manager'),
  async (req, res, next) => {
    try {
      const { error } = await supabaseAdmin
        .from('ob_leave')
        .delete()
        .eq('id', req.params.id)
        .eq('ob_user_id', req.user.id); // Can only delete own leave
      if (error) throw error;
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  }
);

export default router;
