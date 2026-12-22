/**
 * Helpers for special-occasion cafeteria items (stored in cafeteria_item_specials),
 * availability windows, and configurable per-user booking limits.
 */

const WINDOW_LABELS = {
  campaign: 'per event',
  daily: 'per day',
  weekly: 'per week',
};

const SPECIAL_DEFAULTS = {
  is_special_occasion: false,
  occasion_tag: null,
  available_from: null,
  available_until: null,
  max_per_user: null,
  limit_window: 'campaign',
  quota_reset_at: null,
};

export function mergeSpecialMeta(item, specialRow) {
  if (!item) return item;
  return {
    ...item,
    is_special_occasion: Boolean(specialRow?.is_special_occasion ?? false),
    occasion_tag: specialRow?.occasion_tag ?? null,
    available_from: specialRow?.available_from ?? null,
    available_until: specialRow?.available_until ?? null,
    max_per_user: specialRow?.max_per_user ?? null,
    limit_window: specialRow?.limit_window || 'campaign',
    quota_reset_at: specialRow?.quota_reset_at ?? null,
  };
}

export async function attachSpecialsToItems(supabaseAdmin, items = []) {
  if (!items.length) return items;
  const ids = items.map((i) => i.id).filter(Boolean);
  if (!ids.length) return items.map((i) => mergeSpecialMeta(i, null));

  const { data, error } = await supabaseAdmin
    .from('cafeteria_item_specials')
    .select('*')
    .in('cafeteria_item_id', ids);

  if (error) {
    console.warn('[cafeteriaSpecials] specials lookup skipped:', error.message);
    return items.map((i) => mergeSpecialMeta(i, null));
  }

  const map = new Map((data || []).map((row) => [row.cafeteria_item_id, row]));
  return items.map((item) => mergeSpecialMeta(item, map.get(item.id)));
}

export async function getItemSpecial(supabaseAdmin, itemId) {
  if (!itemId) return { ...SPECIAL_DEFAULTS };
  const { data, error } = await supabaseAdmin
    .from('cafeteria_item_specials')
    .select('*')
    .eq('cafeteria_item_id', itemId)
    .maybeSingle();

  if (error || !data) return { ...SPECIAL_DEFAULTS };
  return data;
}

