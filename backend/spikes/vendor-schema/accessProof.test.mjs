import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { applyProofSchema, createFixtureIdentity } from './previewFixtures.mjs';
import { test } from 'node:test';
import express from 'express';
import sharp from 'sharp';
import { createMealQrToken } from '../../src/features/mealCheckin/service.js';
import { createMealScanRouter } from '../../src/features/vendorPlatform/mealScanRouter.js';
import { createScanCutoverProofRouter } from './scanCutoverRepository.mjs';
import { createNineTableScanReportRepository } from './scanReadRepository.mjs';
import { createScanReportService } from '../../src/features/vendorPlatform/scanReportService.js';
import { createMealScanService } from '../../src/features/vendorPlatform/mealScanService.js';
import { createStaffCheckinService } from '../../src/features/vendorPlatform/staffCheckinService.js';
import { cleanupStaffCheckinPhotos } from '../../src/features/vendorPlatform/staffCheckinCleanup.js';
import { compactTableNames, createNineTableAssignmentRepository, createNineTableCheckinRepository } from './staffOperationsRepository.mjs';
import { createNineTableScanRepository } from './scanProofRepository.mjs';
import { PGlite } from '@electric-sql/pglite';
import { createVendorAllocationService } from '../../src/features/vendorPlatform/allocationService.js';
import { createVendorPlatformRouters } from '../../src/features/vendorPlatform/router.js';
import { createVendorPlatformService } from '../../src/features/vendorPlatform/service.js';
import { createStaffAssignmentService } from '../../src/features/vendorPlatform/staffAssignmentService.js';
import { createInvoiceService } from '../../src/features/vendorPlatform/invoiceService.js';
import { createPaymentService } from '../../src/features/vendorPlatform/paymentService.js';
import { createNineTableInvoiceRepository, createNineTablePaymentRepository } from './financeRepository.mjs';
import { createStaffService } from '../../src/features/vendorPlatform/staffService.js';
import { createNineTableAccessRepositories } from './accessRepository.mjs';
import { createNineTableAllocationRepository } from './allocationRepository.mjs';

