import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { createVendorAllocationService } from '../src/features/vendorPlatform/allocationService.js';
import { createAllocationRepository } from '../src/features/vendorPlatform/allocationRepository.js';
import { seededOperationsDatabase, sqlClient, ADMIN_ID, OWNER_A } from './helpers/vendorOperationsFixture.js';

const admin = { id: ADMIN_ID, role: 'leadership', aal: 'aal1' };
const timing = { publish_time: '20:30', publish_day_offset: -1, response_time: '21:30', response_day_offset: -1, start_time: '13:00', end_time: '14:00', confirmed: true };
const schedule = (vendor, dates = {}) => ({ weekday: 3, shift: 'day', vendor_id: vendor, effective_from: '2099-11-25', effective_to: '2099-11-25', expected_version: 0, lines: [{ choice: 'veg', rate_paise: 10000, extra_qty: 2 }, { choice: 'non_veg', rate_paise: 12500, extra_qty: 0 }], timing, ...dates });
async function fixture() {
  const f = await seededOperationsDatabase();
  try {
    await f.db.exec(await readFile(new URL('./fixtures/legacy-vendor/0074_vendor_weekly_lifecycle.sql', import.meta.url), 'utf8'));
    const repo = createAllocationRepository(sqlClient(f.db));
    return { ...f, service: createVendorAllocationService({ repo, clock: () => new Date('2099-11-24T15:30Z') }) };
  } catch (e) { await f.db.close(); throw e; }
}
const rejectsCode = (code) => e => e.code === code;

test('cancelling a future default frees its dates, retains history and safely replays the command', async () => {
  const f = await fixture(); try {
    assert.equal(typeof f.service.scheduleLifecycle, 'function', 'Weekly lifecycle command must be implemented');
    const s = await f.service.saveSchedule(admin, schedule(f.vendors[0].id));
    const draft = await f.service.materialize(admin, { meal_date: '2099-11-25', shift: 'day' });
    const body = { action: 'cancel', expected_version: s.version, reason: 'Supplier arrangement cancelled' };
    const ended = await f.service.scheduleLifecycle(admin, s.id, body, 'cancel-future-once');
    assert.equal(ended.lifecycle, 'cancelled'); assert.equal(ended.affected_draft_count, 1);
    assert.deepEqual(await f.service.scheduleLifecycle(admin, s.id, body, 'cancel-future-once'), ended);
    await assert.rejects(f.service.scheduleLifecycle(admin, s.id, { ...body, reason: 'Changed command' }, 'cancel-future-once'), rejectsCode('IDEMPOTENCY_CONFLICT'));
    await assert.rejects(f.service.materialize(admin, { meal_date: '2099-11-25', shift: 'day', refresh: true, expected_version: draft.version }), rejectsCode('CONFIGURATION_INCOMPLETE'));
    const preview = await f.service.preview(admin, draft.id);
    assert.equal(preview.service.schedule_needs_review, true);
    await assert.rejects(f.service.publish(admin, draft.id, { expected_version: draft.version, expected_counts: preview.counts, reason: 'Cannot publish cancelled default' }, 'cancelled-draft-publish'), rejectsCode('STALE_VERSION'));
    const replacement = await f.service.saveSchedule(admin, schedule(f.vendors[1].id));
    const refreshed = await f.service.materialize(admin, { meal_date: '2099-11-25', shift: 'day', refresh: true, expected_version: draft.version });
    assert.equal(refreshed.source_schedule_id, replacement.id); assert.equal(refreshed.vendor_id, f.vendors[1].id);
    const old = (await f.service.weekly(admin)).schedules.find(w => w.id === s.id);
    assert.equal(old.lifecycle, 'cancelled'); assert.equal(old.vendor_status, 'active');
  } finally { await f.db.close(); }
});

