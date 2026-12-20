import { createClient } from '@supabase/supabase-js';
import { createHash } from 'node:crypto';
export function createStaffCheckinStorage({ url, key, client, fetchImpl = fetch } = {}) {
  // Dedicated timeout client: do not change the shared Auth/Storage clients.
  const db =
    client ||
    createClient(url || 'http://localhost', key || 'noop', {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: (input, init = {}) =>
          fetchImpl(input, {
            ...init,
            signal: AbortSignal.any([
              ...(init.signal ? [init.signal] : []),
              AbortSignal.timeout(15000),
            ]),
          }),
      },
    });
  const bucket = db.storage.from('vendor-staff-checkins');
  async function privateBucket() {
    const { data, error } = await db.storage.getBucket('vendor-staff-checkins');
    if (error || data?.public !== false) throw Error('Private check-in bucket unavailable.');
  }
  async function download(path) {
    await privateBucket();
    const { data, error } = await bucket.download(path);
    if (error || !data || data.size > 5242880) throw Error('Private photo unavailable.');
    return Buffer.from(await data.arrayBuffer());
  }
  return {
    download,
    async upload(path, bytes) {
      await privateBucket();
      const { error } = await bucket.upload(path, bytes, {
        contentType: 'image/jpeg',
        upsert: false,
        cacheControl: '0',
      });
      if (error) {
        if (String(error.statusCode || error.status) !== '409')
          throw Error('Private photo upload failed.');
        const prior = await download(path);
        if (
          createHash('sha256').update(prior).digest('hex') !==
          createHash('sha256').update(bytes).digest('hex')
        )
          throw Error('Private photo collision.');
      }
    },
    async remove(path) {
      await privateBucket();
      const { error } = await bucket.remove([path]);
      if (error) throw Error('Photo cleanup failed.');
    },
  };
}
