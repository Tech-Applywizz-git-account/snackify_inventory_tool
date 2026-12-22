import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {seededOperationsDatabase,sqlClient,ADMIN_ID,OWNER_A,OWNER_B,SESSION_A,SESSION_B} from './helpers/vendorOperationsFixture.js';
import {createVendorAllocationService} from '../src/features/vendorPlatform/allocationService.js';
import {createAllocationRepository} from '../src/features/vendorPlatform/allocationRepository.js';
const admin={id:ADMIN_ID,role:'leadership',aal:'aal1'},owner={id:OWNER_A,role:'vendor'},other={id:OWNER_B,role:'vendor'};
const pdf=Buffer.from('%PDF-1.4\nFictional local invoice');
async function fixture({withStorage=false}={}){const{db,vendors}=await seededOperationsDatabase();try{
 await db.exec('ALTER TABLE auth.users ADD COLUMN encrypted_password text');
 for(const name of ['0064_vendor_owner_fulfilment.sql','0065_vendor_operations_delivery.sql','0067_vendor_owner_session_security.sql','0068_vendor_invoices.sql']){
  if(name==='0068_vendor_invoices.sql'&&withStorage)await db.exec(`CREATE SCHEMA storage;GRANT USAGE ON SCHEMA storage TO authenticated;CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean);CREATE TABLE storage.objects(id integer,bucket_id text);ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;GRANT ALL ON storage.objects TO authenticated;CREATE POLICY old_storage_allow_all ON storage.objects TO authenticated USING(true) WITH CHECK(true);`);
  await db.exec(await readFile(new URL('./fixtures/legacy-vendor/'+name,import.meta.url),'utf8'));
 }
 await db.exec('UPDATE vendor_auth_policy SET enabled=true');
 await db.query('INSERT INTO auth.sessions VALUES($1,$2)',[ADMIN_ID,ADMIN_ID]);
 for(const [id,sid]of[[OWNER_A,SESSION_A],[OWNER_B,SESSION_B]]){const generation=(await db.query('SELECT vendor_login_ticket($1) AS g',[id])).rows[0].g;await db.query('SELECT vendor_admit_session($1,$2,$3)',[id,sid,generation]);}
 let now=new Date('2099-11-24T15:30:00Z');
 const alloc=createVendorAllocationService({repo:createAllocationRepository(sqlClient(db)),sessionGuardEnabled:true,deliveryEnabled:true,clock:()=>now,ownerAccess:async(actor,sid)=>(await db.query('SELECT vendor_owner_context($1,$2) AS data',[actor.id,sid])).rows[0].data});
 await alloc.saveSchedule(admin,{weekday:3,shift:'day',vendor_id:vendors[0].id,effective_from:'2099-11-01',effective_to:null,expected_version:0,lines:[{choice:'veg',rate_paise:10000,extra_qty:2},{choice:'non_veg',rate_paise:12500,extra_qty:0}],timing:{publish_time:'20:30',publish_day_offset:-1,response_time:'21:30',response_day_offset:-1,start_time:'13:00',end_time:'14:00',confirmed:true}});
 const draft=await alloc.materialize(admin,{meal_date:'2099-11-25',shift:'day'});const preview=await alloc.preview(admin,draft.id);let s=await alloc.publish(admin,draft.id,{expected_version:draft.version,expected_counts:preview.counts,reason:'Reviewed counts'},'invoice-publish');
 s=await alloc.respond(owner,SESSION_A,s.id,{revision_id:s.current_revision.id,expected_version:s.version,decision:'accept'},'invoice-accept');
 await alloc.confirmDelivery(admin,ADMIN_ID,s.id,{revision_id:s.current_revision.id,expected_version:s.version,result:'delivered',reason:'Receipt checked'},'invoice-delivered');
 const{createInvoiceRepository}=await import('../src/features/vendorPlatform/invoiceRepository.js');const{createInvoiceService}=await import('../src/features/vendorPlatform/invoiceService.js');
 const objects=new Map();const service=createInvoiceService({repo:createInvoiceRepository(sqlClient(db)),config:{enabled:true,billingBasisConfirmed:true,maxBytes:1048576},storage:{async upload(path,bytes){objects.set(path,bytes);},async download(path){if(!objects.has(path))throw new Error('Missing object');return objects.get(path);}}});
 const file=await service.upload(owner,SESSION_A,{buffer:pdf,mimetype:'application/pdf',originalname:'invoice.pdf'},'upload-invoice-one');
 const body={invoice_number:'INV-001',invoice_date:'2099-11-30',billing_month:'2099-11',declared_total_paise:20000,file_id:file.id,service_ids:[s.id],expected_version:0};
 return{db,alloc,service,body,file,objects,vendors,s,advance:value=>{now=new Date(value);}};
 }catch(e){await db.close();throw e;}}
