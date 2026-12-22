import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { createMealQrToken, registerMealCheckin, istDateAndMinutes } from '../../src/features/mealCheckin/service.js';
import { resolveLegacyOfficeScan } from '../../src/features/mealCheckin/legacyOfficeScan.js';
import { createVendorPlatformRouters } from '../../src/features/vendorPlatform/router.js';
import { createVendorPlatformService } from '../../src/features/vendorPlatform/service.js';
import { createVendorAllocationService } from '../../src/features/vendorPlatform/allocationService.js';
import { createInvoiceService } from '../../src/features/vendorPlatform/invoiceService.js';
import { createPaymentService } from '../../src/features/vendorPlatform/paymentService.js';
import { createStaffService } from '../../src/features/vendorPlatform/staffService.js';
import { createStaffAssignmentService } from '../../src/features/vendorPlatform/staffAssignmentService.js';
import { createStaffCheckinService } from '../../src/features/vendorPlatform/staffCheckinService.js';
import { cleanupStaffCheckinPhotos } from '../../src/features/vendorPlatform/staffCheckinCleanup.js';
import { createMealScanRouter } from '../../src/features/vendorPlatform/mealScanRouter.js';
import { createMealScanService } from '../../src/features/vendorPlatform/mealScanService.js';
import { createScanReportService } from '../../src/features/vendorPlatform/scanReportService.js';
import { createAutomaticReleaseRouter } from '../../src/features/vendorPlatform/automaticReleaseRouter.js';
import { createAutomaticReleaseService } from '../../src/features/vendorPlatform/automaticReleaseService.js';
import { createCountEmailRouter } from '../../src/features/vendorPlatform/countEmailRouter.js';
import { createCountEmailService } from '../../src/features/vendorPlatform/countEmailService.js';
import { vendorError } from '../../src/features/vendorPlatform/service.js';
import { applyProofSchema, createFixtureIdentity } from './previewFixtures.mjs';
import { createCompactVendorRepositories } from '../../src/features/vendorPlatform/compactRepositories.js';
import { compactTableNames, row, rows, schema } from './staffOperationsRepository.mjs';
import { createScanCutoverProofRouter } from './scanCutoverRepository.mjs';
import { createPreviewEmployeeMeals } from './previewEmployeeMeals.mjs';
import { seedPreview, demoAccounts, defaultClock } from './previewSeed.mjs';

if(process.env.NODE_ENV==='production')throw Error('The nine-table preview runs locally only.');
const port=Number(process.env.VENDOR_LOCAL_API_PORT||4022);
const webPort=Number(process.env.VENDOR_LOCAL_WEB_PORT||5202);
if([port,webPort].some(value=>!Number.isInteger(value)||value<1024||value>65535))throw Error('Invalid preview port.');
let now=new Date(defaultClock), ready=false, demo;
const clock=()=>now;
const db=new PGlite();
await applyProofSchema(db);
const native=createFixtureIdentity(db);
for(const [role,{email,password,name}] of Object.entries(demoAccounts.internal))
  await native.createUser({email,password,name,role});
for(const {email,name,shift} of demoAccounts.employees){
  const user=await native.createUser({email,name,role:'staff',password:'LocalEmployee123!'});
  await db.query('INSERT INTO public.employee_cafeteria_preferences VALUES ($1,$2)',[user.id,shift]);
}
const inbox=[];
const releaseActor=await native.createUser({name:'Local automatic publication',role:'leadership'});
const repos=createCompactVendorRepositories(db,{clock,accessClock:()=>new Date(),releaseActor:releaseActor.id});
const owners=createVendorPlatformService({repo:repos.owner,native,sessionGuardEnabled:true,recoveryEnabled:true,
  appUrl:'http://127.0.0.1:'+webPort,sendInvitation:async(email,link)=>inbox.push({email,link}),
  sendRecovery:async(email,link)=>{
    const target=new URL(link);
    inbox.push({kind:'recovery',email,link:target.pathname+target.hash});
  }});
