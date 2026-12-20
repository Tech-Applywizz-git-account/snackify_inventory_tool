import { test,expect } from '@playwright/test';
import { createReviewInvoicePdf } from '../../../backend/local/reviewInvoicePdf.mjs';

const internal={
  finance:['finance@example.com','LocalFinance123!'],
  office:['office@example.com','LocalOffice123!'],
  admin:['admin@example.com','LocalAdmin123!'],
  facility:['facility@example.com','LocalFacility123!'],
};
const month='2027-02';
const day='2027-02-03';

async function login(page,role,credentials=internal[role]) {
  const [email,password]=credentials;
  await page.goto('/local-role-login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button',{name:'Open local role review'}).click();
  await expect(page).toHaveURL(role==='employee'?/\/app\/meals$/:/\/app\/vendors$/);
  if(role!=='employee')await expect(page.getByRole('heading',{name:'My work',exact:true})).toBeVisible();
}

async function loginOwner(page,{email='compact-owner@example.com',password='CompactOwner123!'}={}) {
  await page.goto('/app/vendor/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password',{exact:true}).fill(password);
  await page.getByRole('button',{name:/sign in/i,exact:true}).click();
  await expect(page).toHaveURL(/\/app\/vendor$/);
}

async function session(page) {
  return page.evaluate(()=>JSON.parse(localStorage.getItem('vendor-app-integration-session')).access_token);
}

