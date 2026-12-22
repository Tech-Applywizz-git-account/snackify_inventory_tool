import {test,expect} from '@playwright/test';
import {serviceStaffFixture} from './helpers/serviceStaffFixture.js';
test('default Today quick filter has a subtle selected style without changing navigation',async({page,request})=>{
 const f=await serviceStaffFixture(request);await page.clock.install({time:new Date(f.date+'T07:31:00Z')});await page.addInitScript(s=>localStorage.setItem('vendor-app-integration-session',JSON.stringify(s)),f.admin);
 for(const path of ['/vendor-deliveries','/vendor-operations','/vendor-office/scan']){
 await page.goto('/app'+path);const today=page.getByRole('button',{name:'Today',exact:true});await expect(today).toHaveAttribute('aria-pressed','true');await expect(today).toHaveCSS('background-color','rgb(232, 241, 235)');
 }
 await page.goto('/app/vendor-deliveries?from=2027-01-08&to=2027-01-08');await expect(page.getByRole('button',{name:'Today',exact:true})).toHaveAttribute('aria-pressed','false');await expect(page.getByRole('button',{name:'Today',exact:true})).not.toHaveCSS('background-color','rgb(232, 241, 235)');
});