const countEmail=createCountEmailService({
  repo:repos.countEmail,
  config:{enabled:true,appUrl:'http://127.0.0.1:'+webPort,sender:'meal-count@example.test',
    coexistenceConfirmed:true,maxAttempts:3,retrySeconds:60,leaseSeconds:60,timeoutMs:2000},
  recipients:async()=>({to:['office-meal-counts@example.test'],cc:[]}),
  send:async({audience,to,cc,subject,text})=>inbox.push({kind:'count',audience,email:[...to,...cc].join(', '),subject,text}),
});
const release=createAutomaticReleaseService({repo:repos.release,config:{enabled:true},countEmail});
const allocation=createVendorAllocationService({repo:repos.allocation,ownerAccess:repos.ownerAccess,clock,
  sessionGuardEnabled:true,fulfilmentEnabled:true,deliveryEnabled:true,
  releaseStatus:release.status,queueCountEmail:countEmail.prepare});
const objects=new Map();
const storage={
  async upload(path,bytes){objects.set(path,Buffer.from(bytes));},
  async download(path){
    if(!objects.has(path))throw Error('Fixture attachment missing.');
    return objects.get(path);
  },
  async remove(path){objects.delete(path);},
};
const financeConfig={enabled:true,billingBasisConfirmed:true,paymentsEnabled:true,maxBytes:1048576};
const invoices=createInvoiceService({repo:repos.invoices,config:financeConfig,storage});
const payments=createPaymentService({repo:repos.payments,config:financeConfig,storage});
const staff=createStaffService({repo:repos.staff,native,config:{
  enabled:true,providerVerified:true,minPasswordLength:12,tempSeconds:900,sessionSeconds:86400,
}});
const assignments=createStaffAssignmentService({repo:repos.assignments,config:{enabled:true}});
const checkin=createStaffCheckinService({repo:repos.checkin,storage,config:{enabled:true}});
const secret='nine-table-fictional-preview-meal-signing-key';
const scans=createMealScanService({repo:repos.scans,config:{enabled:true,secret}});
const reports=createScanReportService({repo:repos.reports,config:{enabled:true,maxDays:62,maxPageSize:50}});
const routes=createVendorPlatformRouters(owners,allocation,{
  workspaceRepo:repos.workspace,
  release,countEmail,clock,recoveryEnabled:true,
  fulfilmentEnabled:true,invoices,invoicesEnabled:true,payments,paymentsEnabled:true,staff,staffEnabled:true,
  assignments,assignmentsEnabled:true,checkin,checkinEnabled:true,scans,scanningEnabled:true,
  reports,comparisonEnabled:true,authMax:200,staffLoginMax:80,
});

