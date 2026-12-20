import pg from 'pg';
import { compactTableNames } from '../../../spikes/vendor-schema/staffOperationsRepository.mjs';

const productionProject = 'bshwmjrkweedetraukem';
const projectRefPattern = /^[a-z0-9]{20}$/;

// Require the API and SQL to target the same Supabase project.
export function compactConnection(env) {
  const sharedDatabaseUrl=env.DATABASE_URL || env.VENDOR_PRODUCTION_DATABASE_URL;
  const layout=env.VENDOR_SCHEMA_LAYOUT ?? (sharedDatabaseUrl ? 'compact-production'
    : env.VENDOR_STAGING_DATABASE_URL ? 'compact-staging' : 'legacy');
  if (layout==='legacy') return null;
  const production=layout==='compact-production';
  if (!production && layout!=='compact-staging') throw new Error('Unknown vendor schema layout.');
  const ref = production?productionProject:env.VENDOR_STAGING_PROJECT_REF;
  if (!production && (env.VERCEL_ENV === 'production' || !projectRefPattern.test(ref ?? '') || ref === productionProject)) {
    throw new Error('Choose an isolated Supabase staging project for the compact vendor schema.');
  }
  if(production && env.VERCEL_ENV && env.VERCEL_ENV!=='production') {
    throw new Error('The compact production schema requires a production deployment.');
  }
  const databaseUrl=production?sharedDatabaseUrl:env.VENDOR_STAGING_DATABASE_URL;
  const ca=production?env.VENDOR_PRODUCTION_DATABASE_CA:env.VENDOR_STAGING_DATABASE_CA;
  let database;
  let api;
  try {
    api = new URL(env.SUPABASE_URL);
    database = new URL(databaseUrl);
  } catch {
    throw new Error('Set the compact Supabase API and database URLs.');
  }
  const user = decodeURIComponent(database.username);
  const direct = database.hostname === `db.${ref}.supabase.co` && database.port === '5432';
  const pooler = database.hostname.endsWith('.pooler.supabase.com')
    && ['5432', '6543'].includes(database.port) && user.endsWith('.' + ref);
  if (api.origin !== `https://${ref}.supabase.co` || api.username || api.password
    || !['postgres:', 'postgresql:'].includes(database.protocol)
    || !(direct || pooler) || database.pathname !== '/postgres'
    || !user || !database.password || database.hash
    || [...database.searchParams].some(([key,value])=>key!=='sslmode'||value!=='verify-full')) {
    throw new Error('The vendor API and database must belong to the same Supabase project.');
  }
  return {
    host:database.hostname, port:Number(database.port), database:'postgres', user,
    password:decodeURIComponent(database.password), ssl:{
      rejectUnauthorized:true, ...(ca?{ca}:{}),
    },
    max:4, connectionTimeoutMillis:5000, idleTimeoutMillis:10000,
    statement_timeout:15000, lock_timeout:5000,
  };
}

export function createCompactDatabase(pool, { identityProvider = 'supabase' } = {}) {
  return {
    identityProvider,
    query:(sql, values = [])=>pool.query(sql,values),
    close:()=>pool.end(),
    async transaction(run) {
      const client=await pool.connect();
      let discard;
      try {
        await client.query('BEGIN');
        const result=await run({
          identityProvider,
          query:(sql, values=[])=>client.query(sql,values),
          exec:sql=>client.query(sql),
        });
        await client.query('COMMIT');
        return result;
      } catch (error) {
        try { await client.query('ROLLBACK'); }
        catch (rollbackError) { discard=rollbackError; }
        throw error;
      } finally {
        client.release(discard);
      }
    },
  };
}

export async function openCompactStagingDatabase(config,{officeProjection=false,authBridge=false,releaseActor=null} = {}) {
  const pool=new pg.Pool(config);
  pool.on('error',()=>console.error('[vendor staging] idle database connection failed'));
  const db=createCompactDatabase(pool);
  try {
    const {rows:[catalog]}=await db.query(`SELECT count(*)::int AS vendor_tables,
      count(*) FILTER (WHERE rowsecurity)::int AS restricted_tables,
      to_regclass('public.vendor_active_office_checkins') IS NOT NULL AS office_projection
      FROM pg_catalog.pg_tables WHERE schemaname='public' AND tablename=ANY($1::text[])`, [compactTableNames]);
    if (catalog.vendor_tables!==compactTableNames.length || catalog.restricted_tables!==compactTableNames.length || (officeProjection&&!catalog.office_projection)) {
      throw new Error('Install and verify the nine compact vendor tables in public before enabling the compact database mode.');
    }
    if(authBridge) {
      const {rows:[bridge]}=await db.query(`SELECT count(*)::int AS active_triggers
        FROM pg_catalog.pg_trigger WHERE tgrelid='auth.users'::regclass AND tgenabled='O'
          AND tgname IN ('compact_staging_auth_vendor_created','compact_staging_auth_vendor_password')`);
      if(bridge.active_triggers!==2)throw new Error('Install the isolated vendor Auth bridge before enabling staging sign-in.');
    }
    if(releaseActor){
      const actor=await db.query("SELECT 1 FROM public.profiles WHERE id=$1 AND active AND role='leadership'",[releaseActor]);
      if(!actor.rows.length)throw new Error('Use an active staging automation profile for count publication.');
    }
    return db;
  } catch (error) {
    await pool.end();
    throw error;
  }
}