test('owner submission, return, revision and exact approval lock immutable snapshots',async()=>{const f=await fixture();try{
 let invoice=await f.service.submit(owner,SESSION_A,f.body,'submit-invoice-one');assert.equal(invoice.status,'submitted');assert.equal(invoice.current_version.expected_total_paise,20000);
 assert.deepEqual(await f.service.submit(owner,SESSION_A,f.body,'submit-invoice-one'),invoice);
 invoice=await f.service.review(admin,ADMIN_ID,invoice.id,{expected_version:invoice.version,decision:'return',reason:'Please replace the unreadable scan'},'return-invoice-one');assert.equal(invoice.status,'returned');
 invoice=await f.service.submit(owner,SESSION_A,{...f.body,invoice_id:invoice.id,expected_version:invoice.version},'resubmit-invoice-one');assert.equal(invoice.versions.length,2);
 invoice=await f.service.review(admin,ADMIN_ID,invoice.id,{expected_version:invoice.version,decision:'approve'},'approve-invoice-one');assert.equal(invoice.status,'approved');assert.equal(invoice.approved_total_paise,20000);
 await assert.rejects(f.service.submit(owner,SESSION_A,{...f.body,invoice_id:invoice.id,expected_version:invoice.version},'edit-approved-one'),e=>e.status===409);
 await assert.rejects(f.db.query("UPDATE vendor_invoices SET invoice_number='changed' WHERE id=$1",[invoice.id]),/immutable/);
 await assert.rejects(f.db.query('DELETE FROM vendor_invoice_versions'),/immutable/);
 assert.equal((await f.service.download(owner,SESSION_A,f.file.id)).bytes.toString(),pdf.toString());
}finally{await f.db.close();}});
test('approval blocks mismatches, stale counts, failed delivery and duplicate approved services',async()=>{const f=await fixture();try{
 let inv=await f.service.submit(owner,SESSION_A,{...f.body,declared_total_paise:1},'mismatched-invoice');
 await assert.rejects(f.service.review(admin,ADMIN_ID,inv.id,{expected_version:inv.version,decision:'approve'},'mismatch-approval'),e=>e.code==='RECONCILIATION_HOLD');
 const correct=await f.service.submit(owner,SESSION_A,{...f.body,invoice_number:'INV-002'},'second-invoice');
 await f.service.review(admin,ADMIN_ID,correct.id,{expected_version:correct.version,decision:'approve'},'approve-second');
 await assert.rejects(f.service.review(admin,ADMIN_ID,inv.id,{expected_version:inv.version,decision:'approve'},'double-approval'),e=>e.status===409);
 assert.equal((await f.db.query('SELECT count(*)::int AS n FROM vendor_invoice_service_claims')).rows[0].n,1);
}finally{await f.db.close();}});
test('scoped private files, roles, MIME validation and revoked native sessions fail closed',async()=>{const f=await fixture();try{
 await assert.rejects(f.service.download(other,SESSION_B,f.file.id),e=>e.status===404);
 const invoice=await f.service.submit(owner,SESSION_A,f.body,'scope-check-invoice');
 await assert.rejects(f.service.detail(other,SESSION_B,invoice.id),e=>e.status===404);
 await assert.rejects(f.service.submit(other,SESSION_B,{...f.body,invoice_number:'foreign-file'},'foreign-file-invoice'),e=>e.status===404);
 await assert.rejects(f.service.review(owner,SESSION_A,invoice.id,{expected_version:invoice.version,decision:'approve'},'owner-self-approve'),e=>e.status===403);
 await assert.rejects(f.service.upload(owner,SESSION_A,{buffer:pdf,mimetype:'image/png',originalname:'spoof.png'},'spoof-upload'),e=>e.status===400);
 await assert.rejects(f.service.list({...admin,role:'office_boy'},ADMIN_ID,{}),e=>e.status===403);
 await f.db.query('SELECT vendor_revoke_session($1,$2)',[OWNER_A,SESSION_A]);await assert.rejects(f.service.submit(owner,SESSION_A,f.body,'revoked-invoice'),e=>e.status===403);
 await f.db.exec('SET ROLE authenticated');await assert.rejects(f.db.query('SELECT * FROM vendor_invoices'),/permission denied/);
}finally{await f.db.close();}});
test('approved financial base survives later count changes; adjustments append with balance guards',async()=>{const f=await fixture();try{
 let inv=await f.service.submit(owner,SESSION_A,f.body,'adjustment-invoice');inv=await f.service.review(admin,ADMIN_ID,inv.id,{expected_version:inv.version,decision:'approve'},'approval-before-adjust');
 const base=inv.approved_snapshot;const fresh=(await f.alloc.adminServices(admin,{from:'2099-11-25',to:'2099-11-25'}))[0];const preview=await f.alloc.preview(admin,f.s.id);
 await f.alloc.publish(admin,f.s.id,{expected_version:fresh.version,expected_counts:preview.counts,reason:'Later operational revision'},'later-count-revision');
 inv=await f.service.detail(owner,SESSION_A,inv.id);assert.deepEqual(inv.approved_snapshot,base);
 inv=await f.service.adjust(admin,ADMIN_ID,inv.id,{expected_adjustment_count:0,amount_paise:-1000,reason:'Approved credit correction',approval_confirmed:true},'invoice-credit-one');assert.equal(inv.adjusted_total_paise,19000);assert.equal(inv.approved_total_paise,20000);
 await assert.rejects(f.service.adjust(admin,ADMIN_ID,inv.id,{expected_adjustment_count:1,amount_paise:-20000,reason:'Invalid over-credit',approval_confirmed:true},'over-credit'),e=>e.status===409);
 await assert.rejects(f.db.query('DELETE FROM vendor_invoice_adjustments'),/immutable/);
}finally{await f.db.close();}});

