import {test,expect} from '@playwright/test';
import {serviceStaffFixture} from './helpers/serviceStaffFixture.js';
async function setup(page,request){
 const f=await serviceStaffFixture(request);
 const s=await(await request.post('/__local/admin-login',{data:{email:'admin@example.com',password:'LocalAdmin123!'}})).json();
 await page.addInitScript(s=>localStorage.setItem('vendor-app-integration-session',JSON.stringify(s)),s);
 await page.goto('/app/vendor-admin?date=2027-01-04');
 return {f,s,row:page.getByRole('row').filter({hasText:f.email})};
}
test('business details show owner and only this vendor weekly meals; desktop and mobile focus returns',async({page,request})=>{
 const {f,row}=await setup(page,request);
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:844});const trigger=row.getByRole('button',{name:'View details',exact:true});await trigger.click();
  const dialog=page.getByRole('dialog',{name:'Vendor details',exact:true});await expect(dialog).toBeVisible();await expect(dialog).toContainText(f.email);await expect(dialog).toContainText('Active owner');await expect(dialog).toContainText('Accepted');await expect(dialog).toContainText('Wednesday · Lunch');await expect(dialog).toContainText('Upcoming');
  await expect(dialog.getByRole('heading',{name:'Vendor details',exact:true})).toBeFocused();await page.keyboard.press('Shift+Tab');expect(await dialog.evaluate(e=>e.contains(document.activeElement))).toBe(true);
  expect(await dialog.evaluate(e=>e.getBoundingClientRect().width<=innerWidth)).toBe(true);await page.screenshot({path:`test-results/business-details-${width}.png`});
  await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);await expect(trigger).toBeFocused();
 }
});
test('row and modal meal setup preselect the vendor without carrying meal date or saving',async({page,request})=>{
 const {f,row}=await setup(page,request);let writes=0;page.on('request',r=>{if(r.url().includes('/weekly-schedule')&&r.method()!=='GET')writes++;});
 await row.getByRole('button',{name:'View details',exact:true}).click();await page.getByRole('dialog').getByRole('link',{name:'Set up meals',exact:true}).click();
 await expect(page).toHaveURL(new RegExp('vendor_id='+f.service.vendor_id));expect(new URL(page.url()).searchParams.has('date')).toBe(false);
 await expect(page.getByRole('combobox',{name:'Vendor business',exact:true})).toHaveValue(f.service.vendor_id);await expect(page.getByRole('heading',{name:'Create weekly default',exact:true})).toBeFocused();expect(writes).toBe(0);
 await page.reload();await expect(page.getByRole('combobox',{name:'Vendor business',exact:true})).toHaveValue(f.service.vendor_id);
 await page.goto('/app/vendor-admin?date=2027-01-04');await page.getByRole('row').filter({hasText:f.email}).getByRole('link',{name:'Set up meals',exact:true}).click();await expect(page.getByRole('combobox',{name:'Vendor business',exact:true})).toHaveValue(f.service.vendor_id);expect(writes).toBe(0);
 await page.goto('/app/vendor-admin?date=2027-01-04');await page.getByRole('navigation',{name:'Vendor administration'}).getByRole('link',{name:'Weekly setup',exact:true}).click();expect(new URL(page.url()).search).toBe('');await expect(page.getByRole('region',{name:'Weekly default editor'})).toHaveCount(0);
});
test('details weekly-summary error is visible and retry works without leaking other vendors',async({page,request})=>{
 const {row}=await setup(page,request);let calls=0;await page.route('**/admin/weekly-schedule',async route=>{calls++;if(calls===1)await route.fulfill({status:500,json:{error:'Temporary summary failure'}});else await route.fulfill({json:{data:{schedules:[{id:'unrelated',vendor_id:'other',vendor_name:'Other Kitchen',weekday:1,shift:'night',lifecycle:'current'}]}}});});
 await row.getByRole('button',{name:'View details',exact:true}).click();const dialog=page.getByRole('dialog');await expect(dialog.getByRole('alert')).toBeVisible();await expect(dialog.getByRole('link',{name:'Set up meals',exact:true})).toBeVisible();await dialog.getByRole('button',{name:'Retry weekly meals',exact:true}).click();await expect(dialog).toContainText('No current or upcoming weekly meals');await expect(dialog).not.toContainText('Other Kitchen');
});
test('unavailable setup target is explained rather than silently selecting another vendor',async({page,request})=>{
 await setup(page,request);await page.goto('/app/vendor-weekly?vendor_id=00000000-0000-4000-8000-000000000000&setup=add');await expect(page.getByRole('alert')).toContainText('not available for meal setup');await expect(page.getByRole('region',{name:'Weekly default editor'})).toHaveCount(0);
});
