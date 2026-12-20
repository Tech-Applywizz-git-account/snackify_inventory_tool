import {test,expect} from '@playwright/test';
import {serviceStaffFixture} from './helpers/serviceStaffFixture.js';
async function setup(page,request){
 const f=await serviceStaffFixture(request);
 const s=await(await request.post('/__local/admin-login',{data:{email:'admin@example.com',password:'LocalAdmin123!'}})).json();
 await page.addInitScript(s=>localStorage.setItem('vendor-app-integration-session',JSON.stringify(s)),s);
 await page.goto('/app/vendor-weekly');await page.getByRole('tab',{name:/Upcoming/}).click();
 // The service fixture's vendor name is available from its saved schedule.
 const schedules=(await(await request.get('/api/vendor-platform/admin/weekly-schedule',{headers:{Authorization:'Bearer '+s.access_token}})).json()).data.schedules;
 const schedule=schedules.find(x=>x.vendor_id===f.service.vendor_id);
 return {f,s,schedule,row:page.getByRole('row').filter({hasText:schedule.vendor_name}).first()};
}
test('details dialog shows saved context, traps focus and closes back to its row on desktop and mobile',async({page,request})=>{
 const {row,schedule}=await setup(page,request);
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:844});const trigger=row.getByRole('button',{name:'View details',exact:true});await trigger.click();
  const dialog=page.getByRole('dialog',{name:'Weekly default details',exact:true});await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(schedule.vendor_name);await expect(dialog).toContainText('Effective dates');await expect(dialog).toContainText('Review opens');await expect(dialog).toContainText('Owner response');await expect(dialog).toContainText('Meal service');
  await expect(dialog.getByRole('heading',{name:'Weekly default details',exact:true})).toBeFocused();
  await page.keyboard.press('Shift+Tab');expect(await dialog.evaluate(el=>el.contains(document.activeElement))).toBe(true);
  expect(await dialog.evaluate(el=>el.getBoundingClientRect().width<=innerWidth)).toBe(true);
  await page.screenshot({path:`test-results/weekly-details-${width}.png`});
  await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);await expect(trigger).toBeFocused();
 }
});
test('cancel confirmation keeps reason validation and preserves published service history',async({page,request})=>{
 const {row,f,s}=await setup(page,request);let calls=0;page.on('request',r=>{if(r.method()==='PUT'&&r.url().includes('/lifecycle'))calls++;});
 const trigger=row.getByRole('button',{name:'Cancel default',exact:true});await trigger.click();
 let dialog=page.getByRole('dialog',{name:'Cancel future default',exact:true});await expect(dialog).toBeVisible();await expect(dialog).toContainText('Published counts, scans and invoices will not change');
 await expect(dialog.getByRole('button',{name:'Confirm cancellation'})).toBeDisabled();await dialog.getByRole('button',{name:'Keep default'}).click();await expect(trigger).toBeFocused();expect(calls).toBe(0);
 await trigger.click();dialog=page.getByRole('dialog',{name:'Cancel future default',exact:true});await dialog.getByLabel('Change reason').fill('Future schedule no longer required');await dialog.getByRole('button',{name:'Confirm cancellation'}).click();await expect(dialog).toHaveCount(0);await expect(page.getByRole('status')).toContainText('Weekly default cancelled');expect(calls).toBe(1);
 await page.getByRole('tab',{name:/History/}).click();await expect(page.getByRole('row').filter({hasText:f.service.vendor_name||'Assignment Kitchen'}).filter({hasText:'Cancelled'}).first()).toBeVisible();
 const result=await request.get('/api/vendor-platform/admin/weekly-schedule',{headers:{Authorization:'Bearer '+s.access_token}});expect(result.ok()).toBe(true);
 // The published service remains accessible after cancelling its future weekly default.
 const service=await request.get('/api/vendor-platform/services/'+f.service.id,{headers:f.ownerHeaders});expect(service.ok()).toBe(true);
});
test('editing lands at the contextual heading and returns to the row after cancel or save',async({page,request})=>{
 const {row,schedule}=await setup(page,request);await page.setViewportSize({width:390,height:844});const trigger=row.getByRole('button',{name:'Edit default',exact:true});
 await trigger.scrollIntoViewIfNeeded();const originalY=await page.evaluate(()=>scrollY);await trigger.click();
 let heading=page.getByRole('heading',{name:'Edit weekly default — Wednesday · Lunch',exact:true});await expect(heading).toBeFocused();let box=await heading.boundingBox();expect(box.y).toBeGreaterThanOrEqual(0);expect(box.y).toBeLessThan(220);
 await expect(page.getByRole('region',{name:'Weekly default editor'})).toContainText(schedule.vendor_name);
 await page.getByRole('button',{name:'Cancel edit',exact:true}).click();await expect(trigger).toBeFocused();await expect.poll(()=>page.evaluate(()=>scrollY)).toBeCloseTo(originalY,0);
 await row.getByRole('button',{name:'View details',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Edit default',exact:true}).click();await expect(heading).toBeFocused();await expect(page.getByRole('dialog')).toHaveCount(0);
 await page.getByLabel('Vegetarian rate (₹)',{exact:true}).fill('101');await page.getByLabel('I reviewed the vendor, dates, pricing and service times',{exact:true}).check();await page.getByRole('button',{name:'Save weekly default',exact:true}).click();await expect(page.getByRole('status')).toContainText('Weekly default saved');await expect(row.getByRole('button',{name:'View details',exact:true})).toBeFocused();
});

test('pending lifecycle request cannot be dismissed and failures remain readable inside the dialog',async({page,request})=>{
 const {row}=await setup(page,request);let release;const gate=new Promise(resolve=>release=resolve);
 await page.route('**/weekly-schedule/*/lifecycle',async route=>{await gate;await route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({error:'Example review failure. Please check the reason.'})});});
 await row.getByRole('button',{name:'Cancel default',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Cancel future default',exact:true});
 await dialog.getByLabel('Change reason').fill('No longer needed');await dialog.getByRole('button',{name:'Confirm cancellation'}).click();await expect(dialog.getByRole('button',{name:'Close dialog'})).toBeDisabled();await page.keyboard.press('Escape');await expect(dialog).toBeVisible();
 release();await expect(dialog.getByRole('alert')).toContainText('Example review failure');await expect(dialog.getByLabel('Change reason')).toHaveValue('No longer needed');await dialog.getByRole('button',{name:'Keep default'}).click();await expect(dialog).toHaveCount(0);
});