test('stale source and not-delivered evidence block approval',async()=>{const f=await fixture();try{
 const inv=await f.service.submit(owner,SESSION_A,f.body,'delivery-hold-invoice');
 let current=(await f.alloc.adminServices(admin,{from:'2099-11-25',to:'2099-11-25'}))[0];
 await f.alloc.confirmDelivery(admin,ADMIN_ID,current.id,{revision_id:current.current_revision.id,expected_version:current.version,result:'not_delivered',reason:'Failure reviewed by operations'},'late-delivery-failure');
 assert.equal((await f.service.detail(owner,SESSION_A,inv.id)).current_service_checks[0].delivery_status,'not_delivered');
 await assert.rejects(f.service.review(admin,ADMIN_ID,inv.id,{expected_version:inv.version,decision:'approve'},'hold-approval'),e=>e.code==='RECONCILIATION_HOLD');
 current=(await f.alloc.adminServices(admin,{from:'2099-11-25',to:'2099-11-25'}))[0];const preview=await f.alloc.preview(admin,current.id);
 await f.alloc.publish(admin,current.id,{expected_version:current.version,expected_counts:preview.counts,reason:'Source changed before finance approval'},'stale-source-publish');
 await assert.rejects(f.service.review(admin,ADMIN_ID,inv.id,{expected_version:inv.version,decision:'approve'},'stale-source-review'),e=>e.code==='STALE_SOURCE');
 assert.equal((await f.db.query('SELECT count(*)::int AS n FROM vendor_invoice_service_claims')).rows[0].n,0);
}finally{await f.db.close();}});
test('concurrent approvals cannot double-claim a service',async()=>{const f=await fixture();try{
 const a=await f.service.submit(owner,SESSION_A,f.body,'concurrent-invoice-a');const b=await f.service.submit(owner,SESSION_A,{...f.body,invoice_number:'INV-B'},'concurrent-invoice-b');
 const results=await Promise.allSettled([f.service.review(admin,ADMIN_ID,a.id,{expected_version:a.version,decision:'approve'},'concurrent-approve-a'),f.service.review(admin,ADMIN_ID,b.id,{expected_version:b.version,decision:'approve'},'concurrent-approve-b')]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.find(r=>r.status==='rejected').reason.code,'RECONCILIATION_HOLD');
 assert.equal((await f.db.query('SELECT count(*)::int AS n FROM vendor_invoice_service_claims')).rows[0].n,1);
}finally{await f.db.close();}});
test('upload retries are bound to content; ready attachment metadata is immutable',async()=>{const f=await fixture();try{
 assert.deepEqual(await f.service.upload(owner,SESSION_A,{buffer:pdf,mimetype:'application/pdf',originalname:'invoice.pdf'},'upload-invoice-one'),f.file);assert.equal(f.objects.size,1);
 await assert.rejects(f.service.upload(owner,SESSION_A,{buffer:Buffer.from('%PDF-changed'),mimetype:'application/pdf',originalname:'invoice.pdf'},'upload-invoice-one'),e=>e.code==='IDEMPOTENCY_CONFLICT');
 await assert.rejects(f.db.query("UPDATE vendor_invoice_files SET object_path='changed' WHERE id=$1",[f.file.id]),/immutable/);
}finally{await f.db.close();}});
test('private invoice bucket stays inaccessible despite an existing permissive storage policy',async()=>{const f=await fixture({withStorage:true});try{
 assert.equal((await f.db.query("SELECT public FROM storage.buckets WHERE id='vendor-platform-invoices'")).rows[0].public,false);
 await f.db.exec("INSERT INTO storage.objects VALUES(1,'vendor-platform-invoices'),(2,'legacy-bucket');SET ROLE authenticated");
 assert.deepEqual((await f.db.query('SELECT id FROM storage.objects')).rows,[{id:2}]);
 await assert.rejects(f.db.query("INSERT INTO storage.objects VALUES(3,'vendor-platform-invoices')"),/row-level security/);
}finally{await f.db.close();}});
test('finance cannot approve a missing or corrupted private attachment',async()=>{const f=await fixture();try{
 const invoice=await f.service.submit(owner,SESSION_A,f.body,'file-integrity-invoice');
 const path=[...f.objects.keys()][0];f.objects.set(path,Buffer.from('corrupted object'));
 await assert.rejects(f.service.review(admin,ADMIN_ID,invoice.id,{expected_version:invoice.version,decision:'approve'},'corrupted-file-approval'),e=>e.code==='ATTACHMENT_UNAVAILABLE');
 assert.equal((await f.service.detail(owner,SESSION_A,invoice.id)).status,'submitted');
 assert.equal((await f.db.query('SELECT count(*)::int AS n FROM vendor_invoice_service_claims')).rows[0].n,0);
}finally{await f.db.close();}});
import {createInvoiceStorage} from '../src/features/vendorPlatform/invoiceStorage.js';
test('storage adapter refuses a public bucket before uploading or downloading',async()=>{
 let publicBucket=true,writes=0;const bucket={async upload(_path,_bytes,options){writes++;assert.equal(options.upsert,false);return{error:null};},async download(){return{data:new Blob([pdf]),error:null};}};
 const storage=createInvoiceStorage({storage:{from:()=>bucket,async getBucket(){return{data:{public:publicBucket},error:null};}}});
 await assert.rejects(storage.upload('private-path',pdf,'application/pdf'),/private/i);assert.equal(writes,0);
 await assert.rejects(storage.download('private-path'),/private/i);
 publicBucket=false;await storage.upload('private-path',pdf,'application/pdf');assert.equal(writes,1);assert.equal((await storage.download('private-path')).toString(),pdf.toString());
});
test('two-sided scans and reversals cannot rewrite an approved invoice or its frozen quantities',async()=>{const f=await fixture();try{
 await f.db.exec('ALTER TABLE auth.users ADD COLUMN phone text;ALTER TABLE auth.users ADD COLUMN email text;ALTER TABLE auth.users ADD COLUMN raw_user_meta_data jsonb;ALTER TABLE meal_bookings ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE;CREATE TABLE meal_checkins(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),meal_booking_id uuid UNIQUE,meal_date date,meal_choice text,checked_in_at timestamptz DEFAULT now(),checked_in_by uuid,created_at timestamptz DEFAULT now())');
 for(const name of ['0070_vendor_staff_access.sql','0071_vendor_staff_assignments.sql','0072_vendor_meal_scan_sides.sql','0073_vendor_scan_reporting.sql'])await f.db.exec(await readFile(new URL('./fixtures/legacy-vendor/'+name,import.meta.url),'utf8'));
 await f.db.exec('UPDATE vendor_staff_policy SET enabled=true;UPDATE vendor_staff_assignment_policy SET enabled=true;UPDATE vendor_meal_scan_policy SET enabled=true;UPDATE vendor_scan_report_policy SET enabled=true,max_days=62,max_page_size=50');await f.db.query("INSERT INTO meal_bookings(user_id,meal_date,choice) VALUES($1,'2099-11-25','veg')",[ADMIN_ID]);
 const latest=(await f.db.query('SELECT version FROM vendor_services WHERE id=$1',[f.s.id])).rows[0];const preview=await f.alloc.preview(admin,f.s.id);let service=await f.alloc.publish(admin,f.s.id,{expected_version:latest.version,expected_counts:preview.counts,reason:'Updated fictional roster'},'invoice-scan-publish');service=await f.alloc.respond(owner,SESSION_A,service.id,{expected_version:service.version,revision_id:service.current_revision.id,decision:'accept'},'invoice-scan-accept');
 let invoice=await f.service.submit(owner,SESSION_A,{...f.body,declared_total_paise:30000},'invoice-scan-submit');invoice=await f.service.review(admin,ADMIN_ID,invoice.id,{expected_version:invoice.version,decision:'approve'},'invoice-scan-approve');const before=(await f.db.query('SELECT to_jsonb(i) AS d FROM vendor_invoices i WHERE id=$1',[invoice.id])).rows[0].d;const versions=(await f.db.query('SELECT to_jsonb(v) AS d FROM vendor_invoice_versions v ORDER BY id')).rows;
 await f.db.exec("CREATE OR REPLACE FUNCTION vendor_scan_now() RETURNS timestamptz LANGUAGE sql AS $$SELECT '2099-11-25T08:00Z'::timestamptz$$");await f.db.query('SELECT vendor_scan_cutover($1,$2,$3,$4,$5,$6,$7)',[ADMIN_ID,service.id,service.version,'2099-11-25T07:00Z','2099-11-25T10:00Z','2099-11-25T11:00Z','Invoice regression fixture']);const booking=(await f.db.query('SELECT id FROM meal_bookings LIMIT 1')).rows[0].id;
 for(const[actor,sid,side]of[[OWNER_A,SESSION_A,'vendor'],[ADMIN_ID,ADMIN_ID,'office']]){const scan=(await f.db.query("SELECT vendor_meal_scan($1,$2,$3,$4,'2099-11-25',$5,$6,$7) AS d",[actor,sid,service.id,booking,service.current_revision.id,side,'invoice-scan-'+side])).rows[0].d;await f.db.query('SELECT vendor_meal_scan_reverse($1,$2,$3,$4,$5,$6,$7)',[actor,sid,scan.scan_id,scan.state_version,'Invoice invariant correction','invoice-reverse-'+side,side]);}
 const compared=(await f.db.query("SELECT vendor_scan_report($1,$2,$3,'vendor') AS d",[OWNER_A,SESSION_A,{from:'2099-11-25',to:'2099-11-25'}])).rows[0].d;assert.equal(compared.totals.published,3);assert.equal(compared.provenance_warnings.reversal_events,2);
 assert.deepEqual((await f.db.query('SELECT to_jsonb(i) AS d FROM vendor_invoices i WHERE id=$1',[invoice.id])).rows[0].d,before);assert.deepEqual((await f.db.query('SELECT to_jsonb(v) AS d FROM vendor_invoice_versions v ORDER BY id')).rows,versions);assert.equal(before.approved_total_paise,30000);
 }finally{await f.db.close();}});