test('end only shortens a current default and preserves published revision snapshots', async () => {
  const f = await fixture(); try {
    const s = await f.service.saveSchedule(admin, schedule(f.vendors[0].id, { effective_from: '2020-01-01', effective_to: null }));
    const draft = await f.service.materialize(admin, { meal_date: '2099-11-25', shift: 'day' });
    const preview = await f.service.preview(admin, draft.id);
    const published = await f.service.publish(admin, draft.id, { expected_version: draft.version, expected_counts: preview.counts, reason: 'Frozen published rates' }, 'preserve-history-key');
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    await f.service.scheduleLifecycle(admin, s.id, { action: 'end', expected_version: s.version, effective_to: today, reason: 'Stop future weekly defaults' }, 'end-current-default');
    const after = await f.service.preview(admin, draft.id);
    assert.deepEqual(after.service.current_revision, published.current_revision);
    assert.equal(after.service.source_schedule_id, s.id);
    await assert.rejects(f.service.materialize(admin, { meal_date: '2099-12-02', shift: 'day' }), rejectsCode('CONFIGURATION_INCOMPLETE'));
    await assert.rejects(f.service.scheduleLifecycle(admin, s.id, { action: 'cancel', expected_version: s.version + 1, reason: 'Cannot cancel a current default' }, 'not-a-future-default'), rejectsCode('INVALID_INPUT'));
    const historicalDate = new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10);
    await assert.rejects(f.service.scheduleLifecycle(admin, s.id, { action: 'end', expected_version: s.version + 1, effective_to: historicalDate, reason: 'Cannot rewrite the past' }, 'no-backdated-ending'), rejectsCode('INVALID_INPUT'));
  } finally { await f.db.close(); }
});

test('date/menu validation, stale edits, overlapping replacements and role denial fail without changes', async () => {
  const f = await fixture(); try {
    await assert.rejects(f.service.saveSchedule(admin, schedule(f.vendors[0].id, { effective_from: '2099-11-26', effective_to: '2099-11-26' })), rejectsCode('INVALID_INPUT'));
    const s = await f.service.saveSchedule(admin, schedule(f.vendors[0].id));
    await assert.rejects(f.service.saveSchedule(admin, schedule(f.vendors[1].id)), rejectsCode('SCHEDULE_OVERLAP'));
    await assert.rejects(f.service.scheduleLifecycle(admin, s.id, { action: 'cancel', expected_version: 999, reason: 'Old screen' }, 'stale-command-key'), rejectsCode('STALE_VERSION'));
    await assert.rejects(f.service.scheduleLifecycle({ id: OWNER_A, role: 'vendor' }, s.id, { action: 'cancel', expected_version: 1, reason: 'Not an admin' }, 'owner-command-key'), e => e.status === 403);
    await f.db.query("UPDATE vendors SET status='inactive' WHERE id=$1", [f.vendors[0].id]);
    assert.equal((await f.service.weekly(admin)).schedules[0].vendor_status, 'inactive');
    await assert.rejects(f.service.materialize(admin, { meal_date: '2099-11-25', shift: 'day' }), rejectsCode('CONFIGURATION_INCOMPLETE'));
    await f.service.scheduleLifecycle(admin, s.id, { action: 'cancel', expected_version: 1, reason: 'Inactive supplier no longer needed' }, 'inactive-cancel-key');
    await assert.rejects(f.service.saveSchedule(admin, { ...schedule(f.vendors[1].id), id: s.id, expected_version: 2 }), rejectsCode('INVALID_INPUT'));
    await f.db.exec('SET ROLE authenticated');
    await assert.rejects(f.db.query('SELECT * FROM vendor_weekly_lifecycle_requests'), /permission denied/);
  } finally { await f.db.close(); }
});