const app=express();
app.use(express.json({limit:'32kb'}));
app.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
app.get('/health',(_req,res)=>res.status(ready?200:503).json({ok:ready,mode:'nine-table-pglite',vendor_tables:9}));
app.get('/__local/preview-info',(_req,res)=>res.json({mode:'nine-table-pglite',now:clock().toISOString()}));
app.get('/__local/nine-table/scenario',(_req,res)=>res.status(ready?200:503).json({data:demo}));
app.get('/__local/inbox',(_req,res)=>res.json({data:inbox}));
const tokenOf=req=>req.get('authorization')?.replace(/^Bearer /,'');
function authenticate(req,res,next) {
  const token=tokenOf(req);
  const entry=native.tokens.get(token);
  if(!entry)return res.status(401).json({error:'Sign in to the local preview.',code:'UNAUTHENTICATED'});
  const role=entry.user.app_metadata.role;
  req.user={id:entry.user.id,role,aal:role==='vendor'?'aal1':'aal2'};
  req.fixture=entry;
  req.jwt=token;
  next();
}
function adminOnly(req,res,next) {
  if(req.user.role!=='leadership')return res.status(403).json({error:'Preview administrator required.'});
  next();
}
function wrap(fn) {
  return async(req,res)=>{
    try{res.json({data:await fn(req)});}
    catch(error){
      const status=error.status||503;
      if(status>=500)console.error(error);
      res.status(status).json({code:status<500?error.code:'PREVIEW_UNAVAILABLE',
        error:status<500?error.message:'The local preview request failed.'});
    }
  };
}
app.post(['/__local/role-login','/__local/admin-login'],async(req,res)=>{
  try{
    const email=String(req.body?.email||'').trim().toLowerCase();
    const account=await native.findByEmail(email);
    if(!account||account.app_metadata.vendor_platform||
      (req.path.endsWith('admin-login')&&account.app_metadata.role!=='leadership'))throw Error();
    res.json(await native.login(email,req.body.password));
  }catch{res.status(401).json({error:'Invalid local review credentials.'});}
});
app.get('/__local/session',authenticate,async(req,res,next)=>{
  try{
    const {user}=req.fixture;
    const profile=await row(db,'SELECT * FROM public.profiles WHERE id=$1 AND active',[user.id]);
    if(!profile)return res.status(401).json({error:'Sign in to the local preview.'});
    const prefs=await row(db,'SELECT shift FROM public.employee_cafeteria_preferences WHERE user_id=$1',[user.id]);
    res.json({user,profile,meal_preferences:{...prefs,onboarding_completed:true}});
  }catch(error){next(error);}
});
app.post('/__local/logout',async(req,res)=>{
  await native.revokeLoginSession(tokenOf(req));
  res.json({ok:true});
});
app.post('/__local/nine-table/clock',authenticate,adminOnly,wrap(req=>{
  const value=req.body?.now;
  if(typeof value!=='string'||!/^2027-(01-31|02-\d\d)T/.test(value)||!Number.isFinite(Date.parse(value)))
    throw Object.assign(Error('Choose a fictional time in the demo window.'),{status:400});
  now=new Date(value);
  return {now:now.toISOString()};
}));
app.post('/__local/nine-table/release-policy',authenticate,adminOnly,wrap(req=>{
  const {shift,enabled,reviewSeconds=3600,lateSeconds=900}=req.body||{};
  if(!['day','night'].includes(shift)||typeof enabled!=='boolean'
    ||!Number.isInteger(reviewSeconds)||reviewSeconds<60||reviewSeconds>14400
    ||!Number.isInteger(lateSeconds)||lateSeconds<60||lateSeconds>3600)
    throw vendorError(400,'INVALID_INPUT','Choose a meal shift and valid release window.');
  return repos.release.setPolicy({shift,enabled,reviewSeconds,lateSeconds});
}));
app.post('/__local/count-email',authenticate,adminOnly,wrap(req=>countEmail.count(req.body)));
app.post('/__local/nine-table/photo-cleanup',authenticate,adminOnly,
  wrap(()=>cleanupStaffCheckinPhotos({repo:repos.checkin,storage})));
app.use('/api/cron',createAutomaticReleaseRouter({
  service:release,enabled:true,secret:'local-release-secret-for-preview-only-12345',
}));
app.use('/api/cron',createCountEmailRouter({
  service:countEmail,enabled:true,secret:'local-vendor-email-secret-for-preview-only',
}));
app.get('/__local/nine-table/tokens',authenticate,adminOnly,wrap(async req=>{
  const date=req.query.date;
  if(typeof date!=='string'||!/^2027-02-(0[1-4])$/.test(date))
    throw Object.assign(Error('Choose a seeded demo date from 1–4 February 2027.'),{status:400});
  const bookings=await rows(db,`SELECT b.id,b.choice,p.full_name,pref.shift FROM public.meal_bookings b
    JOIN public.profiles p ON p.id=b.user_id JOIN public.employee_cafeteria_preferences pref ON pref.user_id=b.user_id
    WHERE b.meal_date=$1 AND b.choice<>'skip' ORDER BY pref.shift,p.full_name`,[date]);
  return bookings.map(b=>({...b,token:createMealQrToken({bookingId:b.id,mealDate:date,secret})}));
}));
app.use('/__local/nine-table/admin',authenticate,createScanCutoverProofRouter(db,clock));
const employee=createPreviewEmployeeMeals({db,clock,secret});
app.use('/api/meals',authenticate,employee.meals);
app.use('/api/meal-print',authenticate,employee.tickets);
app.use('/api/meal-checkin',authenticate,employee.checkin);
app.get('/api/tokens/me',authenticate,(_req,res)=>res.json({wallet:{balance:0}}));
app.get('/api/tokens/bootstrap',authenticate,(_req,res)=>res.json({catalog:[]}));
app.use('/api/auth/vendor-platform',routes.auth);
app.use('/api/vendor-platform',authenticate,routes.api);

