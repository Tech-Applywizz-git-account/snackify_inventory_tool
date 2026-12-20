import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
export const ADMIN_ID='11111111-1111-4111-8111-111111111111';
export const OWNER_A='22222222-2222-4222-8222-222222222222';
export const OWNER_B='33333333-3333-4333-8333-333333333333';
export const SESSION_A='44444444-4444-4444-8444-444444444444';
export const SESSION_B='55555555-5555-4555-8555-555555555555';
export async function operationsDatabase() {
  const db=new PGlite();
  try {
  await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    CREATE TABLE profiles(id uuid PRIMARY KEY,full_name text,email text,role text,active boolean DEFAULT true,meals_blocked boolean DEFAULT false);
    CREATE TABLE auth.users(id uuid PRIMARY KEY,raw_app_meta_data jsonb,email_confirmed_at timestamptz);
    CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid);
    CREATE TABLE meal_bookings(user_id uuid,meal_date date,choice text,UNIQUE(user_id,meal_date));
    CREATE TABLE employee_cafeteria_preferences(user_id uuid PRIMARY KEY,shift text);
  `);
  await db.exec(await readFile(new URL('../fixtures/legacy-vendor/0061_vendor_business_memberships.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../fixtures/legacy-vendor/0062_vendor_service_allocation.sql',import.meta.url),'utf8'));
  return db;
  } catch(error) { await db.close(); throw error; }
}
export function sqlClient(db) {
  return {async rpc(name,params={}) {
    if(!/^[a-z_]+$/.test(name))throw new Error('Invalid fixture function');
    try{const entries=Object.entries(params);const result=await db.query(`SELECT public.${name}(${entries.map(([k],i)=>`${k} => $${i+1}`).join(',')}) AS data`,entries.map(([,v])=>v));return{data:result.rows[0]?.data,error:null};}
    catch(error){return{data:null,error};}
  }};
}
export async function seededOperationsDatabase() {
  const db=await operationsDatabase();
  await db.query('INSERT INTO profiles(id,full_name,email,role) VALUES($1,$2,$3,$4),($5,$6,$7,$8),($9,$10,$11,$12)',[ADMIN_ID,'Admin','admin@example.com','leadership',OWNER_A,'Owner A','a@example.com','vendor',OWNER_B,'Owner B','b@example.com','vendor']);
  for(const id of [OWNER_A,OWNER_B])await db.query('INSERT INTO auth.users VALUES($1,$2,now())',[id,{role:'vendor',vendor_platform:true}]);
  const vendors=[];
  for(const [id,name] of [[OWNER_A,'Cedar Kitchen'],[OWNER_B,'Harbor Kitchen']]){
    const r=await db.query('SELECT vendor_create_business($1,$2,$3,$4,$5) AS data',[id,name,name,`${id}@example.com`,ADMIN_ID]);
    vendors.push(r.rows[0].data.vendor);
    await db.query('SELECT vendor_claim_acceptance($1,$2)',[id,ADMIN_ID]);
    await db.query('SELECT vendor_activate_owner($1,$2)',[id,ADMIN_ID]);
  }
  await db.query('INSERT INTO auth.sessions VALUES($1,$2),($3,$4)',[SESSION_A,OWNER_A,SESSION_B,OWNER_B]);
  return{db,vendors};
}