export async function upsertItemSpecial(supabaseAdmin, itemId, fields = {}) {
  if (!itemId) return null;
  const payload = {
    cafeteria_item_id: itemId,
    ...fields,
    updated_at: new Date().toISOString(),
  };
  const { data, error } = await supabaseAdmin
    .from('cafeteria_item_specials')
    .upsert(payload, { onConflict: 'cafeteria_item_id' })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export function isWithinAvailabilityWindow(item, now = new Date()) {
  if (!item) return true;
  const ts = now.getTime();
  if (item.available_from) {
    const from = new Date(item.available_from).getTime();
    if (!Number.isNaN(from) && ts < from) return false;
  }
  if (item.available_until) {
    const until = new Date(item.available_until).getTime();
    if (!Number.isNaN(until) && ts > until) return false;
  }
  return true;
}

export function getWindowStartDate(limitWindow, now = new Date()) {
  if (limitWindow === 'daily') {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    return start;
  }
  if (limitWindow === 'weekly') {
    const start = new Date(now);
    const day = start.getDay(); // 0 = Sun, 1 = Mon...
    const diffToMonday = day === 0 ? -6 : 1 - day;
    start.setDate(start.getDate() + diffToMonday);
    start.setHours(0, 0, 0, 0);
    return start;
  }
  return null;
}

export function getEffectiveQuotaCutoff(item, now = new Date()) {
  const candidates = [];
  const winStart = getWindowStartDate(item?.limit_window || 'campaign', now);
  if (winStart) candidates.push(winStart.getTime());

  if (item?.available_from) {
    const fromMs = new Date(item.available_from).getTime();
    if (!Number.isNaN(fromMs)) candidates.push(fromMs);
  }
  if (item?.quota_reset_at) {
    const resetMs = new Date(item.quota_reset_at).getTime();
    if (!Number.isNaN(resetMs)) candidates.push(resetMs);
  }

  if (!candidates.length) return null;
  return new Date(Math.max(...candidates));
}

export async function getUserClaimedCounts(supabaseAdmin, userId, items = []) {
  if (!userId || !items.length) return {};
  const itemIds = items.map((i) => i.id).filter(Boolean);
  if (!itemIds.length) return {};

  const { data, error } = await supabaseAdmin
    .from('cafeteria_item_claims')
    .select('cafeteria_item_id, quantity, claimed_at')
    .eq('user_id', userId)
    .eq('status', 'active')
    .in('cafeteria_item_id', itemIds);

  if (error) {
    console.warn('[cafeteriaSpecials] claims lookup skipped:', error.message);
    return {};
  }

  const now = new Date();
  const windowStarts = new Map();
  for (const item of items) {
    if (!windowStarts.has(item.id)) {
      windowStarts.set(item.id, getEffectiveQuotaCutoff(item, now));
    }
  }

  const counts = {};
  for (const row of data || []) {
    const start = windowStarts.get(row.cafeteria_item_id);
    if (start && new Date(row.claimed_at) < start) continue;
    counts[row.cafeteria_item_id] = (counts[row.cafeteria_item_id] || 0) + Number(row.quantity || 0);
  }
  return counts;
}

export async function validateSpecialItemBooking(supabaseAdmin, userId, itemRow, requestedQty) {
  if (!itemRow) return itemRow;
  const special = await getItemSpecial(supabaseAdmin, itemRow.id);
  const enriched = mergeSpecialMeta(itemRow, special);
  const label = enriched.frontend_name || enriched.display_name || enriched.item_name || 'this item';

  if (!isWithinAvailabilityWindow(enriched)) {
    throw new Error(`${label} is not currently available for booking.`);
  }

  const maxPerUser = enriched.max_per_user != null ? Number(enriched.max_per_user) : null;
  if (maxPerUser == null || !Number.isFinite(maxPerUser) || maxPerUser <= 0) return enriched;

  const counts = await getUserClaimedCounts(supabaseAdmin, userId, [enriched]);
  const alreadyBooked = counts[enriched.id] || 0;
  if (alreadyBooked + requestedQty > maxPerUser) {
    const winLabel = WINDOW_LABELS[enriched.limit_window || 'campaign'] || 'per event';
    const remaining = Math.max(0, maxPerUser - alreadyBooked);
    if (remaining === 0) {
      throw new Error(
        `Limit reached for ${label}: you have already booked ${alreadyBooked} of ${maxPerUser} allowed ${winLabel}.`
      );
    }
    throw new Error(
      `Limit exceeded for ${label}: max ${maxPerUser} ${winLabel} (${remaining} remaining for you).`
    );
  }
  return enriched;
}

export async function recordSpecialItemClaims(supabaseAdmin, userId, requestId, itemEntries = []) {
  if (!userId || !requestId || !itemEntries.length) return;
  const rows = itemEntries
    .filter((e) => e?.itemRow?.id && (e.itemRow.max_per_user != null || e.itemRow.is_special_occasion))
    .map((e) => ({
      cafeteria_item_id: e.itemRow.id,
      user_id: userId,
      request_id: requestId,
      quantity: Math.max(1, Number(e.qty) || 1),
      status: 'active',
    }));

  if (!rows.length) return;
  const { error } = await supabaseAdmin.from('cafeteria_item_claims').insert(rows);
  if (error) {
    console.warn('[cafeteriaSpecials] failed to record claims:', error.message);
  }
}

export async function releaseSpecialItemClaims(supabaseAdmin, requestId) {
  if (!requestId) return;
  const { error } = await supabaseAdmin
    .from('cafeteria_item_claims')
    .update({ status: 'released' })
    .eq('request_id', requestId)
    .eq('status', 'active');
  if (error) {
    console.warn('[cafeteriaSpecials] failed to release claims:', error.message);
  }
}