test('inactive vendors cannot publish an existing draft and retired schedules keep database audit evidence', async () => {
  const f = await fixture(); try {
    const w = await f.service.saveSchedule(admin, schedule(f.vendors[0].id));
    const draft = await f.service.materialize(admin, { meal_date: '2099-11-25', shift: 'day' });
    await f.db.query("UPDATE vendors SET status='inactive' WHERE id=$1", [f.vendors[0].id]);
    const preview = await f.service.preview(admin, draft.id);
    assert.equal(preview.service.schedule_needs_review, true);
    await assert.rejects(f.service.publish(admin, draft.id, { expected_version: draft.version, expected_counts: preview.counts, reason: 'Inactive supplier must not receive counts' }, 'inactive-publish-denied'), rejectsCode('CONFIGURATION_INCOMPLETE'));
    await f.service.scheduleLifecycle(admin, w.id, {action:'cancel', expected_version:w.version, reason:'Supplier inactive'}, 'audit-cancel-once');
    const audit = (await f.db.query("SELECT action, reason FROM vendor_service_events WHERE schedule_id=$1 ORDER BY created_at", [w.id])).rows;
    assert.ok(audit.some(e => e.action === 'weekly_default_cancelled' && e.reason === 'Supplier inactive'));
    const requests = (await f.db.query('SELECT count(*)::int AS n FROM vendor_weekly_lifecycle_requests')).rows[0].n;
    assert.equal(requests, 1);
  } finally { await f.db.close(); }
});

test('ordinary edits cannot bypass end/cancel history or replace the vendor in place', async () => {
  const f = await fixture(); try {
    const original = schedule(f.vendors[0].id, { effective_from:'2020-01-01', effective_to:null });
    const w = await f.service.saveSchedule(admin, original);
    const today = new Date().toLocaleDateString('en-CA', { timeZone:'Asia/Kolkata' });
    const past = new Date(Date.parse(today)-7*86400000).toISOString().slice(0,10);
    const edit = {...original,id:w.id,expected_version:w.version};
    await assert.rejects(f.service.saveSchedule(admin,{...edit,effective_to:past}),rejectsCode('INVALID_INPUT'));
    await assert.rejects(f.service.saveSchedule(admin,{...edit,effective_from:'2099-11-25'}),rejectsCode('INVALID_INPUT'));
    await assert.rejects(f.service.saveSchedule(admin,{...edit,vendor_id:f.vendors[1].id}),rejectsCode('INVALID_INPUT'));
    const saved = await f.service.saveSchedule(admin,{...edit,lines:original.lines.map(l=>({...l,extra_qty:4}))});
    assert.equal(saved.version,w.version+1);
  } finally {await f.db.close();}
});

test('a date range already started can be cancelled before its first matching service', async () => {
  const f = await fixture();try {
    const today = new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
    const next = new Date(Date.parse(today)+86400000);while(![3,5].includes(next.getUTCDay()))next.setUTCDate(next.getUTCDate()+1);
    const date=next.toISOString().slice(0,10);
    const w=await f.service.saveSchedule(admin,schedule(f.vendors[0].id,{weekday:next.getUTCDay(),effective_from:today,effective_to:date}));
    assert.equal(w.lifecycle,'upcoming');assert.equal(w.first_service_date,date);
    const cancelled=await f.service.scheduleLifecycle(admin,w.id,{action:'cancel',expected_version:w.version,reason:'Cancelled before any applicable meal date'},'cancel-before-first-meal');
    assert.equal(cancelled.lifecycle,'cancelled');
  } finally {await f.db.close();}
});

test('calendar cutoffs are evaluated after locking the current weekly row',async()=>{
 const f=await fixture();try {
  for(const name of ['vendor_weekly_lifecycle','vendor_weekly_save']){
   const definition=(await f.db.query('SELECT pg_get_functiondef(oid) AS body FROM pg_proc WHERE proname=$1',[name])).rows[0].body;
   const locked=definition.lastIndexOf('FOR UPDATE');
   const evaluated=definition.search(/today\s*:=/);
   assert.ok(locked>=0 && evaluated>locked,`${name}: evaluate the IST cutoff only after the row lock`);
  }
 }finally{await f.db.close();}
});
