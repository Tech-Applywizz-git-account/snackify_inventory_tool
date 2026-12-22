// Execute the existing trigger SQL in in-memory Postgres only, on a minimal fixture schema.
// This does not run GoTrue, the complete migration chain, or any external database.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('existing profile trigger with synthetic phone-only identities (in-memory SQL)', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE TYPE public.user_role AS ENUM ('staff', 'leadership', 'vendor');
      CREATE TABLE public.profiles (id uuid PRIMARY KEY, full_name text NOT NULL, role public.user_role, email text);
      CREATE SCHEMA auth;
      CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, phone text, raw_app_meta_data jsonb, raw_user_meta_data jsonb);
    `);
    await db.exec(await readFile(new URL('../../../supabase/migrations/0057_allow_vendor_email_domains.sql', import.meta.url), 'utf8'));
    await db.exec('CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user()');
    await db.query(`INSERT INTO auth.users VALUES ($1, NULL, $2, $3, $4)`, ['11111111-1111-4111-8111-111111111111', '+12025550101', { role: 'vendor' }, { full_name: 'Synthetic Staff' }]);
    const { rows } = await db.query('SELECT full_name, role, email FROM public.profiles');
    assert.deepEqual(rows, [{ full_name: 'Synthetic Staff', role: 'vendor', email: '' }]);
    // Existing trigger permits a phone-only vendor but stores empty email, not nullable email.
    for (const suffix of ['2', '3']) {
      await db.query('INSERT INTO auth.users VALUES ($1, NULL, $2, $3, $4)', [`${suffix.repeat(8)}-${suffix.repeat(4)}-4${suffix.repeat(3)}-8${suffix.repeat(3)}-${suffix.repeat(12)}`, `+1202555010${suffix}`, { role: 'vendor' }, { full_name: 'Synthetic Staff' }]);
    }
    await assert.rejects(db.query('INSERT INTO auth.users VALUES ($1, NULL, $2, $3, $4)', ['44444444-4444-4444-8444-444444444444', '+12025550104', { role: 'vendor' }, { full_name: 'Synthetic Fourth Staff' }]), /maximum of 3 Vendor accounts/);
    // Employee domain rule remains intact when role is not server-provided vendor.
    await assert.rejects(db.query('INSERT INTO auth.users VALUES ($1, $2, NULL, $3, $4)', ['55555555-5555-4555-8555-555555555555', 'employee@example.com', {}, { full_name: 'Synthetic Employee' }]), /Signups restricted/);
  } finally { await db.close(); }
});
