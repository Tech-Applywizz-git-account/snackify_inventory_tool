import {test,expect} from '@playwright/test';
test('finance My work uses billing month and links held payments with exact context',async({page,request})=>{
 const s=await(await request.post('/__local/role-login',{data:{email:'finance@example.com',password:'LocalFinance123!'}})).json();s.user=(await(await request.get('/__local/session',{headers:{Authorization:'Bearer '+s.access_token}})).json()).user;await page.addInitScript(s=>localStorage.setItem('vendor-app-integration-session',JSON.stringify(s)),s);
 const id='11111111-1111-4111-8111-111111111111';await page.route('**/api/vendor-platform/workspace?*',r=>{const date=new URL(r.request().url()).searchParams.get('date');return r.fulfill({json:{data:{role:'finance',date,finance:{submitted_count:2,returned_count:1,outstanding_paise:'4880000',payments_enabled:true,actions:[{kind:'invoice_review',invoice_id:id,invoice_number:'INV-1',label:'Review invoice — Kitchen',href:'/vendor-finance?month='+date.slice(0,7)+'&invoice_id='+id}]}}}});});
 await page.route('**/api/vendor-platform/invoices?*',r=>r.fulfill({json:{data:[{id,current_version:{declared_total_paise:'11700000'}}]}}));
 await page.route('**/api/vendor-platform/payment-statement?*',r=>r.fulfill({json:{data:{billing_month:new URL(r.request().url()).searchParams.get('month'),totals:{outstanding_paise:'4880000'},invoices:[{id,invoice_number:'INV-HOLD',vendor_name:'Kitchen',financials:{hold:true,hold_reason:'DELIVERY_HOLD'}}]}}}));
 await page.goto('/app/vendors?month=2027-01');await expect(page.getByLabel('Billing month',{exact:true})).toHaveValue('2027-01');await expect(page.getByText('Payment holds need attention',{exact:true})).toBeVisible();await expect(page.getByRole('link',{name:/Review invoice — Kitchen Invoice INV-1/})).toHaveAttribute('href',new RegExp('/app/vendor-finance.*month=2027-01'));await expect(page.getByText('₹48,800.00',{exact:true})).toBeVisible();await expect(page.locator('.v2-finance-action-amount')).toContainText('Invoice amount');await expect(page.locator('.v2-finance-action-amount')).toContainText('₹1,17,000.00');await expect(page.getByLabel('Workspace date')).toHaveCount(0);await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.getByRole('button',{name:'Last month',exact:true}).click();await expect(page.getByRole('button',{name:'Last month',exact:true})).toHaveAttribute('aria-pressed','true');
});


test('finance role sign-in from the preview opens My work',async({page})=>{
 await page.route('**/__local/january/scenario',r=>r.fulfill({json:{data:{ready:true,services:[],invoices:[]}}}));
 await page.goto('/january.html');
 await page.getByRole('row').filter({has:page.getByRole('cell',{name:'Finance',exact:true})}).getByRole('button',{name:'Open role',exact:true}).click();
 await expect(page).toHaveURL(/\/app\/vendors\?month=2027-01$/);
 await expect(page.getByRole('link',{name:'My work',exact:true})).toHaveAttribute('aria-current','page');
 await expect(page.getByLabel('Billing month',{exact:true})).toHaveValue('2027-01');
 await expect(page.locator('.v2-finance-work')).toBeVisible();
});