test('invoice eligibility reserves pending and returned claims and rejects undelivered submissions',async()=>{const f=await fixture();try{
 await f.db.exec(await readFile(new URL('./fixtures/legacy-vendor/0082_vendor_invoice_eligibility.sql',import.meta.url),'utf8'));
 const a=await f.service.submit(owner,SESSION_A,f.body,'eligibility-first');
 await assert.rejects(f.service.submit(owner,SESSION_A,{...f.body,invoice_number:'INV-DUP'},'eligibility-duplicate'),e=>e.code==='RECONCILIATION_HOLD');
 let choices=await f.service.candidates(owner,SESSION_A,'2099-11');assert.equal(choices[0].invoice_eligibility.eligible,false);assert.equal(choices[0].invoice_eligibility.invoice_id,a.id);
 const returned=await f.service.review(admin,ADMIN_ID,a.id,{expected_version:a.version,decision:'return',reason:'Replace attachment'},'eligibility-return');
 await assert.rejects(f.service.submit(owner,SESSION_A,{...f.body,invoice_number:'INV-OTHER'},'eligibility-return-duplicate'),e=>e.code==='RECONCILIATION_HOLD');
 const revised=await f.service.submit(owner,SESSION_A,{...f.body,invoice_id:returned.id,expected_version:returned.version},'eligibility-revise');assert.equal(revised.status,'submitted');
 let current=(await f.alloc.adminServices(admin,{from:'2099-11-25',to:'2099-11-25'}))[0];await f.alloc.confirmDelivery(admin,ADMIN_ID,current.id,{revision_id:current.current_revision.id,expected_version:current.version,result:'not_delivered',reason:'Delivery correction'},'eligibility-undelivered');
 const again=await f.service.review(admin,ADMIN_ID,revised.id,{expected_version:revised.version,decision:'return',reason:'Resolve delivery'},'eligibility-return-again');
 await assert.rejects(f.service.submit(owner,SESSION_A,{...f.body,invoice_id:again.id,expected_version:again.version},'eligibility-invalid-delivery'),e=>e.code==='RECONCILIATION_HOLD');
}finally{await f.db.close();}});

