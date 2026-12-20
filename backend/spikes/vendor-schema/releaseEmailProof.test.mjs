import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { createAutomaticReleaseService } from '../../src/features/vendorPlatform/automaticReleaseService.js';
import { createCountEmailService } from '../../src/features/vendorPlatform/countEmailService.js';
import { applyProofSchema, createFixtureIdentity } from './previewFixtures.mjs';
import { createNineTableAllocationRepository } from './allocationRepository.mjs';
import { createNineTableReleaseRepository, checkPreviewPublication } from './automaticReleaseRepository.mjs';
import { createNineTableCountEmailRepository } from './countEmailRepository.mjs';
import { row, schema } from './staffOperationsRepository.mjs';

test('night release recovers a setup hold and retries only a confirmed transport rejection',async()=>{
  const db=new PGlite();
  try{
    await applyProofSchema(db);
    const auth=createFixtureIdentity(db);
    const system=await auth.createUser({role:'leadership',name:'Local automatic publication'});
    const owner=await auth.createUser({email:'owner@example.test',name:'Demo owner'});
    const vendor=await row(db,`INSERT INTO ${schema}.vendors(name) VALUES ('Demo Kitchen') RETURNING id`);
    const input={meal_date:'2027-02-17',shift:'night'};
    let current='2027-02-16T23:59:00+05:30';
    const clock=()=>new Date(current);
    const repo=createNineTableCountEmailRepository(db,clock);
    const allocation=createNineTableAllocationRepository(db,clock,{
      checkPublication:checkPreviewPublication,guardNotifications:repo.guardPublication,
    });
    const releaseRepo=createNineTableReleaseRepository(db,clock,system.id,allocation);
    await allocation.saveSchedule(system.id,{
      vendor_id:vendor.id,weekday:3,shift:input.shift,effective_from:input.meal_date,effective_to:null,
      timing:{publish_time:'23:30',publish_day_offset:-1,response_time:'09:00',response_day_offset:0,
        start_time:'23:00',end_time:'24:00',confirmed:true},
      lines:[{choice:'veg',rate_paise:10000,extra_qty:2}],
    });
    await releaseRepo.setPolicy({shift:'night',enabled:true,reviewSeconds:3600,lateSeconds:900});
    const sends=[];
    const email=createCountEmailService({repo,
      config:{enabled:true,appUrl:'http://127.0.0.1:5202',sender:'meal-count@example.test',
        coexistenceConfirmed:true,maxAttempts:3,retrySeconds:60,leaseSeconds:60,timeoutMs:2000},
      recipients:async()=>({to:['office@example.test'],cc:[]}),
      send:async content=>{
        sends.push(content);
        if(content.audience==='owner')throw Object.assign(new Error('Lost acknowledgement'),{ambiguous:true});
        if(sends.filter(item=>item.audience==='internal').length===1)
          throw Object.assign(new Error('Try later'),{code:'THROTTLED',retryable:true,ambiguous:false});
      },
    });
    const release=createAutomaticReleaseService({repo:releaseRepo,config:{enabled:true},countEmail:email});
    assert.equal((await release.tick(input)).state,'waiting');
    current='2027-02-17T00:59:00+05:30';
    assert.equal((await release.tick(input)).state,'ready_for_review');
    current='2027-02-17T01:00:00+05:30';
    const hold=await release.tick(input);
    assert.equal(hold.state,'needs_attention');
    assert.match(hold.reason,/active vendor owner/i);
    assert.equal(hold.service_id,null);
    await db.query(`INSERT INTO ${schema}.vendor_memberships(vendor_id,profile_id,role) VALUES ($1,$2,'owner')`,
      [vendor.id,owner.id]);
    const published=await release.tick(input);
    assert.equal(published.method,'automatic');
    assert.equal(published.email_queue,'queued');
    const service=await allocation.service(published.service_id);
    assert.equal(service.revisions.length,1);
    assert.deepEqual(await email.count(input),{sent:0,failed:2,skipped:0});
    assert.deepEqual(await email.retry(),{sent:0,failed:0,skipped:0});
    current='2027-02-17T01:01:00+05:30';
    assert.deepEqual(await email.retry(),{sent:1,failed:0,skipped:0});
    assert.deepEqual(await email.retry(),{sent:0,failed:0,skipped:0});
    assert.deepEqual(sends.map(item=>item.audience),['internal','owner','internal']);
    assert.match(sends[2].text,/veg: 2 meals/);
    const [internal,external]=await repo.status(service.id);
    assert.equal(internal.status,'sent');
    assert.equal(internal.attempts,2);
    assert.equal(external.last_error,'DELIVERY_UNKNOWN');
    assert.equal(external.retryable,false);
    await assert.rejects(repo.reviewRetry(system.id,service.id,external.id,'Verified by a reviewer','demo-retry-key'),
      {code:'RESPONSE_CONFLICT'});
    assert.equal((await row(db, `SELECT count(*)::int AS count FROM pg_tables
      WHERE schemaname=$1 AND tablename IN (
        'vendors','vendor_memberships','vendor_services','vendor_service_revisions',
        'vendor_service_activity','vendor_operations','vendor_financial_documents','vendor_payments','vendor_events'
      )`, [schema])).count, 9);
  }finally{
    await db.close();
  }
});
