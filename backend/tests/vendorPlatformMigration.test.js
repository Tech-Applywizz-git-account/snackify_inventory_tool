import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('prepared membership migration: atomic creation, unique membership, native session scoping and RLS isolation', async () => {
  const db = new PGlite();
  const admin = '11111111-1111-4111-8111-111111111111';
  const owner = '22222222-2222-4222-8222-222222222222';
  const sid = '33333333-3333-4333-8333-333333333333';
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      CREATE SCHEMA auth; GRANT USAGE ON SCHEMA public,auth TO authenticated,service_role;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      CREATE TYPE public.user_role AS ENUM ('staff','leadership','vendor');
      CREATE TABLE public.profiles (id uuid PRIMARY KEY,full_name text,email text,role public.user_role,active boolean NOT NULL DEFAULT true);
      ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
      GRANT ALL ON public.profiles TO authenticated;
      CREATE POLICY profiles_read ON public.profiles FOR SELECT TO authenticated USING (true);
      CREATE POLICY profiles_self_update ON public.profiles FOR UPDATE TO authenticated USING(id=auth.uid());
      CREATE TABLE auth.users(id uuid PRIMARY KEY,raw_app_meta_data jsonb,email_confirmed_at timestamptz);
      CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid REFERENCES auth.users);
      CREATE TABLE public.products(id integer); INSERT INTO public.products VALUES(1);
      ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
      GRANT SELECT ON public.products TO authenticated;
      CREATE POLICY products_read ON public.products FOR SELECT TO authenticated USING(true);
      CREATE VIEW public.v_request_queue AS SELECT * FROM public.products;
      GRANT SELECT ON public.v_request_queue TO authenticated,service_role,anon;
    `);
    await db.query('INSERT INTO public.profiles VALUES($1,$2,$3,$4,true),($5,$6,$7,$8,true)', [admin,'Admin','admin@example.com','leadership',owner,'Owner','owner@example.com','vendor']);
    await db.query('INSERT INTO auth.users VALUES($1,$2,now()),($3,$4,now())',[owner,{role:'vendor',vendor_platform:true},admin,{role:'leadership'}]);
    await db.exec(await readFile(new URL('./fixtures/legacy-vendor/0061_vendor_business_memberships.sql', import.meta.url), 'utf8'));
    const create = await db.query('SELECT public.vendor_create_business($1,$2,$3,$4,$5) AS result',[owner,'Cedar Kitchen','Owner','owner@example.com',admin]);
    assert.equal(create.rows[0].result.membership.status,'pending');
    assert.equal((await db.query('SELECT active FROM profiles WHERE id=$1',[owner])).rows[0].active,false);
    await assert.rejects(db.query('INSERT INTO vendor_memberships(vendor_id,profile_id,role) VALUES($1,$2,$3)',[create.rows[0].result.vendor.id,owner,'owner']), /duplicate key/);
    assert.equal((await db.query('SELECT vendor_claim_acceptance($1,$2) AS claimed',[owner,sid])).rows[0].claimed,true);
    assert.equal((await db.query('SELECT vendor_claim_acceptance($1,$2) AS claimed',[owner,admin])).rows[0].claimed,false);
    await db.query('SELECT vendor_activate_owner($1,$2)',[owner,sid]);
    assert.equal((await db.query('SELECT vendor_owner_context($1,$2) AS result',[owner,sid])).rows[0].result,null);
    await db.query('INSERT INTO auth.sessions VALUES($1,$2)',[sid,owner]);
    assert.equal((await db.query('SELECT vendor_owner_context($1,$2) AS result',[owner,sid])).rows[0].result.vendor.name,'Cedar Kitchen');
    await db.query('DELETE FROM auth.sessions WHERE id=$1',[sid]);
    assert.equal((await db.query('SELECT vendor_owner_context($1,$2) AS result',[owner,sid])).rows[0].result,null);
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[owner]);
    await db.exec('SET ROLE authenticated');
    assert.deepEqual((await db.query('SELECT * FROM products')).rows,[]);
    assert.deepEqual((await db.query('SELECT * FROM v_request_queue')).rows,[]);
    assert.equal((await db.query('SELECT * FROM profiles')).rows.length,1);
    assert.equal((await db.query('UPDATE profiles SET active=false RETURNING id')).rows.length,0);
    await assert.rejects(db.query('SELECT * FROM vendors'),/permission denied/);
    await assert.rejects(db.query('SELECT vendor_activate_owner($1,$2)',[owner,sid]),/permission denied/);
    await db.exec('RESET ROLE');
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[admin]);
    await db.exec('SET ROLE authenticated');
    assert.equal((await db.query('SELECT * FROM products')).rows.length,1);
    assert.equal((await db.query('SELECT * FROM v_request_queue')).rows.length,1);
    // The backend service role is distinct from authenticated in production.
    await db.exec('RESET ROLE');
    await db.query("SELECT set_config('request.jwt.claim.sub','',false)");
    await db.exec('SET ROLE service_role');
    assert.deepEqual((await db.query('SELECT * FROM v_request_queue')).rows,[{id:1}]);
    // Even a privileged client must not bypass the view's identity barrier.
    await db.exec('RESET ROLE');
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[owner]);
    await db.exec('SET ROLE service_role');
    assert.deepEqual((await db.query('SELECT * FROM v_request_queue')).rows,[]);
    await db.exec('RESET ROLE');
    await db.query("SELECT set_config('request.jwt.claim.sub','',false)");
    await db.exec('SET ROLE anon');
    await assert.rejects(db.query('SELECT * FROM v_request_queue'),/permission denied.*is_vendor_platform_identity/);

  } finally { await db.close(); }
});