test('Finance starts on My work and reviews a replaced invoice and records only the remaining payment',async({page,request})=>{
  const demo=(await (await request.get('/__local/nine-table/scenario')).json()).data;
  const pending=demo.invoices.find(i=>i.stage==='awaiting');
  await login(page,'finance');
  await expect(page.getByLabel('Billing month',{exact:true})).toHaveValue(month);
  await expect(page.getByRole('link',{name:/Review invoice.*DEMO-COMPACT-AWAITING/i})).toBeVisible();
  await page.goto('/app/v2/vendor-finance?month='+month+'&invoice_id='+pending.id+'#review');
  await expect(page).toHaveURL(new RegExp('/app/vendor-finance\\?month='+month+'&invoice_id='+pending.id+'#review$'));
  await expect(page.getByText('V2 preview', {exact:false})).toHaveCount(0);
  const headers={Authorization:'Bearer '+await session(page)};
  const detail=(await (await request.get('/api/vendor-platform/invoices/'+pending.id,{headers})).json()).data;
  const original=await request.get('/api/vendor-platform/invoice-files/'+detail.current_version.file_id,{headers});
  expect(original.ok()).toBe(true);
  const review=page.getByRole('checkbox',{name:/I have reviewed the invoice/});
  await expect(page.getByRole('button',{name:'Approve invoice',exact:true})).toBeDisabled();
  await review.check();
  await page.getByLabel('Review reason').fill('Please replace the first page with a clearer copy.');
  await page.getByRole('button',{name:'Return invoice',exact:true}).click();
  await expect(page.getByText('Please replace the first page with a clearer copy.',{exact:true})).toBeVisible();

  await loginOwner(page);
  await page.goto('/app/vendor/invoices?month='+month+'&invoice_id='+pending.id);
  await expect(page.getByText('Please replace the first page with a clearer copy.',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Replace invoice document',exact:true}).click();
  await page.getByLabel('Invoice attachment').setInputFiles({
    name:'corrected.pdf',mimeType:'application/pdf',buffer:await original.body(),
  });
  await page.getByRole('button',{name:/resubmit/i}).click();
  await expect(page.getByRole('button',{name:/demo-compact-awaiting Awaiting review/i})).toBeVisible();

  await login(page,'finance');
  await page.goto('/app/vendor-finance?month='+month+'&invoice_id='+pending.id);
  await review.check();
  await page.getByRole('button',{name:'Approve invoice',exact:true}).click();
  await page.getByRole('link',{name:/Manage payments/}).click();
  const amount=page.getByLabel('Payment amount (₹)');
  const reference=page.getByLabel('Payment reference');
  const pay=page.getByRole('button',{name:'Record payment',exact:true});
  const payment=page.getByRole('region',{name:'Payments',exact:true});
  await expect(payment.getByText('₹500.00',{exact:true}).first()).toBeVisible();
  async function record(value,ref) {
    await amount.fill(value);
    await reference.fill(ref);
    const receipt=page.waitForResponse(response=>response.request().method()==='POST'
      &&new URL(response.url()).pathname.endsWith('/payments'));
    await pay.click();
    return receipt;
  }
  const rejected=await record('500.01','DEMO-OVER');
  expect(rejected.status()).toBe(409);
  expect((await rejected.json()).code).toBe('PAYMENT_HOLD');
  await page.getByLabel('Payment proof (optional)',{exact:true}).setInputFiles({
    name:'fictional-transfer.pdf',mimeType:'application/pdf',buffer:await original.body(),
  });
  expect((await record('200','DEMO-FIRST')).ok()).toBe(true);
  await expect(payment.getByRole('button',{name:'Download payment proof'})).toBeVisible();
  await expect(payment.getByText('₹300.00',{exact:true})).toBeVisible();
  expect((await record('300','DEMO-REMAINING')).ok()).toBe(true);
  await expect(payment.getByText('Paid',{exact:true})).toBeVisible();
  await expect(payment.getByText('₹0.00',{exact:true})).toBeVisible();
  await expect(pay).toHaveCount(0);
});

test('facility delivery from My work reaches Finance and the imported office scan stays unique',async({page,request})=>{
  const demo=(await (await request.get('/__local/nine-table/scenario')).json()).data;
  const lunch=demo.services.find(s=>s.date===day&&s.shift==='day');
  const adminLogin=await request.post('/__local/admin-login',{data:{email:internal.admin[0],password:internal.admin[1]}});
  const admin=(await adminLogin.json()).access_token;
  const tokenCall=await request.get('/__local/nine-table/tokens?date='+day,{headers:{Authorization:'Bearer '+admin}});
  const tokens=(await tokenCall.json()).data;
  const historical=tokens.find(row=>row.full_name==='Asha Patel'&&row.shift==='day');

  await login(page,'office');
  const office=await session(page);
  const legacy=await request.post('/api/meal-checkin/scan',{data:{date:day,token:historical.token},
    headers:{Authorization:'Bearer '+office}});
  expect(legacy.ok()).toBe(true);
  expect((await legacy.json()).data.status).toBe('already_served');
  await page.goto('/app/vendor-office/services/'+lunch.id+'/scan?date='+day);
  await expect(page.getByText('Asha Patel',{exact:true})).toBeVisible();
  await expect(page.locator('.v2-desk-main-count strong')).toHaveText('1');

  await login(page,'facility');
  const lunchCard=page.getByRole('article').filter({has:page.getByRole('heading',{name:'Lunch',exact:true})});
  await expect(lunchCard.getByText('Awaiting confirmation',{exact:true})).toBeVisible();
  await lunchCard.getByRole('link',{name:'Confirm delivery',exact:true}).click();
  await expect(page).toHaveURL(new RegExp('service_id='+lunch.id));
  await page.getByRole('dialog',{name:'Delivery details'}).getByRole('button',{name:'Confirm delivery',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Confirm delivery'});
  await dialog.getByRole('radio',{name:'Delivered',exact:true}).check();
  await dialog.getByRole('button',{name:'Submit',exact:true}).click();
  await expect(page.getByText('Delivery result recorded.',{exact:true})).toBeVisible();
  await expect(page.getByRole('dialog',{name:'Delivery details'})).toContainText('Recorded by Facility manager');
  await page.goto('/app/vendors?date='+day);
  await expect(lunchCard.getByText('Delivered',{exact:true})).toBeVisible();

  await loginOwner(page);
  await page.goto('/app/vendor/invoices?month='+month);
  await page.getByRole('button',{name:'Create invoice',exact:true}).click();
  const meal=page.getByRole('checkbox',{name:new RegExp(day+' · Lunch')});
  await expect(meal).toBeEnabled();
  await meal.check();
  await page.getByLabel('Invoice number',{exact:true}).fill('DEMO-BROWSER-LUNCH');
  await page.getByLabel('Invoice attachment').setInputFiles({
    name:'fictional-lunch.pdf',mimeType:'application/pdf',
    buffer:await createReviewInvoicePdf({number:'DEMO-BROWSER-LUNCH',date:day,totalPaise:52500}),
  });
  await page.getByRole('button',{name:'Submit invoice',exact:true}).click();
  await expect(page.getByRole('button',{name:/demo-browser-lunch Awaiting review/i})).toBeVisible();

  await login(page,'finance');
  await page.getByRole('link',{name:/Review invoice.*demo-browser-lunch/i}).click();
  await page.getByText(/^Current service checks/).click();
  await expect(page.getByRole('table',{name:'Current service checks'}).getByRole('row',{name:/3 Feb 2027.*Lunch.*Accepted.*Delivered/i})).toBeVisible();
});

test('staff attendance unlocks scanning, office matches the booking, and a second vendor is denied',async({page,request})=>{
  const root='/api/vendor-platform';
  const demo=(await (await request.get('/__local/nine-table/scenario')).json()).data;
  const lunch=demo.services.find(s=>s.date===day&&s.shift==='day');
  const cedarInvoice=demo.invoices.find(i=>i.stage==='returned');
  const adminSignIn=await request.post('/__local/admin-login',{data:{email:internal.admin[0],password:internal.admin[1]}});
  const adminHeaders={Authorization:'Bearer '+(await adminSignIn.json()).access_token};
  const tokens=await request.get('/__local/nine-table/tokens?date='+day,{headers:adminHeaders});
  const matched=(await tokens.json()).data.find(b=>b.shift==='day'&&b.full_name==='Asha Patel');
  await page.addInitScript(()=>{
    navigator.mediaDevices.getUserMedia=async()=>{
      const canvas=document.createElement('canvas');
      canvas.width=320;
      canvas.height=240;
      const context=canvas.getContext('2d');
      const paint=()=>{
        context.fillStyle='#4b8860';
        context.fillRect(0,0,320,240);
      };
      paint();
      const stream=canvas.captureStream(5);
      const timer=setInterval(paint,100);
      for(const track of stream.getTracks()){
        const stop=track.stop.bind(track);
        track.stop=()=>{clearInterval(timer);stop();};
      }
      return stream;
    };
  });

  await page.goto('/app/vendor/login');
  await page.getByRole('radio',{name:'Staff',exact:true}).check();
  await page.getByLabel('Phone number',{exact:true}).fill('9900000231');
  await page.getByLabel('Password',{exact:true}).fill('CompactStaff123!');
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await expect(page).toHaveURL(/\/app\/vendor\/staff-home/);
  await expect(page.getByRole('heading',{name:'Lunch',exact:true})).toBeVisible();
  await page.getByRole('link',{name:/check in and scan/i}).click();
  await expect(page.getByRole('heading',{name:'Your attendance',exact:true})).toBeVisible();
  const token=page.getByLabel('Meal token',{exact:true});
  await page.getByText('Enter a meal token instead',{exact:true}).click();
  await expect(token).toBeDisabled();
  await page.getByRole('button',{name:'Open check-in camera',exact:true}).click();
  await page.getByRole('button',{name:'Take photo',exact:true}).click();
  await expect(page.getByAltText('Your check-in photo preview')).toBeVisible();
  await expect(token).toBeDisabled();
  const upload=page.waitForResponse(response=>response.request().method()==='POST'&&response.url().endsWith('/staff-checkin'));
  await page.getByRole('button',{name:'Confirm photo check-in',exact:true}).click();
  const photoReceipt=await upload;
  expect(photoReceipt.ok()).toBe(true);
  const checkinId=(await photoReceipt.json()).data.checkin_id;
  await expect(page.getByText('Attendance confirmed',{exact:true})).toBeVisible();
  await token.fill(matched.token);
  await page.getByRole('button',{name:'Confirm vendor meal',exact:true}).click();
  await expect(page.getByText('Meal confirmed on the vendor side.',{exact:true})).toBeVisible();

  const photoPath=root+'/staff-checkins/'+checkinId+'/photo';
  const staffHeaders={Authorization:'Bearer '+await session(page)};
  expect((await request.get(photoPath,{headers:staffHeaders})).status()).toBe(403);

  await login(page,'office');
  const q='?date='+day+'&shift=day&service_id='+lunch.id;
  await page.goto('/app/vendor-office/scan-comparison'+q);
  await page.getByRole('button',{name:'Both sides',exact:true}).click();
  const row=page.getByRole('article').filter({hasText:'Asha Patel'});
  await expect(row).toBeVisible();
  await expect(row.locator('.v2-vendor-confirmation.is-confirmed')).toHaveCount(2);
  await expect(page.locator('.v2-vendor-comparison-rows article')).toHaveCount(1);
  expect((await request.get(photoPath,{headers:{Authorization:'Bearer '+await session(page)}})).status()).toBe(403);

  await loginOwner(page);
  await page.goto('/app/vendor/services?from='+day+'&to='+day+'&service_id='+lunch.id);
  await page.getByText('Attendance & photos',{exact:true}).click();
  const attendance=page.getByRole('region',{name:'Staff check-ins',exact:true});
  await expect(attendance.getByRole('heading',{name:'Local Serving Staff',exact:true})).toBeVisible();
  const jpeg=page.waitForResponse(response=>new URL(response.url()).pathname===photoPath);
  await attendance.getByRole('button',{name:'View photo',exact:true}).click();
  const photo=await jpeg;
  expect(photo.status()).toBe(200);
  expect(photo.headers()['content-type']).toContain('image/jpeg');
  await expect(attendance.getByAltText('Staff service check-in')).toBeVisible();
  const ownerHeaders={Authorization:'Bearer '+await session(page)};
  const invoiceUrl=root+'/invoices/'+cedarInvoice.id;
  const invoice=await request.get(invoiceUrl,{headers:ownerHeaders});
  expect(invoice.ok()).toBe(true);
  const invoiceFile=root+'/invoice-files/'+(await invoice.json()).data.current_version.file_id;
  expect((await request.get(invoiceFile,{headers:ownerHeaders})).ok()).toBe(true);

  await loginOwner(page,{email:'compact-other@example.com',password:'CompactOther123!'});
  const otherHeaders={Authorization:'Bearer '+await session(page)};
  const identity=await request.get(root+'/me',{headers:otherHeaders});
  expect((await identity.json()).data.vendor.name).toBe('Harbor Kitchen');
  const services=await request.get(root+'/services?from='+day+'&to='+day,{headers:otherHeaders});
  expect(services.ok()).toBe(true);
  expect((await services.json()).data).toEqual([]);
  for(const path of [root+'/services/'+lunch.id,invoiceUrl,invoiceFile,photoPath]){
    const denied=await request.get(path,{headers:otherHeaders});
    expect(denied.status(),path).toBe(404);
  }
});

test('employee bookings reach both scanners and the same Lunch invoice settles on the vendor statement',async({page,request})=>{
  test.setTimeout(60000);
  const date='2027-02-04', password='LocalEmployee123!';
  const root='/api/vendor-platform';
  const local='/__local/nine-table';
  const scenario=(await (await request.get(local+'/scenario')).json()).data;
  const loginBody=([email,password])=>({email,password});
  const internalToken=async role=>(await (await request.post('/__local/role-login',{
    data:loginBody(internal[role]),
  })).json()).access_token;
  const admin={Authorization:'Bearer '+await internalToken('admin')};
  const updateClock=async instant=>{
    expect((await request.post(local+'/clock',{headers:admin,data:{now:instant}})).ok()).toBe(true);
  };
  const employeeHeaders=async email=>{
    const signIn=await request.post('/__local/role-login',{data:{email,password}});
    expect(signIn.ok()).toBe(true);
    return {Authorization:'Bearer '+(await signIn.json()).access_token};
  };
  const employees={
    day:['lunch-employee@example.com','lunch-skip@example.com'],
    night:['dinner-employee@example.com','dinner-skip@example.com'],
  };
  const headers={
    day:await employeeHeaders(employees.day[0]),
    night:await employeeHeaders(employees.night[0]),
  };
  const book=(headers,choice)=>request.post('/api/meals/book',{headers,data:{date,choice}});
  const options=async headers=>(await (await request.get('/api/meals/options?date='+date,{headers})).json());
  const qr=(headers)=>request.get('/api/meal-checkin/my-qr?date='+date,{headers});

  await updateClock(day+'T08:59:59+05:30');
  expect((await options(headers.day)).canBook).toBe(false);
  expect((await book(headers.day,'veg')).status()).toBe(400);
  const tokens={};

  async function chooseInBrowser(email,choice){
    await login(page,'employee',[email,password]);
    await page.getByRole('button',{name:/^4(?:\s+Book)?$/}).click();
    await page.getByRole('button',{name:choice==='skip'?/Skip$/:/Veg$/}).filter({visible:true}).first().click();
    const response=page.waitForResponse(res=>new URL(res.url()).pathname==='/api/meals/book'
      &&res.request().method()==='POST');
    await page.getByRole('button',{name:'Pay',exact:true}).click();
    const result=await response;
    expect(result.ok()).toBe(true);
    expect((await result.json()).booking.choice).toBe(choice);
  }

  for(const [shift,openAt] of [['day','09:00:00'],['night','18:00:00']]){
    if(shift==='night'){
      await updateClock(day+'T17:59:59+05:30');
      expect((await options(headers.night)).canSkip).toBe(false);
      expect((await book(headers.night,'skip')).status()).toBe(400);
    }
    await updateClock(day+'T'+openAt+'+05:30');
    expect((await options(headers[shift])).canBook).toBe(true);
    await chooseInBrowser(employees[shift][0],'veg');
    await page.goto('/app/my-meal-box?date='+date);
    await expect(page.getByRole('img',{name:'Meal collection QR for '+date})).toBeVisible();
    await page.getByText('Show manual check-in code',{exact:true}).click();
    tokens[shift]=await page.locator('details code:visible').innerText();
    expect(tokens[shift]).toBe((await (await qr(headers[shift])).json()).token);
    await chooseInBrowser(employees[shift][1],'skip');
    const skipped=await employeeHeaders(employees[shift][1]);
    expect((await qr(skipped)).status()).toBe(404);
  }

  async function publish(service,at){
    await updateClock(at);
    await login(page,'admin');
    await page.goto('/app/vendor-operations?from='+date+'&to='+date+'&shift='+service.shift+'&service_id='+service.id);
    const dialog=page.getByRole('dialog',{name:'Meal count review'});
    await dialog.getByRole('checkbox',{name:/I confirm the meal counts/}).check();
    await dialog.getByRole('button',{name:'Submit count',exact:true}).click();
    await expect(dialog.getByRole('heading',{name:'Published count',exact:true})).toBeVisible();
    const preview=await request.get(root+'/admin/services/'+service.id+'/preview',{headers:admin});
    const published=(await preview.json()).data.service;
    expect(published.current_revision.lines.reduce((sum,line)=>sum+line.booked_qty,0)).toBe(4);
    const cutover=await request.post(local+'/admin/services/'+service.id+'/scan-cutover',{headers:admin,data:{
      expected_version:published.version,opens_at:published.service_start_at,closes_at:published.service_end_at,
      reversal_until:published.service_end_at,reason:'Fictional office collection window',
    }});
    expect(cutover.ok()).toBe(true);
    return published;
  }

  const lunch=scenario.services.find(s=>s.date===date&&s.shift==='day');
  const dinner=scenario.services.find(s=>s.date===date&&s.shift==='night');
  await updateClock(day+'T19:59:59+05:30');
  expect((await options(headers.day)).canSkip).toBe(true);
  expect((await book(headers.day,'veg')).ok()).toBe(true);
  await updateClock(day+'T20:00:00+05:30');
  expect((await options(headers.day)).canSkip).toBe(false);
  expect((await book(headers.day,'skip')).status()).toBe(400);
  const publishedLunch=await publish(lunch,day+'T20:35:00+05:30');
  await loginOwner(page);
  await page.goto('/app/vendor/services?from='+date+'&to='+date+'&service_id='+lunch.id);
  await page.getByRole('button',{name:'Accept count',exact:true}).click();
  await page.getByRole('button',{name:'Mark preparing',exact:true}).click();

  await updateClock(day+'T23:59:59+05:30');
  expect((await options(headers.night)).canSkip).toBe(true);
  expect((await book(headers.night,'veg')).ok()).toBe(true);
  await updateClock(date+'T00:00:00+05:30');
  expect((await options(headers.night)).canSkip).toBe(false);
  expect((await book(headers.night,'skip')).status()).toBe(400);
  const publishedDinner=await publish(dinner,date+'T00:20:00+05:30');

  await test.step('Dispatch and scan the Lunch booking on both sides',async()=>{
    await updateClock(date+'T13:01:00+05:30');
    await loginOwner(page);
    await page.goto('/app/vendor/services?from='+date+'&to='+date+'&service_id='+lunch.id);
    await page.getByRole('button',{name:'Mark dispatched',exact:true}).click();
    await expect(page.getByText('Dispatch recorded.',{exact:true})).toBeVisible();

    await page.goto('/app/vendor/services/'+lunch.id+'/scan?date='+date);
    const summary=page.getByRole('region',{name:'Published employee booking counts'});
    await expect(summary.getByText('Employee bookings',{exact:true}).locator('..')).toContainText('4');
    await expect(summary.getByText('Published extras: 2',{exact:true})).toBeVisible();
    await page.getByText('Enter a meal token instead',{exact:true}).click();
    await page.getByLabel('Meal token',{exact:true}).fill(tokens.day);
    await page.getByRole('button',{name:'Confirm vendor meal',exact:true}).click();
    await expect(page.getByText('Meal confirmed on the vendor side.',{exact:true})).toBeVisible();
    await expect(summary.getByText('Vendor check-ins',{exact:true}).locator('..')).toContainText('1');
  });

  const office={Authorization:'Bearer '+await internalToken('office')};
  async function officeScan(service,published,token,label) {
    const [legacy,current]=await Promise.all([
      request.post('/api/meal-checkin/scan',{headers:office,data:{date,token}}),
      request.post('/api/meal-checkin/services/'+service.id+'/office-scan',{
        headers:{...office,'Idempotency-Key':'demo-office-race-'+label.toLowerCase()},
        data:{token,expected_revision_id:published.current_revision.id},
      }),
    ]);
    expect(legacy.ok()).toBe(true);
    expect(current.ok()).toBe(true);
    const legacyResult=(await legacy.json()).data;
    const currentResult=(await current.json()).data;
    expect(legacyResult.scan_id).toBe(currentResult.scan_id);
    expect([legacyResult.status,currentResult.status]).toEqual(
      legacyResult.status==='served'?['served','already_recorded']:['already_served','recorded']);
    await login(page,'office');
    await page.goto('/app/vendor-office/services/'+service.id+'/scan?date='+date);
    await expect(page.getByText('Demo '+label+' Employee',{exact:true})).toBeVisible();
    await expect(page.getByText('Demo '+label+' Skip',{exact:true})).toHaveCount(0);
    await expect(page.locator('.v2-desk-main-count strong')).toHaveText('1');
  }
  await officeScan(lunch,publishedLunch,tokens.day,'Lunch');

  const invoiceNumber='DEMO-EMPLOYEE-TO-PAYMENT';
  const amountPaise=62500;
  const invoiceId=await test.step('Confirm delivery and submit an invoice for the published Lunch',async()=>{
    await page.goto('/app/vendor-deliveries?from='+date+'&to='+date+'&shift=day');
    await page.getByRole('button',{name:'Confirm delivery',exact:true}).click();
    const delivery=page.getByRole('dialog',{name:'Confirm delivery'});
    await delivery.getByRole('radio',{name:'Delivered',exact:true}).check();
    await delivery.getByRole('button',{name:'Submit',exact:true}).click();
    await expect(page.getByText('Delivery result recorded.',{exact:true})).toBeVisible();

    await loginOwner(page);
    await page.goto('/app/vendor/invoices?month='+month);
    await page.getByRole('button',{name:'Create invoice',exact:true}).click();
    await page.getByRole('checkbox',{name:new RegExp(date+' · Lunch')}).check();
    await page.getByLabel('Invoice number',{exact:true}).fill(invoiceNumber);
    await page.getByLabel('Invoice attachment').setInputFiles({
      name:invoiceNumber+'.pdf',mimeType:'application/pdf',
      buffer:await createReviewInvoicePdf({number:invoiceNumber,date,totalPaise:amountPaise}),
    });
    const submitted=page.waitForResponse(response=>new URL(response.url()).pathname===root+'/invoices'
      &&response.request().method()==='POST');
    await page.getByRole('button',{name:'Submit invoice',exact:true}).click();
    const response=await submitted;
    expect(response.ok()).toBe(true);
    const {data:invoice}=await response.json();
    expect(Number(invoice.current_version.declared_total_paise)).toBe(amountPaise);
    expect(invoice.current_version.services.map(s=>[s.service_id,s.revision_id]))
      .toEqual([[lunch.id,publishedLunch.current_revision.id]]);
    return invoice.id;
  });

  await test.step('Review the invoice PDF and settle the balance from Finance My work',async()=>{
    await login(page,'finance');
    await page.getByRole('link',{name:new RegExp('Review invoice.*'+invoiceNumber,'i')}).click();
    await expect(page).toHaveURL(new RegExp('invoice_id='+invoiceId));
    await page.getByRole('button',{name:'View invoice',exact:true}).click();
    const attachment=page.getByRole('dialog',{name:'Invoice document'});
    await expect(attachment.getByTitle('Invoice PDF preview')).toBeVisible();
    await attachment.getByRole('button',{name:'Close dialog'}).click();
    await page.getByRole('checkbox',{name:/I have reviewed the invoice/}).check();
    await page.getByRole('button',{name:'Approve invoice',exact:true}).click();
    await page.getByRole('link',{name:/Manage payments/}).click();
    const payment=page.getByRole('region',{name:'Payments',exact:true});
    async function pay(amount,reference,balance){
      await payment.getByLabel('Payment amount (₹)').fill(amount);
      await payment.getByLabel('Payment reference').fill(reference);
      await payment.getByRole('button',{name:'Record payment',exact:true}).click();
      await expect(payment.getByText('Outstanding',{exact:true}).locator('..')).toContainText(balance);
    }
    await pay('300','DEMO-LUNCH-INSTALMENT','₹325.00');
    await expect(payment.getByText('Partially paid',{exact:true})).toBeVisible();
    await pay('325','DEMO-LUNCH-BALANCE','₹0.00');
    await expect(payment.getByText('Paid',{exact:true})).toBeVisible();
  });

  await test.step('Confirm the same invoice is paid on the vendor statement',async()=>{
    await loginOwner(page);
    await page.goto('/app/vendor/statement?month='+month);
    const entry=page.getByRole('row',{name:new RegExp(invoiceNumber,'i')});
    await expect(entry.getByText('Paid',{exact:true})).toBeVisible();
    await expect(entry.getByText('₹0.00',{exact:true})).toBeVisible();
    await entry.getByRole('button',{name:new RegExp(invoiceNumber,'i')}).click();
    await expect(page).toHaveURL(new RegExp('invoice_id='+invoiceId));
    const payment=page.getByRole('region',{name:'Payments',exact:true});
    await expect(payment.getByText('Net paid',{exact:true}).locator('..')).toContainText('₹625.00');
    await expect(payment.getByText('Reference: DEMO-LUNCH-INSTALMENT',{exact:true})).toBeVisible();
    await expect(payment.getByText('Reference: DEMO-LUNCH-BALANCE',{exact:true})).toBeVisible();
  });

  await updateClock(date+'T23:01:00+05:30');
  await officeScan(dinner,publishedDinner,tokens.night,'Dinner');
});

test('weekly edits refresh a draft and revised counts require a new vendor response',async({page,request})=>{
  test.setTimeout(60000);
  const date='2027-02-11';
  const root='/api/vendor-platform';
  const adminLogin=await request.post('/__local/admin-login',{data:{email:internal.admin[0],password:internal.admin[1]}});
  expect(adminLogin.ok()).toBe(true);
  const headers={Authorization:'Bearer '+(await adminLogin.json()).access_token};
  const setClock=async now=>{
    expect((await request.post('/__local/nine-table/clock',{headers,data:{now}})).ok()).toBe(true);
  };
  await setClock('2027-02-03T13:01:00+05:30');
  const made=await request.post(root+'/admin/services/materialize',{headers,data:{meal_date:date,shift:'day'}});
  expect(made.ok()).toBe(true);
  const draft=(await made.json()).data;
  const weekly=(await (await request.get(root+'/admin/weekly-schedule',{headers})).json()).data.schedules;
  const thursday=weekly.find(w=>w.weekday===4&&w.shift==='day');
  const monday=weekly.find(w=>w.weekday===1&&w.shift==='day');
  const wednesday=weekly.find(w=>w.weekday===3&&w.shift==='day');
  const future=await request.put(root+'/admin/weekly-schedule',{headers,data:{
    weekday:5,shift:'day',vendor_id:wednesday.vendor_id,effective_from:'2027-02-12',effective_to:null,
    expected_version:0,lines:wednesday.lines,timing:wednesday.timing,
  }});
  expect(future.ok()).toBe(true);
  const friday=(await future.json()).data;

  await login(page,'admin');
  await page.goto('/app/vendor-weekly');
  const scheduleRow=id=>page.locator(`[data-weekly-id="${id}"]`);
  await scheduleRow(monday.id).getByRole('button',{name:'End default',exact:true}).click();
  const end=page.getByRole('dialog',{name:'End weekly default',exact:true});
  await end.getByLabel('Last applicable date').fill(day);
  await end.getByLabel('Change reason').fill('End the old Monday arrangement after this week.');
  await end.getByRole('button',{name:'Confirm end date',exact:true}).click();
  await expect(scheduleRow(monday.id)).toContainText('Through 3 Feb 2027');

  await page.getByRole('tab',{name:/Upcoming/}).click();
  await scheduleRow(friday.id).getByRole('button',{name:'Cancel default',exact:true}).click();
  const cancel=page.getByRole('dialog',{name:'Cancel future default',exact:true});
  await cancel.getByLabel('Change reason').fill('Cancel the planned Friday arrangement.');
  await cancel.getByRole('button',{name:'Confirm cancellation',exact:true}).click();
  await expect(page.getByText(/^Weekly default cancelled\./)).toBeVisible();
  await page.getByRole('tab',{name:/History/}).click();
  await expect(scheduleRow(friday.id)).toContainText('Cancelled');

  await page.getByRole('tab',{name:/Upcoming/}).click();
  await scheduleRow(thursday.id).getByRole('button',{name:'Edit default',exact:true}).click();
  await page.getByLabel('Vegetarian rate (₹)',{exact:true}).fill('115');
  await page.getByLabel('I reviewed the vendor, dates, pricing and service times',{exact:true}).check();
  await page.getByRole('button',{name:'Save weekly default',exact:true}).click();
  await expect(page.getByText(/^Weekly default saved\./)).toBeVisible();
  await expect(scheduleRow(thursday.id)).toContainText(/drafts? need review/);

  const reviewHref='/app/vendor-operations?from='+date+'&to='+date+'&shift=day&service_id='+draft.id;
  await page.goto(reviewHref);
  const review=page.getByRole('dialog',{name:'Meal count review'});
  await expect(review.getByText(/weekly default changed/i)).toBeVisible();
  await review.getByRole('button',{name:'Refresh weekly defaults',exact:true}).click();
  await expect(review.getByText('₹115.00',{exact:true})).toBeVisible();
  await expect(review.getByRole('button',{name:'Submit count',exact:true})).toBeDisabled();

  await setClock('2027-02-10T20:35:00+05:30');
  await page.reload();
  const confirmed=review.getByRole('checkbox',{name:/I confirm the meal counts/});
  await expect(confirmed).not.toBeChecked();
  await confirmed.check();
  await review.getByRole('button',{name:'Submit count',exact:true}).click();
  const snapshot=review.getByRole('region',{name:'Count snapshot'});
  await expect(snapshot.getByText('Revision 1',{exact:true})).toBeVisible();

  const ownerHref='/app/vendor/services?from='+date+'&to='+date+'&service_id='+draft.id;
  await loginOwner(page);
  await page.goto(ownerHref);
  await page.getByLabel('Response note / rejection reason').fill('Please recheck and confirm the Thursday count.');
  await page.getByRole('button',{name:'Reject count',exact:true}).click();
  await expect(page.getByText('Rejection recorded. Operations can review your reason.',{exact:true})).toBeVisible();

  await login(page,'admin');
  await page.goto(reviewHref);
  await review.getByRole('button',{name:'Review count correction',exact:true}).click();
  const correct=review.getByRole('button',{name:'Publish corrected count',exact:true});
  await expect(correct).toBeDisabled();
  await confirmed.check();
  await correct.click();
  await expect(snapshot.getByText('Revision 2',{exact:true})).toBeVisible();

  await loginOwner(page);
  await page.goto(ownerHref);
  await page.getByRole('button',{name:'Accept count',exact:true}).click();
  await expect(page.getByRole('button',{name:'Mark preparing',exact:true})).toBeVisible();
  await page.getByText('Previous revisions',{exact:true}).click();
  await expect(page.getByRole('heading',{name:/Revision 1.*rejected.*superseded/i})).toBeVisible();

  await login(page,'admin');
  await page.goto(reviewHref);
  await expect(snapshot.getByText('Revision 2',{exact:true})).toBeVisible();
  await expect(review.getByRole('button',{name:'Review count correction',exact:true})).toHaveCount(0);
});

test('automatic lunch publication queues two count emails and surfaces missed windows',async({page,request})=>{
  const date='2027-02-17';
  const scope={meal_date:date,shift:'day'};
  const releaseHeaders={Authorization:'Bearer local-release-secret-for-preview-only-12345'};
  const emailHeaders={Authorization:'Bearer local-vendor-email-secret-for-preview-only'};
  const root='/api/vendor-platform';
  const local='/__local/nine-table';
  const cron='/api/cron';
  const responseData=async response=>{
    expect(response.ok(),await response.text()).toBe(true);
    return (await response.json()).data;
  };
  await login(page,'admin');
  const headers={Authorization:'Bearer '+await session(page)};
  const setClock=async now=>responseData(await request.post(local+'/clock',{headers,data:{now}}));
  const tick=async()=>responseData(await request.post(cron+'/vendor-count-release',{headers:releaseHeaders,data:scope}));
  const send=async()=>responseData(await request.post(cron+'/vendor-meal-count',{headers:emailHeaders,data:scope}));
  await responseData(await request.post(local+'/release-policy',{headers,data:{shift:'day',enabled:true}}));
  await setClock('2027-02-16T19:59:00+05:30');
  expect((await tick()).state).toBe('waiting');
  await setClock('2027-02-16T20:35:00+05:30');
  expect((await tick()).state).toBe('ready_for_review');
  await setClock('2027-02-16T21:30:00+05:30');
  const released=await tick();
  expect(released).toMatchObject({state:'published',method:'automatic',email_queue:'queued'});
  expect((await tick()).service_id).toBe(released.service_id);
  const emailStatus=async()=>responseData(await request.get(root+'/admin/services/'+released.service_id+'/count-email-status',{headers}));
  expect((await emailStatus()).jobs.map(job=>job.status)).toEqual(['pending','pending']);
  const outcomes=await Promise.all([send(),send()]);
  expect(outcomes.reduce((total,result)=>total+result.sent,0)).toBe(2);
  expect(await send()).toMatchObject({sent:0,failed:0});
  const jobs=(await emailStatus()).jobs;
  expect(jobs.map(job=>[job.audience,job.status,job.attempts,job.revision_no]))
    .toEqual([['internal','sent',1,1],['owner','sent',1,1]]);
  await page.goto('/local-inbox');
  await expect(page.getByRole('heading',{name:'Meal count · 2027-02-17 · Lunch · revision 1',exact:true})).toHaveCount(2);

  await setClock('2027-02-17T21:46:00+05:30');
  const lateDate='2027-02-18';
  const held=await responseData(await request.post(cron+'/vendor-count-release',{
    headers:releaseHeaders,data:{...scope,meal_date:lateDate},
  }));
  expect(held).toMatchObject({state:'needs_attention',service_id:null});
  await page.goto('/app/vendors?from='+lateDate+'&to='+lateDate);
  await expect(page.getByRole('heading',{name:'My work',exact:true})).toBeVisible();
  await expect(page.getByRole('region',{name:/Meal services for 18 Feb/})
    .getByText(/Automatic publication window was missed/)).toBeVisible();
  await page.getByRole('link',{name:'Daily meals',exact:true}).click();
  const lunch=page.getByRole('article',{name:'Lunch meal service'});
  const issues=lunch.locator('details').filter({hasText:'1 issue'});
  await issues.getByText('1 issue',{exact:true}).click();
  await expect(issues.getByText(/Automatic publication window was missed/)).toBeVisible();
});

test('a vendor owner can reset a password from the local inbox and sign in again',async({page,request})=>{
  const email='compact-other@example.com';
  const oldPassword='CompactOther123!';
  const newPassword='CompactOtherRenewed456!';
  await page.goto('/app/vendor/login');
  await page.getByRole('link',{name:'Forgot password?'}).click();
  await page.getByLabel('Email',{exact:true}).fill(email);
  await page.getByRole('button',{name:'Send recovery link'}).click();
  await expect(page.getByRole('status')).toContainText('a recovery link will be sent');

  await page.goto('/local-inbox');
  await page.getByRole('link',{name:'Reset password for '+email}).click();
  await expect(page.getByRole('heading',{name:'Reset owner password'})).toBeVisible();
  await page.getByLabel('New password',{exact:true}).fill(newPassword);
  await page.getByLabel('Confirm password',{exact:true}).fill(newPassword);
  await page.getByRole('button',{name:'Change password',exact:true}).click();
  await expect(page.getByRole('status')).toContainText('Your password has been changed');
  const rejected=await request.post('/api/auth/vendor-platform/login',{data:{identifier:email,password:oldPassword}});
  expect(rejected.status()).toBe(401);
  await page.getByRole('link',{name:'Back to Vendor sign in'}).click();
  await page.getByLabel('Email',{exact:true}).fill(email);
  await page.getByLabel('Password',{exact:true}).fill(newPassword);
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await expect(page).toHaveURL(/\/app\/vendor$/);
});
