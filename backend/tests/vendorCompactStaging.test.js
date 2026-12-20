import assert from 'node:assert/strict';
import test from 'node:test';
import { compactConnection, createCompactDatabase } from '../src/features/vendorPlatform/compactStagingDatabase.js';

const ref='demostagingprojectxx';
const isolated={
  VENDOR_SCHEMA_LAYOUT:'compact-staging',
  VENDOR_STAGING_PROJECT_REF:ref,
  SUPABASE_URL:`https://${ref}.supabase.co`,
  VENDOR_STAGING_DATABASE_URL:`postgresql://test-user:fictional@db.${ref}.supabase.co:5432/postgres`,
};

test('compact staging requires matching Supabase targets and verified TLS',()=>{
  assert.equal(compactConnection({}),null);
  assert.equal(compactConnection({VENDOR_SCHEMA_LAYOUT:'legacy'}),null);
  assert.equal(compactConnection(isolated).ssl.rejectUnauthorized,true);
  assert.equal(compactConnection({
    ...isolated,VENDOR_STAGING_DATABASE_URL:`postgresql://test-user.${ref}:fictional@aws-0-test.pooler.supabase.com:5432/postgres`,
  }).port,5432);
  for(const change of [
    {VERCEL_ENV:'production'},
    {VENDOR_STAGING_PROJECT_REF:'bshwmjrkweedetraukem'},
    {SUPABASE_URL:'https://another-project.supabase.co'},
    {VENDOR_STAGING_DATABASE_URL:'postgresql://user:fictional@localhost:5432/postgres'},
    {VENDOR_STAGING_DATABASE_URL:isolated.VENDOR_STAGING_DATABASE_URL+'?sslmode=disable'},
  ])assert.throws(()=>compactConnection({...isolated,...change}),/isolated|staging project|same Supabase project/);
});

test('compact repository transactions use one client and release it after rollback',async()=>{
  const calls=[];
  const failure=Error('repository failure');
  const db=createCompactDatabase({connect:async()=>({
    query:async sql=>{calls.push(sql);},
    release:error=>calls.push(error?'discard':'release'),
  })});
  await assert.rejects(db.transaction(async client=>{
    await client.query('UPDATE');
    throw failure;
  }),failure);
  assert.deepEqual(calls,['BEGIN','UPDATE','ROLLBACK','release']);
  calls.length=0;
  assert.equal(await db.transaction(async client=>{await client.query('SELECT');return 9;}),9);
  assert.deepEqual(calls,['BEGIN','SELECT','COMMIT','release']);
});

test('compact production defaults to the known production database locally and in production',()=>{
 const production='bshwmjrkweedetraukem';
 const config={NODE_ENV:'production', VERCEL_ENV:'production',
   SUPABASE_URL:'https://'+production+'.supabase.co',
   VENDOR_PRODUCTION_DATABASE_URL:'postgresql://test-user:fictional@db.'+production+'.supabase.co:5432/postgres'};
 assert.equal(compactConnection(config).ssl.rejectUnauthorized,true);
 assert.equal(compactConnection({...config,NODE_ENV:'development',VERCEL_ENV:undefined}).ssl.rejectUnauthorized,true);
 assert.equal(compactConnection({...config,VENDOR_PRODUCTION_DATABASE_URL:undefined,DATABASE_URL:config.VENDOR_PRODUCTION_DATABASE_URL}).ssl.rejectUnauthorized,true);
 assert.throws(()=>compactConnection({...config,VERCEL_ENV:'preview'}),/production deployment/);
 assert.throws(()=>compactConnection({...config,VENDOR_PRODUCTION_DATABASE_URL:isolated.VENDOR_STAGING_DATABASE_URL}),/same Supabase project/);
});
