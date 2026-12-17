/**
 * Query deduplicated Telegram chat IDs for users matching the given profile roles.
 * Avoids PostgREST embedded-table filters (e.g. profiles.role) that fail on RDS db.js.
 */
export async function getTelegramChatIdsByRoles(supabaseAdmin, roles) {
  const { data: roleProfiles, error: profErr } = await supabaseAdmin
    .from('profiles')
    .select('id')
    .in('role', roles);
  if (profErr) throw profErr;

  const userIds = (roleProfiles || []).map((p) => p.id).filter(Boolean);
  if (userIds.length === 0) return [];

  const { data: mappings, error: mapErr } = await supabaseAdmin
    .from('telegram_user_map')
    .select('telegram_chat_id')
    .in('user_id', userIds);
  if (mapErr) throw mapErr;

  return [...new Set((mappings || []).map((m) => m.telegram_chat_id).filter(Boolean))];
}
