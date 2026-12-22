import {test,expect} from '@playwright/test';
import {serviceStaffFixture} from './helpers/serviceStaffFixture.js';
const plus=(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);
async function setup(page,request,{mock=false}={}){
 const f=await serviceStaffFixture(request);const s=f.admin;
 await page.addInitScript(s=>localStorage.setItem('vendor-app-integration-session',JSON.stringify(s)),s);
 const result=await(await request.get(`/api/vendor-platform/admin/daily-operations?from=${f.date}&to=${f.date}&shift=day`,{headers:{Authorization:'Bearer '+s.access_token}})).json();
 const calls=[];
 if(mock)await page.route('**/admin/daily-operations?*',async route=>{
  const q=new URL(route.request().url()).searchParams;calls.push(Object.fromEntries(q));
  const base=result.data.services[0];const shifts=q.get('shift')==='all'?['day','night']:[q.get('shift')];
  await route.fulfill({json:{data:{...result.data,from:q.get('from'),to:q.get('to'),shift:q.get('shift'),services:shifts.map(shift=>({...base,meal_date:q.get('from'),shift,issues:shift==='night'?[{code:'RESPONSE_OVERDUE',severity:'warning',message:'Response deadline passed.'}]:[],vendor_response:shift==='night'?'overdue':'awaiting'}))}}});
 });
 await page.goto(`/app/vendor-operations?from=${f.date}&to=${f.date}&shift=day`);
 await expect(page.getByRole('button',{name:'View count',exact:true}).first()).toBeVisible();
 return {f,calls};
}
test('date presets, separate Apply and Refresh, attention and persisted shift are clear',async({page,request})=>{
 const {f,calls}=await setup(page,request,{mock:true});await page.getByLabel('Meal shift',{exact:true}).selectOption('night');
 await expect(page.getByText('Filters changed. Apply to update results.',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Refresh results',exact:true}).click();await expect.poll(()=>calls.length).toBe(2);expect(calls.at(-1).shift).toBe('day');await expect(page.getByLabel('Meal shift',{exact:true})).toHaveValue('night');
 await page.getByRole('button',{name:'Apply filters',exact:true}).click();await expect.poll(()=>calls.at(-1).shift).toBe('night');await expect(page).toHaveURL(/shift=night/);await page.reload();await expect(page.getByLabel('Meal shift',{exact:true})).toHaveValue('night');
 const today=await page.evaluate(()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'}));
 await page.getByRole('button',{name:'Tomorrow',exact:true}).click();await expect.poll(()=>calls.at(-1).from).toBe(plus(today,1));expect(calls.at(-1).to).toBe(plus(today,1));await expect(page.getByRole('button',{name:'Tomorrow',exact:true})).toHaveAttribute('aria-pressed','true');
 await expect(page.getByLabel('Date range',{exact:true})).toHaveValue('tomorrow');await page.reload();await expect(page.getByLabel('Date range',{exact:true})).toHaveValue('tomorrow');await page.getByRole('button',{name:'Today',exact:true}).click();await expect.poll(()=>calls.at(-1).from).toBe(today);await expect(page.getByLabel('Date range',{exact:true})).toHaveValue('today');
 await page.getByLabel('Date range',{exact:true}).selectOption('yesterday');await expect.poll(()=>calls.at(-1).from).toBe(plus(today,-1));expect(calls.at(-1).to).toBe(plus(today,-1));
 await page.getByLabel('Date range',{exact:true}).selectOption('past7');await expect.poll(()=>calls.at(-1).from).toBe(plus(today,-6));expect(calls.at(-1).to).toBe(today);
 await page.getByLabel('Meal shift',{exact:true}).selectOption('all');await page.getByRole('button',{name:'Apply filters',exact:true}).click();await expect.poll(()=>calls.at(-1).shift).toBe('all');
 await expect(page.getByRole('button',{name:'View count',exact:true})).toHaveCount(2);await page.getByLabel('Needs attention only',{exact:true}).check();await expect(page.getByRole('button',{name:'View count',exact:true})).toHaveCount(1);await expect(page.getByText('Response overdue',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Next 7 days',exact:true})).toHaveCount(0);
});
test('count panel preserves meal filter, restores row focus, closes in URL and survives reload',async({page,request})=>{
 const {f}=await setup(page,request);for(const width of [1440,390]){
  await page.setViewportSize({width,height:900});const button=page.getByRole('button',{name:'View count',exact:true}).first();await button.scrollIntoViewIfNeeded();const y=await page.evaluate(()=>scrollY);await button.click();
  const dialog=page.getByRole('dialog',{name:'Meal count review',exact:true});await expect(dialog).toBeVisible();await expect(dialog).toContainText(f.date.slice(0,4));await expect(page).toHaveURL(/shift=day/);await expect(page).toHaveURL(new RegExp('service_id='+f.service.id));
  await expect(dialog.getByRole('heading',{name:'Meal count review',exact:true})).toBeFocused();await page.screenshot({path:`test-results/daily-count-panel-${width}.png`});await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);await expect(button).toBeFocused();expect(new URL(page.url()).searchParams.has('service_id')).toBe(false);await expect.poll(()=>page.evaluate(()=>scrollY)).toBeCloseTo(y,0);
 }
 await page.getByRole('button',{name:'View count',exact:true}).first().click();await page.reload();await expect(page.getByRole('dialog',{name:'Meal count review',exact:true})).toBeVisible();await page.getByRole('button',{name:'Close dialog',exact:true}).click();await page.reload();await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page.getByLabel('Meal shift',{exact:true})).toHaveValue('day');
});
test('custom range rejects more than 31 days before loading and supports valid dates',async({page,request})=>{
 const {calls}=await setup(page,request,{mock:true});await page.getByLabel('Date range',{exact:true}).selectOption('custom');await page.getByLabel('From date',{exact:true}).fill('2027-01-01');await page.getByLabel('Through date',{exact:true}).fill('2027-02-15');await page.getByRole('button',{name:'Apply filters',exact:true}).click();await expect(page.getByRole('alert')).toContainText('at most 31 days');expect(calls).toHaveLength(1);
 await page.getByLabel('Through date',{exact:true}).fill('2027-01-07');await page.getByRole('button',{name:'Apply filters',exact:true}).click();await expect.poll(()=>calls.at(-1).to).toBe('2027-01-07');
});
test('late status responses cannot replace a newer date and mismatched responses are rejected',async({page,request})=>{
 const {f}=await setup(page,request);const template=await(await request.get(`/api/vendor-platform/admin/daily-operations?from=${f.date}&to=${f.date}&shift=day`,{headers:{Authorization:'Bearer '+f.admin.access_token}})).json();
 const today=await page.evaluate(()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'}));let release,slowSeen=false;const gate=new Promise(r=>release=r);
 await page.route('**/admin/daily-operations?*',async route=>{
  const q=new URL(route.request().url()).searchParams,from=q.get('from');
  if(from===plus(today,-1)){slowSeen=true;await gate;}
  const result={...template.data,from,to:q.get('to'),shift:q.get('shift'),services:[]};
  if(from===plus(today,1))result.from=plus(today,2);
  await route.fulfill({json:{data:result}});
 });
 await page.getByLabel('Date range',{exact:true}).selectOption('yesterday');await expect.poll(()=>slowSeen).toBe(true);await page.getByRole('button',{name:'Today',exact:true}).click();await expect(page.getByRole('heading',{name:new RegExp('Meals for')})).toContainText(String(new Date(today+'T12:00:00Z').getUTCFullYear()));await expect(page.getByRole('button',{name:'Today',exact:true})).toHaveAttribute('aria-pressed','true');release();await page.waitForResponse(r=>r.url().includes('/daily-operations?')&&r.url().includes(plus(today,-1)));await expect(page.getByRole('button',{name:'Today',exact:true})).toHaveAttribute('aria-pressed','true');
 await page.getByRole('button',{name:'Tomorrow',exact:true}).click();await expect(page.getByRole('alert')).toContainText('do not match');await expect(page.locator('.v2-daily-table')).toHaveCount(0);
});
test('published count remains a snapshot without booking comparison or republishing controls',async({page,request})=>{
 await setup(page,request);await page.getByRole('button',{name:'View count',exact:true}).first().click();const dialog=page.getByRole('dialog',{name:'Meal count review',exact:true});
 await expect(dialog.getByRole('heading',{name:'Published count',exact:true})).toBeVisible();
 for(const name of ['Compare latest bookings','Refresh booking counts','Publish count'])await expect(dialog.getByRole('button',{name,exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Close dialog',exact:true}).click();await expect(dialog).toHaveCount(0);
});
test('next seven days includes today and publication help and dropdown icons stay aligned',async({page,request})=>{
 const {calls}=await setup(page,request,{mock:true});const today=await page.evaluate(()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'}));
 await page.getByLabel('Date range',{exact:true}).selectOption('next7');await expect.poll(()=>calls.at(-1).from).toBe(today);expect(calls.at(-1).to).toBe(plus(today,6));await page.reload();await expect(page.getByLabel('Date range',{exact:true})).toHaveValue('next7');
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:1000});
  for(const label of ['Date range','Meal shift']){
   const select=page.getByLabel(label,{exact:true}),wrapper=select.locator('..');await expect(wrapper.locator('svg')).toHaveCount(1);expect(await select.evaluate(el=>getComputedStyle(el).appearance)).toBe('none');
   const box=await select.boundingBox(),icon=await wrapper.locator('svg').boundingBox();expect(Math.abs(icon.y+icon.height/2-box.y-box.height/2)).toBeLessThan(2);expect(box.x+box.width-icon.x-icon.width).toBeGreaterThanOrEqual(10);
  }
  const help=page.getByRole('button',{name:'How publication works',exact:true});await help.click();await expect(help).toHaveAttribute('aria-expanded','true');
  const title=page.locator('.v2-daily-publication-title'),text=page.locator('#daily-publication-help'),icon=title.locator('svg');
  const titleBox=await title.boundingBox(),iconBox=await icon.boundingBox(),textBox=await text.boundingBox();expect(Math.abs(iconBox.y+iconBox.height/2-titleBox.y-titleBox.height/2)).toBeLessThan(2);expect(textBox.y).toBeGreaterThan(titleBox.y+titleBox.height);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:`test-results/daily-publication-${width}.png`});await help.click();await expect(text).toHaveCount(0);
 }
});
test('single day uses service cards, ranges group compact rows and the detail modal is centred',async({page,request})=>{
 const {f}=await setup(page,request,{mock:true});await page.goto(`/app/vendor-operations?from=${f.date}&to=${f.date}&shift=all`);
 const cards=page.getByRole('region',{name:'Daily meal services',exact:true});await expect(cards).toBeVisible();await expect(cards.getByRole('article',{name:'Lunch meal service',exact:true})).toBeVisible();await expect(cards.getByRole('article',{name:'Dinner meal service',exact:true})).toBeVisible();
 await cards.getByRole('button',{name:'View count',exact:true}).first().click();const dialog=page.getByRole('dialog',{name:'Meal count review',exact:true});
 for(const width of [1440,390]){await page.setViewportSize({width,height:900});const box=await dialog.boundingBox();expect(Math.abs(box.x+box.width/2-width/2)).toBeLessThan(2);if(width===1440)expect(box.width).toBeLessThanOrEqual(940);else expect(box.width).toBe(width);}
 await page.getByRole('button',{name:'Close dialog',exact:true}).click();await page.goto(`/app/vendor-operations?from=${f.date}&to=${plus(f.date,6)}&shift=all`);await expect(page.getByRole('region',{name:'Meal services by date',exact:true})).toBeVisible();await expect(page.getByRole('region',{name:'Daily meal services',exact:true})).toHaveCount(0);
});
test('count modal separates count, activity and email and highlights a vendor rejection',async({page,request})=>{
 const {f}=await setup(page,request);await page.getByRole('button',{name:'View count',exact:true}).first().click();const dialog=page.getByRole('dialog',{name:'Meal count review',exact:true});
 await expect(dialog.getByRole('tab',{name:'Count',exact:true})).toHaveAttribute('aria-selected','true');await expect(dialog.getByRole('button',{name:'Reload service',exact:true})).toHaveCount(0);await expect(dialog.getByRole('button',{name:'Compare latest bookings',exact:true})).toHaveCount(0);
 await dialog.getByRole('tab',{name:'Activity',exact:true}).click();await expect(dialog.getByRole('tabpanel',{name:'Activity',exact:true})).toContainText('Preparation and dispatch');await expect(dialog.getByRole('button',{name:'Compare latest bookings',exact:true})).toHaveCount(0);await dialog.getByRole('tab',{name:'Email',exact:true}).click();await expect(dialog.getByRole('region',{name:'Count email sending',exact:true})).toBeVisible();await expect(dialog.getByRole('button',{name:'Capture local count emails',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Close dialog',exact:true}).click();
 const r=await request.post(`/api/vendor-platform/services/${f.service.id}/respond`,{headers:{...f.ownerHeaders,'Idempotency-Key':'reject-cards-'+f.stamp},data:{revision_id:f.service.current_revision.id,expected_version:f.service.version,decision:'reject',reason:'Cannot supply this meal quantity'}});expect(r.ok()).toBe(true);await page.reload();await page.getByRole('button',{name:'Review rejection',exact:true}).click();await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Cannot supply this meal quantity');
});
test('load counts creates a draft and immediately reviews it without publishing',async({page,request})=>{
 const {f}=await setup(page,request);const date=plus(f.date,7),headers={Authorization:'Bearer '+f.admin.access_token};
 const created=await request.put('/api/vendor-platform/admin/weekly-schedule',{headers,data:{weekday:3,shift:'day',vendor_id:f.service.vendor_id,effective_from:date,effective_to:date,expected_version:0,lines:[{choice:'veg',rate_paise:10000,extra_qty:2},{choice:'non_veg',rate_paise:12500,extra_qty:0}],timing:{publish_time:'20:30',publish_day_offset:-1,response_time:'21:30',response_day_offset:-1,start_time:'13:00',end_time:'14:00',confirmed:true}}});expect(created.ok()).toBe(true);
 let published=0;page.on('request',r=>{if(r.url().includes('/send-count')&&r.method()==='POST')published++;});
 await page.clock.setFixedTime(new Date(plus(date,-1)+'T10:00:00+05:30'));await page.goto(`/app/vendor-operations?from=${date}&to=${date}&shift=day`);await page.getByRole('button',{name:'Load counts',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Meal count review',exact:true});await expect(dialog.getByRole('heading',{name:'Review draft count',exact:true})).toBeVisible();await expect(dialog.getByRole('heading',{name:'Current employee bookings',exact:true})).toBeVisible();await expect(dialog.getByRole('button',{name:'Submit count',exact:true})).toBeDisabled();expect(published).toBe(0);
 await expect(dialog.getByLabel('Publication reason',{exact:true})).toHaveCount(0);
 await dialog.getByRole('button',{name:'Refresh booking counts',exact:true}).click();
 await expect(dialog.getByLabel('Publication reason',{exact:true})).toHaveCount(0);
 await expect(dialog.getByRole('button',{name:'Submit count',exact:true})).toBeDisabled();
 await dialog.getByLabel('I confirm the meal counts and billable extras are correct',{exact:true}).check();
 await expect(dialog.getByRole('button',{name:'Submit count',exact:true})).toBeEnabled();
 await expect(dialog.getByText(/^Updated at /)).toBeVisible();
 await expect(dialog.getByRole('button',{name:'Compare latest bookings',exact:true})).toHaveCount(0);
 await page.route('**/admin/services/*/preview',route=>route.fulfill({status:500,json:{error:'Temporary count refresh failure'}}));
 await dialog.getByRole('button',{name:'Refresh booking counts',exact:true}).click();
 await expect(dialog.getByRole('alert')).toContainText('Temporary count refresh failure');
 await expect(dialog.getByRole('button',{name:'Submit count',exact:true})).toHaveCount(0);
 await page.unroute('**/admin/services/*/preview');await dialog.getByRole('button',{name:'Refresh booking counts',exact:true}).click();
 await expect(dialog.getByLabel('Publication reason',{exact:true})).toHaveCount(0);
 await expect(dialog.getByLabel('I confirm the meal counts and billable extras are correct',{exact:true})).not.toBeChecked();
 await page.clock.setFixedTime(new Date(date+'T10:00:00+05:30'));await dialog.getByLabel('I confirm the meal counts and billable extras are correct',{exact:true}).check();await expect(dialog.getByRole('button',{name:'Submit count',exact:true})).toBeDisabled();
 await dialog.getByRole('tab',{name:'Email',exact:true}).click();await expect(dialog.getByRole('tabpanel',{name:'Email',exact:true})).toContainText('No published revision yet');
});
test('day and range show released category quantities and email rows preserve safe retry eligibility',async({page,request})=>{
 const {f}=await setup(page,request,{mock:true});
 for(const to of [f.date,plus(f.date,6)]){
  await page.goto(`/app/vendor-operations?from=${f.date}&to=${to}&shift=day`);
  const breakdown=page.getByRole('list',{name:'Released meal categories',exact:true}).first();await expect(breakdown).toBeVisible();
  for(const line of f.service.current_revision.lines){const label={veg:'Vegetarian',non_veg:'Non-vegetarian',egg:'Egg'}[line.choice];await expect(breakdown.getByRole('listitem').filter({has:page.getByText(label,{exact:true})})).toContainText(String(line.final_qty));}
 }
 await page.getByRole('button',{name:'View count',exact:true}).first().click();let unknown=false;
 await page.route('**/admin/services/*/count-email-status',route=>route.fulfill({json:{data:{enabled:true,jobs:[{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',revision_id:f.service.current_revision.id,revision_no:1,audience:'owner',status:'failed',attempts:1,retryable:false,last_error:unknown?'DELIVERY_UNKNOWN':'INVALID_RECIPIENT'},{id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',revision_id:f.service.current_revision.id,revision_no:1,audience:'internal',status:'sent',attempts:1,retryable:false}]}}}));
 const dialog=page.getByRole('dialog');await dialog.getByRole('tab',{name:'Email',exact:true}).click();await expect(dialog.getByRole('list',{name:'Count email tasks',exact:true})).toBeVisible();await expect(dialog.getByRole('listitem').filter({hasText:'Vendor owner'})).toContainText('Failed');await expect(dialog.getByRole('listitem').filter({hasText:'Internal recipients'})).toContainText('Provider accepted');await expect(dialog.getByRole('button',{name:'Review retry',exact:true})).toHaveCount(1);
 unknown=true;await dialog.getByRole('button',{name:'Check email status',exact:true}).click();await expect(dialog.getByRole('button',{name:'Review retry',exact:true})).toHaveCount(0);await expect(dialog.getByRole('listitem').filter({hasText:'Vendor owner'})).toContainText('Delivery outcome unknown');
});
test('count and activity stay readable across response, preparation and delivery stages',async({page,request})=>{
 const {f}=await setup(page,request);const template=(await(await request.get(`/api/vendor-platform/admin/daily-operations?from=${f.date}&to=${f.date}&shift=day`,{headers:{Authorization:'Bearer '+f.admin.access_token}})).json()).data;
 let stage={response:'awaiting',prep:'not_started',delivery:'pending'};
 await page.route('**/admin/daily-operations?*',route=>{
  const data=structuredClone(template),row=data.services[0];row.vendor_response=stage.response;row.preparation=stage.prep;row.delivery=stage.delivery;row.issues=[];
  row.service.current_revision.response_status=stage.response==='overdue'?'awaiting':stage.response;row.service.current_revision.response_reason=stage.response==='rejected'?'Unable to supply this quantity':null;row.service.current_revision.fulfilment={status:stage.prep,events:[]};row.service.delivery={...(row.service.delivery||{}),status:stage.delivery,events:[],earnings_hold:stage.delivery==='not_delivered'};row.service.revisions=[row.service.current_revision];route.fulfill({json:{data}});
 });
 for(const next of [{response:'awaiting',prep:'not_started',delivery:'pending'},{response:'overdue',prep:'not_started',delivery:'pending'},{response:'rejected',prep:'not_started',delivery:'pending'},{response:'accepted',prep:'not_started',delivery:'pending'},{response:'accepted',prep:'preparing',delivery:'pending'},{response:'accepted',prep:'dispatched',delivery:'pending'},{response:'accepted',prep:'dispatched',delivery:'delivered'},{response:'accepted',prep:'dispatched',delivery:'not_delivered'}]){
  stage=next;await page.reload();await page.getByRole('button',{name:'View count',exact:true}).first().click();const dialog=page.getByRole('dialog');
  for(const width of [1440,390]){await page.setViewportSize({width,height:900});await dialog.getByRole('tab',{name:'Count',exact:true}).click();await expect(dialog.getByRole('region',{name:'Count snapshot',exact:true})).toBeVisible();await page.screenshot({path:`test-results/stage-count-${stage.response}-${stage.prep}-${stage.delivery}-${width}.png`});await dialog.getByRole('tab',{name:'Activity',exact:true}).click();await expect(dialog.getByRole('region',{name:'Service stage summary',exact:true})).toBeVisible();await page.screenshot({path:`test-results/stage-activity-${stage.response}-${stage.prep}-${stage.delivery}-${width}.png`});expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);}
  if(stage.response==='overdue')await expect(dialog.getByRole('region',{name:'Service stage summary',exact:true})).toContainText('Response overdue');if(stage.delivery==='not_delivered')await expect(dialog.getByText('Earnings on hold: service recorded as not delivered.',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Close dialog',exact:true}).click();
 }
});