test('nine-table access, assignments, photo attendance and independent office and vendor scans',async()=>{
  const db=new PGlite();
  let server;
  try{
    await applyProofSchema(db);
    const admin={id:randomUUID(),role:'leadership',aal:'aal2'}, adminSession=randomUUID();
    await db.query('INSERT INTO public.profiles(id,role) VALUES ($1,$2)',[admin.id,admin.role]);
    const office={id:randomUUID(),role:'office_boy',aal:'aal2'}, officeSession=randomUUID();
    await db.query('INSERT INTO public.profiles(id,role) VALUES ($1,$2)',[office.id,office.role]);
    await db.query('INSERT INTO auth.sessions VALUES ($1,$2),($3,$4)',[officeSession,office.id,adminSession,admin.id]);
    const native=createFixtureIdentity(db),invitations=new Map(),recoveryMessages=[];
    let now=new Date('2027-01-31T20:30:00+05:30');
    const clock=()=>now;
    const repos=createNineTableAccessRepositories(db,clock);
    const owners=createVendorPlatformService({repo:repos.owner,native,appUrl:'http://127.0.0.1',sessionGuardEnabled:true,
      recoveryEnabled:true,sendInvitation:async (email,link)=>invitations.set(email,link),
      sendRecovery:async(email,link)=>recoveryMessages.push({email,link})});
    const staff=createStaffService({repo:repos.staff,native,config:{
      enabled:true,providerVerified:true,minPasswordLength:12,tempSeconds:600,sessionSeconds:1800,
    }});
    const assignments=createStaffAssignmentService({repo:createNineTableAssignmentRepository(db,repos),config:{enabled:true}});
    const photos=new Map();
    let duringUpload,failedRemoval;
    const photoStorage={
      async upload(path,bytes){
        photos.set(path,Buffer.from(bytes));
        const callback=duringUpload;
        duringUpload=null;
        if(callback)await callback();
      },
      async download(path){return photos.get(path);},
      async remove(path){
        if(path===failedRemoval){failedRemoval=null;throw Error('Fictional storage outage');}
        photos.delete(path);
      },
    };
    const checkinRepo=createNineTableCheckinRepository(db,repos,clock);
    const checkin=createStaffCheckinService({repo:checkinRepo,storage:photoStorage,config:{enabled:true}});
    const secret='local-fictional-nine-table-qr-signing-key';
    const scanRepo=createNineTableScanRepository(db,repos,clock);
    const scans=createMealScanService({repo:scanRepo,config:{enabled:true,secret}});
    const reports=createScanReportService({repo:createNineTableScanReportRepository(db,repos),config:{
      enabled:true,maxDays:62,maxPageSize:100,
    }});
    const allocationRepo=createNineTableAllocationRepository(db,clock,{checkOwner:repos.ownerCheck});
    const allocation=createVendorAllocationService({repo:allocationRepo,clock,ownerAccess:allocationRepo.ownerAccess,sessionGuardEnabled:true});
    const financeConfig={enabled:true,billingBasisConfirmed:true,maxBytes:1048576,paymentsEnabled:true};
    const invoices=createInvoiceService({repo:createNineTableInvoiceRepository(db,{checkOwner:repos.ownerCheck}),config:financeConfig});
    const payments=createPaymentService({repo:createNineTablePaymentRepository(db,clock,{checkOwner:repos.ownerCheck}),config:financeConfig});
    const routers=createVendorPlatformRouters(owners,allocation,{
      staff,staffEnabled:true,assignments,assignmentsEnabled:true,authMax:60,staffLoginMax:40,recoveryEnabled:true,
      checkin,checkinEnabled:true,scans,scanningEnabled:true,reports,comparisonEnabled:true,
      invoices,invoicesEnabled:true,payments,paymentsEnabled:true,
    });
    const app=express();
    app.use(express.json());
    app.use('/api/auth/vendor-platform',routers.auth);
    const authenticate=(req,res,next)=>{
      const token=req.get('authorization')?.slice('Bearer '.length);
      if(token==='fixture-admin'){
        req.user=admin;
        req.jwt='fixture.'+Buffer.from(JSON.stringify({session_id:adminSession})).toString('base64url')+'.fixture';
        return next();
      }
      if(token==='fixture-office'){
        req.user=office;
        req.jwt='fixture.'+Buffer.from(JSON.stringify({session_id:officeSession})).toString('base64url')+'.fixture';
        return next();
      }
      const entry=native.tokens.get(token);
      if(!entry)return res.status(401).json({code:'UNAUTHENTICATED'});
      req.user={id:entry.user.id,role:'vendor'};
      req.jwt=token;
      next();
    };
    app.use('/api/vendor-platform',authenticate,routers.api);
    app.use('/api/meal-checkin',authenticate,createMealScanRouter(scans,{enabled:true,side:'office',reports,comparisonEnabled:true}));
    app.use('/proof/admin',authenticate,createScanCutoverProofRouter(db,clock));
    server=app.listen(0,'127.0.0.1');
    await once(server,'listening');
    const origin='http://127.0.0.1:'+server.address().port;
    let seq=0;
    async function request(path,{token,body,method=body?'POST':'GET',status=200,code,key}={}){
      const headers={'Idempotency-Key':key??'fixture-access-'+(++seq)};
      if(!(body instanceof FormData))headers['Content-Type']='application/json';
      if(token)headers.Authorization='Bearer '+token;
      const response=await fetch(origin+path,{method,headers,body:body instanceof FormData?body:body&&JSON.stringify(body)});
      if(response.ok&&response.headers.get('content-type')?.startsWith('image/jpeg'))return Buffer.from(await response.arrayBuffer());
      const payload=await response.json();
      assert.equal(response.status,status,JSON.stringify(payload));
      if(code)assert.equal(payload.code,code);
      return payload.access_token?payload:payload.data??payload;
    }
    const api='/api/vendor-platform', auth='/api/auth/vendor-platform';
    const password='FictionalOwner123!';
    async function onboard(name,email){
      const business=await request(api+'/admin/vendors',{token:'fixture-admin',body:{name,owner_name:name+' Owner',owner_email:email},status:201});
      assert.equal(business.membership.invitation_status,'sent');
      await request(auth+'/login',{body:{identifier:email,password},status:401,code:'INVALID_CREDENTIALS'});
      const token_hash=new URLSearchParams(new URL(invitations.get(email)).hash.slice(1)).get('token_hash');
      assert.equal((await request(auth+'/accept',{body:{token_hash,password}})).accepted,true);
      const login=await request(auth+'/login',{body:{identifier:email,password}});
      assert.equal((await request(api+'/me',{token:login.access_token})).vendor.id,business.vendor.id);
      return login;
    }
    const owner=await onboard('Cedar Kitchen','cedar@example.test');
    const other=await onboard('Harbor Kitchen','harbor@example.test');
    const token=owner.access_token;
    const duplicate={name:'Duplicate',owner_name:'Duplicate Owner',owner_email:'cedar@example.test'};
    await request(api+'/admin/vendors',{token:'fixture-admin',body:duplicate,status:409,code:'IDENTITY_CONFLICT'});
    const mealDate='2027-02-01',booking=randomUUID(),employee=randomUUID();
    await db.query("INSERT INTO public.profiles(id,role) VALUES ($1,'staff')",[employee]);
    await db.query("INSERT INTO public.meal_bookings(id,user_id,meal_date,choice) VALUES ($1,$2,$3,'veg')",[booking,employee,mealDate]);
    const historicalBooking=randomUUID(), unknownBooking=randomUUID();
    const historicalEmployee=randomUUID(), unknownEmployee=randomUUID();
    const legacyId=randomUUID(), unknownId=randomUUID();
    await db.query("INSERT INTO public.profiles(id,role,full_name) VALUES ($1,'staff','Fictional Office Meal'),($2,'staff','Fictional Unknown Meal')",
      [historicalEmployee,unknownEmployee]);
    await db.query("INSERT INTO public.meal_bookings(id,user_id,meal_date,choice) VALUES ($1,$2,$5,'veg'),($3,$4,$5,'veg')",
      [historicalBooking,historicalEmployee,unknownBooking,unknownEmployee,mealDate]);
    const appendLegacy=(id,bookingId,actor)=>db.query(`INSERT INTO public.meal_checkins
      (id,meal_booking_id,meal_date,meal_choice,checked_in_by,checked_in_at) VALUES ($1,$2,$3,'veg',$4,$5)`,
    [id,bookingId,mealDate,actor,'2027-02-01T07:20:00Z']);
    await appendLegacy(legacyId,historicalBooking,office.id);
    await appendLegacy(unknownId,unknownBooking,null);
    const activeLegacy=async()=> (await db.query(`SELECT id,checked_in_by FROM
      public.vendor_active_office_checkins ORDER BY id`)).rows;
    assert.equal((await activeLegacy()).length,2);
    const vendorId=(await request(api+'/me',{token})).vendor.id;
    await request(api+'/admin/weekly-schedule',{token:'fixture-admin',method:'PUT',body:{
      weekday:1,shift:'day',vendor_id:vendorId,effective_from:mealDate,effective_to:null,expected_version:0,
      lines:[{choice:'veg',rate_paise:10000,extra_qty:0}],
      timing:{publish_time:'20:30',publish_day_offset:-1,response_time:'22:30',response_day_offset:-1,start_time:'13:00',end_time:'14:00',confirmed:true},
    }});
    const draft=await request(api+'/admin/services/materialize',{token:'fixture-admin',body:{meal_date:mealDate,shift:'day'}});
    const service=await request(api+'/admin/services/'+draft.id+'/send-count',{token:'fixture-admin',body:{
      expected_version:draft.version,expected_counts:{veg:3},reason:'Review Monday lunch counts',
    }});
    const servicePath=api+'/services/'+service.id,revision=service.current_revision.id;
    await request(servicePath+'/respond',{token,body:{expected_version:service.version,revision_id:revision,decision:'accept'}});
    const cutoverPath='/proof/admin/services/'+service.id;
    const currentVersion=(await db.query('SELECT version FROM public.vendor_services WHERE id=$1',[service.id])).rows[0].version;
    const cutover={expected_version:currentVersion,opens_at:'2027-02-01T13:00:00+05:30',
      closes_at:'2027-02-01T14:00:00+05:30',reversal_until:'2027-02-01T15:00:00+05:30',reason:'Approve fictional scan window'};
    const approve=(body,status=200,code)=>request(cutoverPath+'/scan-cutover',{token:'fixture-admin',body,status,code});
    const importCheck=(id,body,status=200,code)=>request(cutoverPath+'/legacy-checkins/'+id+'/import',
      {token:'fixture-admin',body,status,code});
    await request(cutoverPath+'/legacy-checkins',{token:'fixture-office',status:403});
    assert.equal((await request(cutoverPath+'/legacy-checkins',{token:'fixture-admin'}))
      .filter(r=>r.classification==='review_required'&&r.has_current_manifest).length,2);
    await approve({...cutover,expected_version:currentVersion+1},409,'STALE_VERSION');
    await approve(cutover,422,'CONFIGURATION_INCOMPLETE');
    const trustedEvidence={classification:'office',evidence:'Matched the signed office log'};
    assert.deepEqual(await importCheck(legacyId,trustedEvidence),await importCheck(legacyId,trustedEvidence));
    await importCheck(legacyId,{...trustedEvidence,evidence:'Different historical evidence'},409,'SCAN_MAPPING_REQUIRED');
    await importCheck(unknownId,trustedEvidence,409,'SCAN_MAPPING_REQUIRED');
    await importCheck(unknownId,{classification:'unclassified',evidence:'No actor in the historical log'});
    assert.equal(await scanRepo.legacyTarget(office.id,officeSession,booking,mealDate),null);
    const beforeCutover=await activeLegacy();
    assert.equal(beforeCutover.length,2);
    assert.deepEqual(await approve(cutover),{service_id:service.id,enabled:true});
    assert.deepEqual(await activeLegacy(),beforeCutover.filter(r=>r.id===legacyId));
    assert.deepEqual(await scanRepo.legacyTarget(office.id,officeSession,booking,mealDate),{service_id:service.id,revision_id:revision});
    await assert.rejects(scanRepo.legacyTarget(office.id,officeSession,randomUUID(),mealDate),e=>e.code==='SCAN_MAPPING_REQUIRED');
    await assert.rejects(scanRepo.legacyTarget(office.id,randomUUID(),booking,mealDate),e=>e.status===403);
    await approve({...cutover,expected_version:currentVersion+1},409,'SCAN_CUTOVER');
    await importCheck(legacyId,trustedEvidence,409,'SCAN_CUTOVER');
    await assert.rejects(appendLegacy(randomUUID(),booking,office.id),/SCAN_CUTOVER/);
    await assert.rejects(db.query('DELETE FROM public.meal_checkins WHERE id=$1',[legacyId]),/immutable/);
    const officeService='/api/meal-checkin/services/'+service.id;
    const reportFilters='?from='+mealDate+'&to='+mealDate+'&shift=day';
    const comparisonFilters='?date='+mealDate+'&shift=day';
    const officeRequest=path=>request('/api/meal-checkin'+path,{token:'fixture-office'});
    const upcoming=await request(officeService+'/office-roster?status=checked_in&search=Fictional',{token:'fixture-office'});
    assert.equal(upcoming.scan_status,'upcoming');
    assert.deepEqual(upcoming.summary,{booked:3,checked_in:1,not_checked_in:2,unavailable:0});
    assert.equal(upcoming.total,1);
    assert.equal(upcoming.rows[0].booking_id,historicalBooking);
    const firstPage=await officeRequest('/comparison-roster'+comparisonFilters+'&limit=1');
    assert.deepEqual(firstPage.summary,{total:3,matched:0,office_only:1,vendor_only:0,neither:2});
    const secondPage=await officeRequest('/comparison-roster'+comparisonFilters+'&limit=1&page=1&snapshot_id='+firstPage.snapshot_id);
    assert.notEqual(firstPage.rows[0].booking_id,secondPage.rows[0].booking_id);
    assert.equal(firstPage.provenance_warnings.legacy_unclassified,1);
    await request(api+'/comparison-roster'+comparisonFilters,{token,status:403,code:'FORBIDDEN'});
    await request(api+'/scan-reports'+reportFilters+'&service_id='+service.id,{token:other.access_token,status:404});
    const ownerReport=await request(api+'/scan-reports'+reportFilters,{token});
    assert.equal(ownerReport.totals.office_only,1);
    assert.equal(JSON.stringify(ownerReport).includes(historicalBooking),false);
    now=new Date('2027-02-01T12:59:00+05:30');
    const phone='+919900000231', staffDetails={name:'Serving Staff',phone_e164:phone,reason:'Fictional staff assignment'};
    const made=await request(api+'/staff',{token,body:staffDetails,key:'staff-create-initial'});
    assert.equal(made.state,'password_required');
    assert.equal(made.temporary_password.length,16);
    const replay=await request(api+'/staff',{token,body:staffDetails,key:'staff-create-initial'});
    assert.equal(replay.replayed,true);
    assert.equal(replay.temporary_password,undefined);
    const staffPath=api+'/staff/'+made.staff_id;
    const temp=await request(auth+'/staff/login',{body:{phone,password:made.temporary_password}});
    assert.equal((await request(api+'/me',{token:temp.access_token})).access_scope,'password_change');
    await assert.rejects(repos.staff.context(made.staff_id,temp.session_id,'full'),e=>e.status===403);
    await request(api+'/invoices',{token:temp.access_token,status:403,code:'STAFF_SCOPE_DENIED'});
    const nextPassword='FictionalServing456!';
    await request(api+'/staff/change-password',{token:temp.access_token,
      body:{current_password:'bad password',new_password:nextPassword},status:401,code:'INVALID_CREDENTIALS'});
    assert.equal((await request(api+'/me',{token:temp.access_token})).password_required,true);
    assert.equal((await request(api+'/staff/change-password',{token:temp.access_token,
      body:{current_password:made.temporary_password,new_password:nextPassword}})).fresh_login_required,true);
    await request(api+'/me',{token:temp.access_token,status:403,code:'FORBIDDEN'});
    await request(auth+'/staff/login',{body:{phone,password:made.temporary_password},status:401});
    const logoutProof=await request(auth+'/staff/login',{body:{phone,password:nextPassword}});
    assert.equal((await request(api+'/logout',{token:logoutProof.access_token,body:{}})).logged_out,true);
    await request(api+'/me',{token:logoutProof.access_token,status:403});
    const regular=await request(auth+'/staff/login',{body:{phone,password:nextPassword}});
    assert.equal((await request(api+'/me',{token:regular.access_token})).access_scope,'full');
    await request(api+'/services?from=2027-02-01&to=2027-02-01',{token:regular.access_token,status:403,code:'STAFF_SCOPE_DENIED'});
    const permission={expected_version:0,scan_meals:true,reverse_own_scans:false,reason:'Allow meal scanning'};
    await request(staffPath+'/permissions',{token:other.access_token,method:'PUT',body:permission,status:404,code:'NOT_FOUND'});
    const grant=await request(staffPath+'/permissions',{token,method:'PUT',body:permission,key:'staff-permission-grant'});
    assert.equal(grant.permissions.version,1);
    assert.deepEqual(await request(staffPath+'/permissions',{token,method:'PUT',body:permission,key:'staff-permission-grant'}),grant);
    await request(staffPath+'/permissions',{token,method:'PUT',body:permission,status:409,code:'STALE_VERSION'});
    assert.equal((await request(api+'/me',{token:regular.access_token})).permissions.scan_meals,true);
    const assignment='/services/'+service.id;
    const assign=(expected_version,active,key)=>request(staffPath+assignment,{
      token,method:'PUT',body:{expected_version,active,reason:'Set service assignment'},key,
    });
    const staffToken=regular.access_token;
    const scanBody={token:createMealQrToken({bookingId:booking,mealDate,secret}),expected_revision_id:revision};
    const vendorScan=servicePath+'/vendor-scan', officeScan='/api/meal-checkin/services/'+service.id+'/office-scan';
    await request(vendorScan,{token:staffToken,body:scanBody,status:403,code:'FORBIDDEN'});
    await request(staffPath+assignment,{token:other.access_token,method:'PUT',body:{
      expected_version:0,active:true,reason:'Foreign business assignment',
    },status:404});
    const assigned=await assign(0,true,'staff-assign-initial');
    assert.deepEqual(await assign(0,true,'staff-assign-initial'),assigned);
    const work=await request(api+'/assigned-services?from='+mealDate+'&to='+mealDate,{token:staffToken});
    assert.deepEqual(work.services.map(s=>s.id),[service.id]);
    const assignedList=await request(servicePath+'/staff-assignments?list=assigned',{token});
    assert.equal(assignedList.service.revision_id,revision);
    assert.equal(assignedList.rows[0].assignment.active,true);
    const scanList=await request(api+'/scan-services?from='+mealDate+'&to='+mealDate,{token:staffToken});
    assert.equal(scanList[0].scan_ready,true);
    await request(vendorScan,{token:staffToken,body:scanBody,status:409,code:'SCAN_WINDOW_CLOSED'});
    const png=await sharp({create:{width:16,height:16,channels:3,background:'#527e65'}}).png().toBuffer();
    function photoForm(){
      const form=new FormData();
      form.append('photo',new Blob([png],{type:'image/png'}),'fixture.png');
      return form;
    }
    const checkinPath=servicePath+'/staff-checkin';
    await request(checkinPath,{token:staffToken,body:photoForm(),status:409,code:'CHECKIN_WINDOW_CLOSED'});
    now=new Date('2027-02-01T13:00:00+05:30');
    await request(vendorScan,{token:staffToken,body:scanBody,status:409,code:'CHECKIN_REQUIRED'});
    const imported=await request(officeService+'/office-scans',{token:'fixture-office'});
    const importedScan=imported.scans.find(s=>s.booking_id===historicalBooking);
    assert.equal(importedScan.actor_id,office.id);
    const importedScanBody={...scanBody,token:createMealQrToken({bookingId:historicalBooking,mealDate,secret})};
    assert.equal((await request(officeScan,{token:'fixture-office',body:importedScanBody})).status,'already_recorded');
    await officeRequest('/services/'+service.id+'/scan-unmatched?side=office_only').then(r=>{
      assert.deepEqual(r.rows.map(r=>r.booking_id),[historicalBooking]);
    });
    const importedReversed=await request('/api/meal-checkin/scans/'+importedScan.scan_id+'/reverse',{token:'fixture-office',
      body:{expected_state_version:importedScan.state_version,reason:'Correct the historical check-in'}});
    assert.deepEqual(importedReversed.counts,{office:0,vendor:0});
    assert.deepEqual(await activeLegacy(),[]);
    assert.equal((await db.query('SELECT count(*)::int AS count FROM public.meal_checkins')).rows[0].count,2);
    await request('/api/meal-checkin/comparison-roster'+comparisonFilters+'&page=1&snapshot_id='+firstPage.snapshot_id,
      {token:'fixture-office',status:409,code:'STALE_VERSION'});
    assert.equal((await officeRequest('/scan-reports'+reportFilters)).provenance_warnings.reversal_events,1);
    const correctedRoster=await request(officeService+'/office-roster?status=not_checked_in',{token:'fixture-office'});
    assert.equal(correctedRoster.corrections[0].booking_id,historicalBooking);
    assert.equal(correctedRoster.summary.checked_in,0);

    await request(officeScan,{token:'fixture-office',body:{...scanBody,expected_revision_id:randomUUID()},status:409,code:'STALE_VERSION'});
    await db.query('UPDATE public.profiles SET meals_blocked=true WHERE id=$1',[employee]);
    await request(officeScan,{token:'fixture-office',body:scanBody,status:404,code:'NOT_FOUND'});
    await db.query('UPDATE public.profiles SET meals_blocked=false WHERE id=$1',[employee]);
    const officeResult=await request(officeScan,{token:'fixture-office',body:scanBody});
    assert.deepEqual(officeResult.counts,{office:1,vendor:0});
    duringUpload=()=>assign(1,false,'remove-during-photo');
    await request(checkinPath,{token:staffToken,body:photoForm(),status:403,code:'FORBIDDEN'});
    assert.deepEqual((await request(api+'/assigned-services?from='+mealDate+'&to='+mealDate,{token:staffToken})).services,[]);
    await assign(2,true,'restore-after-photo');
    now=new Date('2027-02-01T13:02:01+05:30');
    const photo=await request(checkinPath,{token:staffToken,body:photoForm(),key:'confirmed-photo'});
    assert.equal(photo.status,'checked_in');
    assert.deepEqual(await request(checkinPath,{token:staffToken,body:photoForm(),key:'confirmed-photo'}),photo);
    const ownerPhotos=await request(servicePath+'/staff-checkins',{token});
    assert.deepEqual(ownerPhotos.rows.map(c=>c.checkin_id),[photo.checkin_id]);
    const photoPath=api+'/staff-checkins/'+photo.checkin_id+'/photo';
    const bytes=await request(photoPath,{token});
    assert.equal((await sharp(bytes).metadata()).format,'jpeg');
    const {object_path:confirmedObject}=await checkinRepo.photoAccess(owner.data.profile.id,
      native.tokens.get(token).session_id,photo.checkin_id);
    await request(photoPath,{token:other.access_token,status:404});
    await request(photoPath,{token:'fixture-office',status:403});
    await request(photoPath,{token:staffToken,status:403});
    const vendorResult=await request(vendorScan,{token:staffToken,body:scanBody,key:'vendor-scan-same-meal'});
    assert.deepEqual(vendorResult.counts,{office:1,vendor:1});
    assert.equal((await officeRequest('/scan-reports'+reportFilters)).totals.matched,1);
    assert.deepEqual((await officeRequest('/services/'+service.id+'/scan-unmatched?side=matched')).rows.map(r=>r.booking_id),[booking]);
    assert.equal((await request(servicePath+'/vendor-scans',{token:staffToken})).scans[0].scan_id,vendorResult.scan_id);
    assert.equal((await request(vendorScan,{token:staffToken,body:scanBody,key:'vendor-scan-same-meal'})).status,'already_recorded');
    assert.equal((await request(vendorScan,{token,body:scanBody})).status,'already_recorded');
    const reverse=api+'/scans/'+vendorResult.scan_id+'/reverse';
    const reverseBody={expected_state_version:vendorResult.state_version,reason:'Correct vendor scan'};
    await request(reverse,{token:staffToken,body:reverseBody,status:403});
    await request(staffPath+'/permissions',{token,method:'PUT',body:{...permission,expected_version:1,reverse_own_scans:true,reason:'Allow own reversals'}});
    const reversed=await request(reverse,{token:staffToken,body:reverseBody});
    assert.deepEqual(reversed.counts,{office:1,vendor:0});
    assert.equal((await request(vendorScan,{token:staffToken,body:scanBody,key:'vendor-scan-same-meal'})).status,'reversed');
    await request(reverse,{token:staffToken,body:reverseBody,status:409,code:'STALE_VERSION'});
    const rescan=await request(vendorScan,{token,body:scanBody});
    await request(api+'/scans/'+rescan.scan_id+'/reverse',{token:staffToken,
      body:{expected_state_version:rescan.state_version,reason:'Attempt another actor reversal'},status:403});
    await request(staffPath+'/permissions',{token,method:'PUT',body:{...permission,expected_version:2,scan_meals:false,reason:'Remove scan permission'}});
    await request(vendorScan,{token:staffToken,body:scanBody,status:403,code:'FORBIDDEN'});
    assert.equal((await request(api+'/me',{token:regular.access_token})).permissions.scan_meals,false);

    const latest=async()=> (await request(api+'/staff',{token})).find(person=>person.staff_id===made.staff_id);
    const ticket=await repos.staff.auth(made.staff_id,null,'ticket');
    native.providerWriteFails();
    await request(staffPath+'/reset',{token,body:{expected_version:(await latest()).version,reason:'Simulate a provider outage'},status:503});
    assert.equal((await latest()).state,'reset_pending');
    await request(api+'/me',{token:regular.access_token,status:403});
    await request(auth+'/staff/login',{body:{phone,password:nextPassword},status:401});
    const reset=await request(staffPath+'/reset',{token,body:{expected_version:(await latest()).version,reason:'Recover held account'}});
    const fresh=await request(auth+'/staff/login',{body:{phone,password:reset.temporary_password}});
    await assert.rejects(repos.staff.auth(made.staff_id,regular.session_id,'admit',{generation:ticket.generation,session_seconds:1800}),e=>e.status===403);
    await request(staffPath+'/deactivate',{token,body:{expected_version:(await latest()).version,reason:'Staff no longer assigned'}});
    await request(api+'/me',{token:fresh.access_token,status:403});
    await request(auth+'/staff/login',{body:{phone,password:reset.temporary_password},status:401});
    const reactivated=await request(staffPath+'/reactivate',{token,body:{expected_version:(await latest()).version,reason:'Staff returned'}});
    await request(api+'/me',{token:fresh.access_token,status:403});
    now=new Date(now.getTime()+601000);
    await request(auth+'/staff/login',{body:{phone,password:reactivated.temporary_password},status:401});
    assert.deepEqual(await request(api+'/invoices?month=2027-02',{token}),[]);
    assert.equal((await request(api+'/payment-statement?month=2027-02',{token})).invoices.length,0);
    const otherVendor=(await request(api+'/me',{token:other.access_token})).vendor.id;
    await db.query('UPDATE public.vendors SET active=false WHERE id=$1',[otherVendor]);
    await db.query('UPDATE public.vendors SET active=true WHERE id=$1',[otherVendor]);
    await request(api+'/me',{token:other.access_token,status:403});
    assert.equal((await request(api+'/logout',{token,body:{}})).signed_out,true);
    await request(api+'/me',{token,status:403});
    await request(api+'/services?from=2027-02-01&to=2027-02-01',{token,status:403});
    await request(api+'/invoices?month=2027-02',{token,status:403});
    await request(api+'/payment-statement?month=2027-02',{token,status:403});

    const cleanup=()=>cleanupStaffCheckinPhotos({repo:checkinRepo,storage:photoStorage});
    assert.deepEqual(await cleanup(),{claimed:1,deleted:1,failed:0});
    assert.equal(photos.size,1);
    assert.ok(photos.has(confirmedObject));
    now=new Date('2027-02-08T13:03:00+05:30');
    const email='cedar@example.test';
    const ownerBeforeRecovery=await request(auth+'/login',{body:{identifier:email,password}});
    await request(photoPath,{token:ownerBeforeRecovery.access_token,status:410,code:'PHOTO_EXPIRED'});
    failedRemoval=confirmedObject;
    assert.deepEqual(await cleanup(),{claimed:1,deleted:0,failed:1});
    assert.deepEqual(await cleanup(),{claimed:0,deleted:0,failed:0});
    now=new Date(now.getTime()+300000);
    assert.deepEqual(await cleanup(),{claimed:1,deleted:1,failed:0});
    assert.deepEqual(await cleanup(),{claimed:0,deleted:0,failed:0});
    assert.equal(photos.size,0);
    const retained=await request(servicePath+'/staff-checkins',{token:ownerBeforeRecovery.access_token});
    assert.equal(retained.rows[0].checkin_id,photo.checkin_id);
    assert.equal(retained.rows[0].photo_state,'expired');

    const recoveryPath=api+'/admin/vendors/'+vendorId+'/recovery';
    const requestRecovery=email=>request(auth+'/forgot-password',{body:{email}});
    const recoveryToken=()=>new URLSearchParams(new URL(recoveryMessages.at(-1).link).hash.slice(1)).get('token_hash');
    const ownerPassword='NewFictionalOwner456!';
    const resetOwner=(token_hash,status=200,code)=>request(auth+'/reset-password',{
      body:{token_hash,password:ownerPassword},status,code,
    });
    assert.deepEqual(await requestRecovery('missing@example.test'),{accepted:true});
    assert.equal(recoveryMessages.length,0);
    await requestRecovery(email);
    const firstLink=recoveryToken();
    await requestRecovery(email);
    const secondLink=recoveryToken();
    native.providerWriteFails();
    await resetOwner(firstLink,503);
    assert.equal((await request(recoveryPath,{token:'fixture-admin'})).phase,'pending');
    await request(api+'/me',{token:ownerBeforeRecovery.access_token,status:403});
    await request(auth+'/login',{body:{identifier:email,password},status:401});
    await requestRecovery(email);
    assert.equal(recoveryMessages.length,2);
    await request(recoveryPath+'/restart',{token:'fixture-admin',
      body:{reason:'Verified owner after provider outage',identity_verified:true}});
    assert.equal((await request(recoveryPath,{token:'fixture-admin'})).phase,'needs_recovery');
    await resetOwner(secondLink,400,'INVALID_RECOVERY');
    await requestRecovery(email);
    const finalLink=recoveryToken();
    assert.equal((await resetOwner(finalLink)).accepted,true);
    await resetOwner(finalLink,400,'INVALID_RECOVERY');
    await request(auth+'/login',{body:{identifier:email,password},status:401});
    const recovered=await request(auth+'/login',{body:{identifier:email,password:ownerPassword}});
    assert.equal((await request(api+'/me',{token:recovered.access_token})).vendor.id,vendorId);
    assert.deepEqual((await request(recoveryPath,{token:'fixture-admin'})).events.map(e=>e.action),
      ['recovery_completed','recovery_started','recovery_restarted','recovery_started']);

    const storage=JSON.stringify((await db.query('SELECT auth_input FROM public.vendor_operations')).rows);
    for(const credential of [password,made.temporary_password,nextPassword,reset.temporary_password,reactivated.temporary_password,ownerPassword])
      assert.equal(storage.includes(credential),false);
    assert.equal((await db.query("SELECT count(*)::int AS count FROM pg_tables WHERE schemaname='public' AND tablename=ANY($1::text[])",[compactTableNames])).rows[0].count,9);
  }finally{
    if(server?.listening)await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
    await db.close();
  }
});
