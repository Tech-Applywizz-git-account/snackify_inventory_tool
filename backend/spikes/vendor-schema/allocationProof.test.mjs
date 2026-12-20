import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { applyProofSchema, moveCompactTablesToPublic } from './previewFixtures.mjs';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { createVendorAllocationRouter } from '../../src/features/vendorPlatform/allocationRouter.js';
import { createVendorAllocationService } from '../../src/features/vendorPlatform/allocationService.js';
import { createNineTableAllocationRepository } from './allocationRepository.mjs';
import { createInvoiceRouter } from '../../src/features/vendorPlatform/invoiceRouter.js';
import { createInvoiceService } from '../../src/features/vendorPlatform/invoiceService.js';
import { createPaymentRouter } from '../../src/features/vendorPlatform/paymentRouter.js';
import { createPaymentService } from '../../src/features/vendorPlatform/paymentService.js';
import { createNineTableInvoiceRepository, createNineTablePaymentRepository } from './financeRepository.mjs';

const id = n => 'aaaaaaaa-aaaa-4aaa-8aaa-' + String(n).padStart(12,'0');
const users = {
  admin: {id:id(1), role:'leadership', aal:'aal2'},
  owner: {id:id(2), role:'vendor'},
  office: {id:id(3), role:'office_boy', aal:'aal2'},
  other: {id:id(4), role:'vendor'},
  finance: {id:id(5), role:'finance', aal:'aal2'},
};
const sessions = {admin:id(11),owner:id(12),office:id(13),other:id(14),finance:id(15)};
const date = '2027-02-03';
const timing = {
  day:{publish_time:'20:30',publish_day_offset:-1,response_time:'22:30',response_day_offset:-1,start_time:'13:00',end_time:'14:00',confirmed:true},
  night:{publish_time:'00:15',publish_day_offset:0,response_time:'09:00',response_day_offset:0,start_time:'23:00',end_time:'24:00',confirmed:true},
};