// Exercise legacy check-in clients through the compatibility lookup and active view.
app.post('/api/meal-checkin/scan',authenticate,wrap(async req=>{
  const {token,date}=req.body||{};
  const mapped=await resolveLegacyOfficeScan({repo:repos.scans,service:scans,actor:req.user,
    session:req.fixture.session_id,token,date,secret,key:req.get('Idempotency-Key')});
  if(mapped){
    if(mapped.status!==200)throw vendorError(mapped.status,mapped.body.code,mapped.body.error);
    return mapped.body;
  }
  if(!['admin','leadership','office_boy'].includes(req.user.role))
    throw Object.assign(Error('Office access required.'),{status:403,code:'FORBIDDEN'});
  const result=await registerMealCheckin({token,selectedDate:date,todayDate:istDateAndMinutes(clock()).date,
    actorId:req.user.id,secret,repository:{
      checkInMeal:({bookingId,mealDate,actorId})=>db.transaction(async tx=>{
        const booking=await row(tx,`SELECT b.choice,p.full_name FROM public.meal_bookings b
          JOIN public.profiles p ON p.id=b.user_id WHERE b.id=$1 AND b.meal_date=$2`,[bookingId,mealDate]);
        if(!booking||booking.choice==='skip')return {status:booking?'skipped':'invalid'};
        const inserted=await row(tx,`INSERT INTO public.meal_checkins
          (id,meal_booking_id,meal_date,meal_choice,checked_in_by,checked_in_at,created_at)
          VALUES($1,$2,$3,$4,$5,$6,$6) ON CONFLICT(meal_booking_id) DO NOTHING RETURNING id`,
        [randomUUID(),bookingId,mealDate,booking.choice,actorId,clock()]);
        const checkin=await row(tx,`SELECT checked_in_at FROM ${schema}.vendor_active_office_checkins
          WHERE meal_booking_id=$1`,[bookingId]);
        return {status:inserted?'served':'already_served',booking_id:bookingId,...checkin,
          employee:{name:booking.full_name,choice:booking.choice}};
      }),
    }});
  if(!['served','already_served'].includes(result.status))
    throw Object.assign(Error('No eligible check-in for this token and date.'),{status:400,code:result.status.toUpperCase()});
  return result;
}));
app.use('/api/meal-checkin',authenticate,createMealScanRouter(scans,{enabled:true,side:'office',reports,comparisonEnabled:true}));

const server=app.listen(port,'127.0.0.1');
await once(server,'listening');
try{
  demo=await seedPreview(db,'http://127.0.0.1:'+port,value=>{now=new Date(value);},inbox);
  const catalog=await row(db,'SELECT count(*)::int AS count FROM pg_tables WHERE schemaname=$1 AND tablename=ANY($2::text[])',[schema,compactTableNames]);
  if(catalog.count!==9)throw Error('Expected nine physical vendor tables.');
  ready=true;
  console.log(`Nine-table local preview API · http://127.0.0.1:${port}`);
}catch(error){
  server.close();
  await db.close();
  throw error;
}