test('second invoice offers only remaining services and returned invoice resubmits without duplicate claims',async()=>{const f=await fixture();try{
 await f.db.exec(await readFile(new URL('./fixtures/legacy-vendor/0082_vendor_invoice_eligibility.sql',import.meta.url),'utf8'));
 await f.alloc.saveSchedule(admin,{weekday:3,shift:'night',vendor_id:f.vendors[0].id,effective_from:'2099-11-01',effective_to:null,expected_version:0,lines:[{choice:'veg',rate_paise:10000,extra_qty:2},{choice:'non_veg',rate_paise:12500,extra_qty:0}],timing:{publish_time:'00:15',publish_day_offset:0,response_time:'09:00',response_day_offset:0,start_time:'22:00',end_time:'23:00',confirmed:true}});
 const draft=await f.alloc.materialize(admin,{meal_date:'2099-11-25',shift:'night'}),preview=await f.alloc.preview(admin,draft.id);
 f.advance('2099-11-24T18:45:00Z');
 let second=await f.alloc.publish(admin,draft.id,{expected_version:draft.version,expected_counts:preview.counts,reason:'Second service'},'remaining-publish');
 let choices=await f.service.candidates(owner,SESSION_A,'2099-11');assert.equal(choices.find(s=>s.id===second.id).invoice_eligibility.eligible,false);
 second=await f.alloc.respond(owner,SESSION_A,second.id,{revision_id:second.current_revision.id,expected_version:second.version,decision:'accept'},'remaining-accept');
 choices=await f.service.candidates(owner,SESSION_A,'2099-11');assert.equal(choices.find(s=>s.id===second.id).invoice_eligibility.eligible,false);
 await f.alloc.confirmDelivery(admin,ADMIN_ID,second.id,{revision_id:second.current_revision.id,expected_version:second.version,result:'delivered',reason:'Confirmed arrival'},'remaining-delivery');
 const first=await f.service.submit(owner,SESSION_A,f.body,'remaining-first');
 choices=await f.service.candidates(owner,SESSION_A,'2099-11');assert.deepEqual(choices.filter(s=>s.invoice_eligibility.eligible).map(s=>s.id),[second.id]);
 const secondBody={...f.body,invoice_number:'INV-REMAINING',service_ids:[second.id]};const next=await f.service.submit(owner,SESSION_A,secondBody,'remaining-next');
 choices=await f.service.candidates(owner,SESSION_A,'2099-11');assert.equal(choices.filter(s=>s.invoice_eligibility.eligible).length,0);
 const approved=await f.service.review(admin,ADMIN_ID,first.id,{expected_version:first.version,decision:'approve'},'remaining-approve');assert.equal(approved.status,'approved');
 await assert.rejects(f.service.submit(owner,SESSION_A,{...f.body,invoice_number:'INV-PAID-DUP'},'remaining-approved-duplicate'),e=>e.code==='RECONCILIATION_HOLD');
 const returned=await f.service.review(admin,ADMIN_ID,next.id,{expected_version:next.version,decision:'return',reason:'Correct document'},'remaining-return');
 const revised=await f.service.submit(owner,SESSION_A,{...secondBody,invoice_id:returned.id,expected_version:returned.version},'remaining-revise');assert.equal(revised.id,next.id);assert.equal(revised.versions.length,2);
 assert.equal((await f.service.candidates(owner,SESSION_A,'2099-11')).filter(s=>s.invoice_eligibility.eligible).length,0);
}finally{await f.db.close();}});