test('nine-table HTTP workflow publishes both shifts, confirms delivery, revises an invoice and settles payment',async()=>{
  const db=new PGlite();
  let server;
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated;
      CREATE SCHEMA auth;
      CREATE TABLE public.profiles(id uuid PRIMARY KEY, role text NOT NULL, active boolean NOT NULL DEFAULT true);
      CREATE TABLE auth.sessions(id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES public.profiles(id));
      CREATE TABLE public.meal_bookings(id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES public.profiles(id),
        meal_date date NOT NULL, choice text NOT NULL, UNIQUE(user_id,meal_date));
      CREATE TABLE public.employee_cafeteria_preferences(user_id uuid PRIMARY KEY REFERENCES public.profiles(id), shift text);
    `);
    for (const file of ['nine-table-proof.sql','allocation-proof.sql','finance-proof.sql'])
      await db.exec(await readFile(new URL(file,import.meta.url),'utf8'));
    await moveCompactTablesToPublic(db);
    await db.query('INSERT INTO public.vendors(id,name) VALUES ($1,$2),($3,$4)',[id(20),'Demo Kitchen',id(21),'Other Kitchen']);
    for (const [key,user] of Object.entries(users)) {
      await db.query('INSERT INTO public.profiles(id,role) VALUES ($1,$2)',[user.id,user.role]);
      await db.query('INSERT INTO auth.sessions VALUES ($1,$2)',[sessions[key],user.id]);
    }
    await db.query("INSERT INTO public.vendor_memberships(vendor_id,profile_id,role) VALUES ($1,$2,'owner'),($3,$4,'owner')",
      [id(20),users.owner.id,id(21),users.other.id]);
    for (const [n,shift,choice] of [[30,'morning','veg'],[31,'night','non_veg'],[32,'night','skip']]) {
      await db.query("INSERT INTO public.profiles(id,role) VALUES ($1,'staff')",[id(n)]);
      await db.query('INSERT INTO public.employee_cafeteria_preferences VALUES ($1,$2)',[id(n),shift]);
      await db.query('INSERT INTO public.meal_bookings VALUES ($1,$2,$3,$4)',[id(n+20),id(n),date,choice]);
    }
    let now=new Date('2027-02-02T20:00:00+05:30');
    const clock=()=>now;
    const repo=createNineTableAllocationRepository(db,clock);
    const allocation=createVendorAllocationService({repo,ownerAccess:repo.ownerAccess,clock,sessionGuardEnabled:true,fulfilmentEnabled:true,deliveryEnabled:true});
    const objects=new Map();
    const storage={
      upload:async (path,bytes)=>objects.set(path,Buffer.from(bytes)),
      download:async path=>objects.get(path),
    };
    const config={enabled:true,billingBasisConfirmed:true,maxBytes:1048576,paymentsEnabled:true};
    const invoices=createInvoiceService({repo:createNineTableInvoiceRepository(db),storage,config});
    const payments=createPaymentService({repo:createNineTablePaymentRepository(db,clock),storage,config});
    const app=express();
    app.use(express.json());
    app.use((req,res,next)=>{
      const role=req.get('x-fixture-role');
      if(!Object.hasOwn(users,role))return res.sendStatus(401);
      req.user=users[role];
      req.jwt='fixture.'+Buffer.from(JSON.stringify({session_id:sessions[role]})).toString('base64url')+'.fixture';
      next();
    });
    app.use('/api/vendor-platform',createVendorAllocationRouter(allocation,{fulfilmentEnabled:true}));
    app.use('/api/vendor-platform',createInvoiceRouter(invoices,{enabled:true}));
    app.use('/api/vendor-platform',createPaymentRouter(payments,{enabled:true}));
    server=app.listen(0,'127.0.0.1');
    await once(server,'listening');
    const base='http://127.0.0.1:'+server.address().port+'/api/vendor-platform';
    let requestNo=0;
    async function sendRequest(role,path,{method='GET',body,key}={}){
      const headers={'x-fixture-role':role,'Idempotency-Key':key||'fixture-request-'+(++requestNo)};
      if (!(body instanceof FormData)) headers['Content-Type']='application/json';
      return fetch(base+path,{method,headers,body:body instanceof FormData?body:body&&JSON.stringify(body)});
    }
    async function request(role,path,{status=200,code,...options}={}){
      const response=await sendRequest(role,path,options);
      const payload=await response.json();
      assert.equal(response.status,status,JSON.stringify(payload));
      if(code)assert.equal(payload.code,code);
      return payload.data;
    }
    async function upload(label){
      const form=new FormData();
      form.append('file',new Blob(['%PDF-1.4\n'+label],{type:'application/pdf'}),label+'.pdf');
      return request('owner','/invoice-files',{method:'POST',body:form});
    }
    for (const shift of ['day','night']) {
      const schedule={vendor_id:id(20),weekday:3,shift,effective_from:'2027-02-01',effective_to:null,expected_version:0,
        timing:timing[shift],lines:[{choice:'veg',rate_paise:10000,extra_qty:1},{choice:'non_veg',rate_paise:12500,extra_qty:0}]};
      const created=await request('admin','/admin/weekly-schedule',{method:'PUT',body:schedule});
      assert.equal(created.version,1);
      await request('admin','/admin/weekly-schedule',{method:'PUT',body:schedule,status:409,code:'SCHEDULE_OVERLAP'});
      const draft=await request('admin','/admin/services/materialize',{method:'POST',body:{meal_date:date,shift}});
      const {id:serviceId}=draft;
      const materialized=await request('admin','/admin/services/materialize',{method:'POST',body:{meal_date:date,shift}});
      assert.equal(materialized.id,serviceId);
      await request('owner','/services/'+serviceId,{status:404});
      now=new Date(shift==='day'?'2027-02-02T19:59:59+05:30':'2027-02-02T23:59:59+05:30');
      const preview=await request('admin','/admin/services/'+serviceId+'/preview');
      assert.equal(preview.service.publication_window.open,false);
      assert.deepEqual(preview.counts,shift==='day'?{veg:1,non_veg:0}:{veg:0,non_veg:1});
      const send='/admin/services/'+serviceId+'/send-count';
      const publication={expected_version:draft.version,expected_counts:preview.counts,reason:'Confirmed booking snapshot'};
      await request('admin',send,{method:'POST',body:publication,status:409,code:'DEADLINE_PASSED'});
      now=new Date(shift==='day'?'2027-02-02T20:15:00+05:30':'2027-02-03T00:05:00+05:30');
      await request('admin',send,{method:'POST',body:publication,status:409,code:'DEADLINE_PASSED'});
      now=new Date(shift==='day'?'2027-02-02T20:30:00+05:30':'2027-02-03T00:15:00+05:30');
      assert.equal((await request('admin','/admin/services/'+serviceId+'/preview')).service.publication_window.open,true);
      const bookingId=shift==='day'?id(50):id(51);
      await db.query("UPDATE public.meal_bookings SET choice='skip' WHERE id=$1",[bookingId]);
      await request('admin',send,{method:'POST',body:publication,status:409,code:'BOOKINGS_CHANGED'});
      await db.query('UPDATE public.meal_bookings SET choice=$1 WHERE id=$2',[shift==='day'?'veg':'non_veg',bookingId]);
      const key='publish-'+serviceId;
      let state=await request('admin',send,{method:'POST',body:publication,key});
      assert.deepEqual(await request('admin',send,{method:'POST',body:publication,key}),state);
      await request('admin',send,{method:'POST',body:{...publication,reason:'Different request'},key,status:409,code:'IDEMPOTENCY_CONFLICT'});
      assert.equal(Number(state.current_revision.total_paise),shift==='day'?20000:22500);
      const revision=state.current_revision.id;
      await request('other','/services/'+serviceId,{status:404});
      const respond='/services/'+serviceId+'/respond';
      const acceptance={expected_version:state.version,revision_id:revision,decision:'accept'};
      await request('other',respond,{method:'POST',body:acceptance,status:404});
      await request('owner',respond,{method:'POST',body:{...acceptance,expected_version:1},status:409,code:'STALE_VERSION'});
      state=await request('owner',respond,{method:'POST',body:acceptance});
      assert.equal(state.current_revision.response_status,'accepted');
      for (const status of ['preparing','dispatched']) {
        state=await request('owner','/services/'+serviceId+'/fulfilment',{
          method:'POST',body:{expected_version:state.version,revision_id:revision,status},
        });
        assert.equal(state.current_revision.fulfilment.status,status);
      }
      now=new Date(date+(shift==='day'?'T13:00:00+05:30':'T23:00:00+05:30'));
      const delivery='/operations/services/'+serviceId+'/delivery';
      const deliveryInput={expected_version:state.version,revision_id:revision,result:'delivered',reason:'Delivery confirmed'};
      await request('owner',delivery,{method:'POST',body:deliveryInput,status:403});
      const receipt=await request('office',delivery,{method:'POST',body:deliveryInput,key:'delivery-'+serviceId});
      assert.equal(receipt.delivery.status,'delivered');
      assert.deepEqual(await request('office',delivery,{method:'POST',body:deliveryInput,key:'delivery-'+serviceId}),receipt);
      const roster=(await db.query('SELECT booking_roster FROM public.vendor_service_revisions WHERE id=$1',[revision])).rows[0].booking_roster;
      assert.deepEqual(roster.map(b=>b.booking_id),[shift==='day'?id(50):id(51)]);
    }
    const weekly=await request('admin','/admin/weekly-schedule');
    assert.equal(weekly.schedules.length,2);
    const ownerList=await request('owner','/services?from='+date+'&to='+date);
    assert.equal(ownerList.length,2);
    assert.ok(ownerList.every(s=>s.delivery.status==='delivered'));
    const month='2027-02';
    const lunch=ownerList.find(service=>service.shift==='day');
    const dinner=ownerList.find(service=>service.shift==='night');
    const candidates=()=>request('owner','/invoices/candidates?month='+month);
    assert.equal((await candidates()).filter(s=>s.invoice_eligibility.eligible).length,2);

    const original=await upload('original');
    const duplicate=await upload('duplicate');
    const replacement=await upload('replacement');
    const unsubmitted=await sendRequest('finance','/invoice-files/'+replacement.id);
    assert.equal(unsubmitted.status,404);
    const body={invoice_date:date,billing_month:month,service_ids:[lunch.id],declared_total_paise:1,expected_version:0};
    const attempts=await Promise.all([
      sendRequest('owner','/invoices',{method:'POST',body:{...body,invoice_number:'DEMO-1',file_id:original.id}}),
      sendRequest('owner','/invoices',{method:'POST',body:{...body,invoice_number:'DEMO-DUPLICATE',file_id:duplicate.id}}),
    ]);
    assert.deepEqual(attempts.map(r=>r.status).sort(),[200,409]);
    const created=(await attempts.find(r=>r.ok).json()).data;
    assert.equal((await attempts.find(r=>!r.ok).json()).code,'RECONCILIATION_HOLD');
    const detail='/invoices/'+created.id;
    assert.equal(Number(created.current_version.declared_total_paise),20000);
    await request('other',detail,{status:404});
    const view=await sendRequest('finance','/invoice-files/'+created.current_version.file_id);
    assert.equal(view.status,200);
    assert.match(await view.text(),/^%PDF-1.4/);
    assert.equal((await sendRequest('other','/invoice-files/'+created.current_version.file_id)).status,404);

    const returned=await request('finance',detail+'/review',{method:'POST',body:{
      expected_version:created.version,decision:'return',reason:'Please attach a legible copy',
    }});
    assert.equal(returned.status,'returned');
    const vendorView=await request('owner',detail);
    assert.equal(vendorView.events.at(-1).reason,'Please attach a legible copy');
    assert.equal((await candidates()).find(s=>s.id===lunch.id).invoice_eligibility.eligible,false);
    const revisionBody={...body,invoice_id:created.id,invoice_number:created.invoice_number,expected_version:returned.version,
      declared_total_paise:20000,file_id:replacement.id};
    await request('owner','/invoices',{method:'POST',body:{...revisionBody,file_id:created.current_version.file_id},status:400,code:'INVALID_INPUT'});
    for (const change of [{invoice_number:'changed-number'},{invoice_date:'2027-02-04'},{billing_month:'2027-03'},
      {declared_total_paise:20001},{service_ids:[dinner.id]}]) {
      await request('owner','/invoices',{method:'POST',body:{...revisionBody,...change},status:400,code:'INVALID_INPUT'});
    }
    const revised=await request('owner','/invoices',{method:'POST',body:revisionBody});
    assert.equal(revised.versions.length,2);
    assert.equal(revised.current_version.file_id,replacement.id);
    assert.equal(revised.versions.find(v=>v.revision_no===1).file_id,created.current_version.file_id);
    assert.deepEqual(revised.current_version.services,created.current_version.services);
    const approved=await request('finance',detail+'/review',{method:'POST',body:{expected_version:revised.version,decision:'approve'}});
    assert.equal(approved.status,'approved');
    assert.equal(Number(approved.approved_total_paise),20000);
    assert.equal((await candidates()).find(s=>s.id===dinner.id).invoice_eligibility.eligible,true);
    await request('owner','/invoices',{method:'POST',body:{...body,invoice_number:'DEMO-CLAIMED',file_id:duplicate.id},status:409,code:'RECONCILIATION_HOLD'});
    const claim=(await db.query('SELECT claimed_invoice_id,claimed_version_id FROM public.vendor_services WHERE id=$1',[lunch.id])).rows[0];
    assert.deepEqual(claim,{claimed_invoice_id:created.id,claimed_version_id:revised.current_version.id});

    const proofBytes='%PDF-1.4\nFictional transfer receipt';
    const proofForm=bytes=>{
      const form=new FormData();
      form.append('file',new Blob([bytes],{type:'application/pdf'}),'receipt.pdf');
      return form;
    };
    const proofRoute=detail+'/payment-proofs';
    const proofKey='demo-payment-proof';
    await request('owner',proofRoute,{method:'POST',body:proofForm(proofBytes),status:403});
    const proof=await request('finance',proofRoute,{method:'POST',body:proofForm(proofBytes),key:proofKey});
    assert.deepEqual(await request('finance',proofRoute,{method:'POST',body:proofForm(proofBytes),key:proofKey}),proof);
    await request('finance',proofRoute,{method:'POST',body:proofForm(proofBytes+' changed'),key:proofKey,status:409,code:'IDEMPOTENCY_CONFLICT'});
    assert.equal((await sendRequest('owner','/payment-proofs/'+proof.id)).status,404);
    assert.equal(await (await sendRequest('finance','/payment-proofs/'+proof.id)).text(),proofBytes);
    const paymentBody={amount_paise:10000,expected_payment_version:0,expected_outstanding_paise:20000,
      payment_date:date,method:'bank_transfer',reference:'PAYMENT-PARTIAL',proof_id:proof.id};
    await request('owner',detail+'/payments',{method:'POST',body:paymentBody,status:403});
    const correction='/operations/services/'+lunch.id+'/delivery';
    const corrected=await request('admin',correction,{method:'POST',body:{
      expected_version:lunch.version,revision_id:lunch.current_revision.id,result:'not_delivered',reason:'Corrected delivery evidence',
    }});
    assert.equal((await request('finance',detail)).financials.hold_reason,'DELIVERY_HOLD');
    await request('finance',detail+'/payments',{method:'POST',body:paymentBody,status:409,code:'PAYMENT_HOLD'});
    await request('admin',correction,{method:'POST',body:{
      expected_version:corrected.version,revision_id:lunch.current_revision.id,result:'delivered',reason:'Verified delivery receipt',
    }});
    await request('finance',detail+'/payments',{method:'POST',body:{...paymentBody,amount_paise:20001},status:409,code:'PAYMENT_HOLD'});
    const partial=await request('finance',detail+'/payments',{method:'POST',body:paymentBody,key:'partial-payment'});
    assert.equal(partial.financials.status,'partial');
    assert.equal(partial.payments[0].proof_id,proof.id);
    assert.equal(await (await sendRequest('owner','/payment-proofs/'+proof.id)).text(),proofBytes);
    assert.equal((await sendRequest('other','/payment-proofs/'+proof.id)).status,404);
    assert.equal(partial.financials.outstanding_paise,10000);
    assert.deepEqual(await request('finance',detail+'/payments',{method:'POST',body:paymentBody,key:'partial-payment'}),partial);
    const finalBody={...paymentBody,expected_payment_version:1,expected_outstanding_paise:10000,reference:'PAYMENT-FINAL'};
    await request('finance',detail+'/payments',{method:'POST',body:{...finalBody,reference:' payment-partial '},status:409,code:'DUPLICATE_REFERENCE'});
    const closingAttempts=await Promise.all([
      sendRequest('finance',detail+'/payments',{method:'POST',body:finalBody}),
      sendRequest('finance',detail+'/payments',{method:'POST',body:{...finalBody,reference:'PAYMENT-COMPETING'}}),
    ]);
    assert.deepEqual(closingAttempts.map(r=>r.status).sort(),[200,409]);
    assert.equal((await closingAttempts.find(r=>!r.ok).json()).code,'STALE_BALANCE');
    const settled=(await closingAttempts.find(r=>r.ok).json()).data;
    assert.equal(settled.financials.status,'paid');
    assert.equal(settled.financials.outstanding_paise,0);
    assert.equal(settled.payments.length,2);
    const reversed=await request('finance','/payments/'+partial.payments[0].id+'/reverse',{method:'POST',
      body:{expected_payment_version:2,reason:'Correct recorded bank transfer'}});
    assert.equal(reversed.financials.outstanding_paise,10000);
    assert.equal(reversed.payment_reversals.length,1);
    await request('finance','/payments/'+partial.payments[0].id+'/reverse',{method:'POST',status:409,code:'PAYMENT_HOLD',
      body:{expected_payment_version:3,reason:'Duplicate reversal attempt'}});
    await request('finance',detail+'/payments',{method:'POST',body:{...paymentBody,expected_payment_version:3,expected_outstanding_paise:10000}});
    const statement=await request('owner','/payment-statement?month='+month);
    assert.equal(statement.totals.net_paid_paise,'20000');
    assert.equal(statement.totals.outstanding_paise,'0');
    assert.equal((await request('other','/payment-statement?month='+month)).invoices.length,0);

    // Simulate the evidence Finance receives after an exceptional, audited count correction.
    const {rows:[later]}=await db.query(`INSERT INTO public.vendor_service_revisions
      (service_id,vendor_id,revision_no,total_paise,booking_roster,published_at,response_due_at,lines)
      SELECT service_id,vendor_id,revision_no+1,total_paise,booking_roster,published_at,response_due_at,lines
      FROM public.vendor_service_revisions WHERE id=$1 RETURNING id,vendor_id`,[lunch.current_revision.id]);
    const {rows:[shifted]}=await db.query(`UPDATE public.vendor_services
      SET current_revision_id=$2,version=version+3 WHERE id=$1 RETURNING version`,[lunch.id,later.id]);
    await db.query(`INSERT INTO public.vendor_events
      (vendor_id,actor_id,action,subject_id,revision_id,service_version,value)
      VALUES ($1,$2,'published',$3,$4,$5-2,'published'),
        ($1,$6,'response',$3,$4,$5-1,'accepted'),
        ($1,$2,'delivery',$3,$4,$5,'delivered')`,[later.vendor_id,users.admin.id,lunch.id,later.id,shifted.version,users.owner.id]);
    const held=await request('finance',detail);
    assert.equal(held.financials.hold_reason,'RECONCILIATION_HOLD');
    const clearance={
      expected_payment_version:held.financials.payment_version,expected_adjustment_count:0,
      expected_evidence:held.financials.evidence,approved_for_payment:true,reason:'Compared both accepted count revisions',
    };
    const clearanceRoute=detail+'/payment-reconciliation';
    await request('owner',clearanceRoute,{method:'POST',body:clearance,status:403});
    await request('finance',clearanceRoute,{method:'POST',body:{...clearance,expected_evidence:[]},status:409,code:'STALE_BALANCE'});
    const cleared=await request('finance',clearanceRoute,{method:'POST',body:clearance,key:'verified-evidence'});
    assert.equal(cleared.financials.hold,false);
    assert.equal(cleared.financials.payment_version,held.financials.payment_version+1);
    assert.deepEqual(cleared.approved_snapshot,approved.approved_snapshot);
    assert.deepEqual(cleared.payment_clearances[0].evidence,clearance.expected_evidence);
    assert.deepEqual(await request('finance',clearanceRoute,{method:'POST',body:clearance,key:'verified-evidence'}),cleared);
    const issue=await request('admin',correction,{method:'POST',body:{
      expected_version:shifted.version,revision_id:later.id,result:'not_delivered',reason:'Delivery evidence replaced',
    }});
    const updated=await request('finance',detail);
    assert.equal(updated.financials.hold_reason,'DELIVERY_HOLD');
    await request('finance',clearanceRoute,{method:'POST',body:{...clearance,expected_payment_version:updated.financials.payment_version,
      expected_evidence:updated.financials.evidence},status:409,code:'PAYMENT_HOLD'});
    await request('admin',correction,{method:'POST',body:{
      expected_version:issue.version,revision_id:later.id,result:'delivered',reason:'Verified replacement evidence',
    }});
    assert.equal((await request('finance',detail)).financials.hold_reason,'RECONCILIATION_HOLD');

    await db.query('DELETE FROM auth.sessions WHERE id=$1',[sessions.owner]);
    await request('owner','/services?from='+date+'&to='+date,{status:403});
    const counts=(await db.query(`
      SELECT (SELECT count(*)::int FROM pg_tables WHERE schemaname='public' AND tablename IN ('vendors','vendor_memberships','vendor_services',
          'vendor_service_revisions','vendor_service_activity','vendor_operations','vendor_financial_documents',
          'vendor_payments','vendor_events')) AS tables,
        (SELECT count(*)::int FROM public.vendor_service_revisions) AS revisions,
        (SELECT count(*)::int FROM public.vendor_events WHERE action='delivery') AS deliveries
    `)).rows[0];
    assert.deepEqual(counts,{tables:9,revisions:3,deliveries:7});
  } finally {
    if(server?.listening) await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
    await db.close();
  }
});

test('weekly lifecycle and corrected publications preserve history in the nine tables',async()=>{
  const db=new PGlite();
  const vendor=id(20),replacementVendor=id(21);
  let now=new Date('2027-02-02T16:00:00+05:30');
  const clock=()=>now;
  const {admin,owner}=users;
  const rejects=code=>error=>error.code===code;
  try{
    await applyProofSchema(db);
    await db.query('INSERT INTO public.vendors(id,name) VALUES ($1,$2),($3,$4)',
      [vendor,'Cedar Kitchen',replacementVendor,'Harbor Kitchen']);
    for(const account of [admin,owner,users.other]){
      await db.query('INSERT INTO public.profiles(id,role) VALUES ($1,$2)',[account.id,account.role]);
    }
    await db.query('INSERT INTO auth.sessions VALUES ($1,$2)',[sessions.owner,owner.id]);
    await db.query("INSERT INTO public.vendor_memberships(vendor_id,profile_id,role) VALUES ($1,$2,'owner'),($3,$4,'owner')",
      [vendor,owner.id,replacementVendor,users.other.id]);
    for(const n of [61,62])await db.query("INSERT INTO public.profiles(id,role) VALUES ($1,'staff')",[id(n)]);
    await db.query("INSERT INTO public.meal_bookings(id,user_id,meal_date,choice) VALUES ($1,$2,$3,'veg')",[id(71),id(61),date]);
    const repo=createNineTableAllocationRepository(db,clock);
    const allocation=createVendorAllocationService({repo,ownerAccess:repo.ownerAccess,clock,sessionGuardEnabled:true});
    const wednesday={
      weekday:3,shift:'day',vendor_id:vendor,effective_from:'2027-02-01',effective_to:null,expected_version:0,
      timing:timing.day,lines:[{choice:'veg',rate_paise:10000,extra_qty:0},{choice:'non_veg',rate_paise:12500,extra_qty:0}],
    };
    const original=await allocation.saveSchedule(admin,wednesday);
    assert.equal(original.first_service_date,date);
    assert.equal(original.lifecycle,'upcoming');
    const draft=await allocation.materialize(admin,{meal_date:date,shift:'day'});
    const edit={...wednesday,id:original.id,expected_version:original.version,
      lines:[{...wednesday.lines[0],rate_paise:10500},wednesday.lines[1]]};
    const updated=await allocation.saveSchedule(admin,edit);
    assert.equal(updated.affected_draft_count,1);
    await assert.rejects(allocation.saveSchedule(admin,edit),rejects('STALE_VERSION'));
    await assert.rejects(allocation.saveSchedule(admin,{...edit,expected_version:updated.version,vendor_id:replacementVendor}),
      rejects('INVALID_INPUT'));
    assert.equal((await allocation.preview(admin,draft.id)).service.schedule_needs_review,true);

    now=new Date('2027-02-02T20:35:00+05:30');
    await assert.rejects(allocation.publish(admin,draft.id,{
      expected_version:draft.version,expected_counts:{veg:1,non_veg:0},reason:'Stale draft',
    },'stale-weekly-draft'),rejects('STALE_VERSION'));
    const refresh={meal_date:date,shift:'day',refresh:true,expected_version:draft.version};
    const refreshed=await allocation.materialize(admin,refresh);
    assert.equal(refreshed.id,draft.id);
    assert.equal(refreshed.source_version,updated.version);
    assert.equal(refreshed.lines[0].rate_paise,10500);
    await assert.rejects(allocation.materialize(admin,refresh),rejects('STALE_VERSION'));
    const publish=(current,counts,key)=>allocation.publish(admin,draft.id,{
      expected_version:current.version,expected_counts:counts,reason:'Reviewed correction',
    },key);
    const first=await publish(refreshed,{veg:1,non_veg:0},'publication-one');
    assert.equal(first.current_revision.total_paise,10500);
    const answer=(current,decision)=>allocation.respond(owner,sessions.owner,draft.id,{
      expected_version:current.version,revision_id:current.current_revision.id,decision,
      ...(decision==='reject'?{reason:'Check the meal counts again'}:{}),
    },'response-'+decision+'-'+current.version);
    const rejected=await answer(first,'reject');
    const futureRates=await allocation.saveSchedule(admin,{...edit,expected_version:updated.version,
      lines:[{...edit.lines[0],rate_paise:11000},edit.lines[1]]});
    assert.equal(futureRates.affected_draft_count,0);
    await db.query("INSERT INTO public.meal_bookings(id,user_id,meal_date,choice) VALUES ($1,$2,$3,'non_veg')",[id(72),id(62),date]);
    const second=await publish(rejected,{veg:1,non_veg:1},'publication-two');
    assert.deepEqual(await publish(rejected,{veg:1,non_veg:1},'publication-two'),second);
    assert.equal(second.current_revision.revision_no,2);
    assert.equal(second.current_revision.response_status,'awaiting');
    assert.equal(second.current_revision.total_paise,23000);
    assert.equal(second.revisions[1].response_status,'rejected');
    assert.equal(second.revisions[1].total_paise,10500);
    await assert.rejects(answer(first,'accept'),rejects('STALE_VERSION'));
    const accepted=await answer(second,'accept');
    await assert.rejects(publish(accepted,{veg:1,non_veg:1},'after-acceptance'),rejects('RESPONSE_CONFLICT'));

    now=new Date('2027-02-03T13:00:00+05:30');
    const ended=await allocation.scheduleLifecycle(admin,futureRates.id,{
      action:'end',expected_version:futureRates.version,effective_to:date,reason:'This is the last Wednesday',
    },'end-current-wednesday');
    assert.equal(ended.effective_to,date);
    assert.deepEqual((await allocation.ownerService(owner,sessions.owner,draft.id)).current_revision,accepted.current_revision);
    await assert.rejects(allocation.materialize(admin,{meal_date:'2027-02-10',shift:'day'}),rejects('CONFIGURATION_INCOMPLETE'));

    const thursday={...wednesday,weekday:4,effective_from:'2027-02-04',
      lines:[wednesday.lines[0],{choice:'egg',rate_paise:11000,extra_qty:0}]};
    const upcoming=await allocation.saveSchedule(admin,thursday);
    const nextDate={meal_date:'2027-02-04',shift:'day'};
    const stranded=await allocation.materialize(admin,nextDate);
    const cancel={action:'cancel',expected_version:upcoming.version,reason:'Replace the future supplier'};
    const cancelled=await allocation.scheduleLifecycle(admin,upcoming.id,cancel,'cancel-upcoming-thursday');
    assert.equal(cancelled.lifecycle,'cancelled');
    assert.equal(cancelled.affected_draft_count,1);
    assert.deepEqual(await allocation.scheduleLifecycle(admin,upcoming.id,cancel,'cancel-upcoming-thursday'),cancelled);
    await assert.rejects(allocation.scheduleLifecycle(admin,ended.id,cancel,'cancel-upcoming-thursday'),rejects('IDEMPOTENCY_CONFLICT'));
    const nextRefresh={...nextDate,refresh:true,expected_version:stranded.version};
    await assert.rejects(allocation.materialize(admin,nextRefresh),rejects('CONFIGURATION_INCOMPLETE'));
    const replacement=await allocation.saveSchedule(admin,{...thursday,vendor_id:replacementVendor});
    const reassigned=await allocation.materialize(admin,nextRefresh);
    assert.equal(reassigned.id,stranded.id);
    assert.equal(reassigned.source_schedule_id,replacement.id);
    assert.equal(reassigned.vendor_id,replacementVendor);
    assert.equal((await db.query(`SELECT count(*)::int AS count FROM pg_tables WHERE schemaname='public' AND tablename IN ('vendors','vendor_memberships','vendor_services',
          'vendor_service_revisions','vendor_service_activity','vendor_operations','vendor_financial_documents',
          'vendor_payments','vendor_events')`)).rows[0].count,9);
  }finally{
    await db.close();
  }
});
