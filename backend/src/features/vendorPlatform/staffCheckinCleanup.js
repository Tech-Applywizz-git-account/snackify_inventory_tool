export async function cleanupStaffCheckinPhotos({ repo, storage, limit = 25 }) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 25)
    throw Error('Cleanup limit must be 1–25.');
  const rows = await repo.cleanupClaim(limit);
  let deleted = 0,
    failed = 0;
  for (const row of rows) {
    try {
      await storage.remove(row.object_path);
      if (await repo.cleanupFinish(row.upload_id, row.cleanup_token)) deleted++;
      else failed++;
    } catch {
      failed++;
    }
  }
  return { claimed: rows.length, deleted, failed };
}