test('calculated totals and document-only revisions are enforced in the submission transaction', async () => {
 const f = await fixture();
 try {
  for (const name of ['0082_vendor_invoice_eligibility.sql', '0083_vendor_invoice_document_revision.sql'])
   await f.db.exec(await readFile(new URL('./fixtures/legacy-vendor/'+name, import.meta.url), 'utf8'));
  const invoice = await f.service.submit(owner, SESSION_A, {...f.body, declared_total_paise: 1}, 'calculated-invoice');
  assert.equal(invoice.current_version.declared_total_paise, invoice.current_version.expected_total_paise);
  assert.equal(invoice.current_version.declared_total_paise, 20000);
  const returned = await f.service.review(admin, ADMIN_ID, invoice.id, {expected_version: invoice.version, decision: 'return', reason: 'Replace unreadable document'}, 'return-document');
  const body = {...f.body, invoice_id: returned.id, expected_version: returned.version};
  await assert.rejects(f.service.submit(owner, SESSION_A, body, 'same-document'), /replacement invoice document/);
  const file = await f.service.upload(owner, SESSION_A, {buffer: Buffer.concat([pdf, Buffer.from('replacement')]), mimetype: 'application/pdf', originalname: 'replacement.pdf'}, 'upload-replacement');
  for (const [index, change] of [{invoice_number:'INV-OTHER'}, {invoice_date:'2099-11-29'}, {billing_month:'2099-12'}, {declared_total_paise: 1}, {service_ids:[ADMIN_ID]}].entries())
   await assert.rejects(f.service.submit(owner, SESSION_A, {...body, file_id: file.id, ...change}, 'changed-details-'+index), e => e.status===400);
  const revised = await f.service.submit(owner, SESSION_A, {...body, file_id: file.id}, 'valid-replacement');
  assert.equal(revised.status, 'submitted');
  assert.equal(revised.current_version.file_id, file.id);
  assert.deepEqual(revised.current_version.services, invoice.current_version.services);
  assert.equal(revised.versions.length, 2);
  const approved = await f.service.review(admin, ADMIN_ID, revised.id, {expected_version: revised.version, decision: 'approve'}, 'approve-replacement');
  assert.equal(approved.approved_total_paise, 20000);
 } finally {
  await f.db.close();
 }
});
