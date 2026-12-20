import { test, expect } from '@playwright/test';
test('base URL offers employee and vendor entry without requiring an Invoice account',async({page})=>{
 await page.goto('/app/');
 await expect(page.getByRole('heading',{name:'Welcome to Snackify'})).toBeVisible();
 await page.screenshot({path:'test-results/vendor-entry.png',fullPage:true});
 await page.getByRole('button',{name:'Continue as vendor'}).click();
 await expect(page.getByRole('heading',{name:'Vendor sign in'})).toBeVisible();
 await page.goto('/app/access');
 await page.getByRole('button',{name:'Continue as employee'}).click();
 await expect(page).toHaveURL(/\/app\/login$/);
 await expect(page.getByRole('heading',{name:'Vendor sign in'})).toHaveCount(0);
});
test('owner base URL restoration, native-backed recovery contract and explicit mode switching',async({page,request})=>{
 const email=`recovery-${Date.now()}@example.com`;
 const admin=await(await request.post('/__local/admin-login',{data:{email:'admin@example.com',password:'LocalAdmin123!'}})).json();
 await request.post('/api/vendor-platform/admin/vendors',{headers:{Authorization:`Bearer ${admin.access_token}`},data:{name:'Recovery Kitchen',owner_name:'Test Owner',owner_email:email}});
 const inbox=await(await request.get('/__local/inbox')).json();
 const token=new URLSearchParams(inbox.data.find(m=>m.email===email).link.split('#')[1]).get('token_hash');
 await request.post('/api/auth/vendor-platform/accept',{data:{token_hash:token,password:'OriginalOwner123!'}});
 await page.goto('/app/');await page.getByRole('button',{name:'Continue as vendor'}).click();
 await page.getByLabel('Email').fill(email);await page.getByLabel('Password',{exact:true}).fill('OriginalOwner123!');await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Recovery Kitchen'})).toBeVisible();
 await page.goto('/app/');await expect(page.getByRole('heading',{name:'Recovery Kitchen'})).toBeVisible();
 const oldSession=await page.evaluate(()=>JSON.parse(localStorage.getItem('vendor-app-integration-session')));
 await page.goto('/app/access');await page.getByRole('button',{name:'Continue as employee'}).click();
 await expect(page).toHaveURL(/\/app\/login$/);
 expect(await page.evaluate(()=>localStorage.getItem('vendor-app-integration-session'))).toBeNull();
 expect((await request.get('/api/vendor-platform/me',{headers:{Authorization:`Bearer ${oldSession.access_token}`}})).status()).toBe(401);
 await page.goto('/app/vendor/login');await page.getByRole('link',{name:'Forgot password?'}).click();
 await page.getByLabel('Email',{exact:true}).fill(email);await page.getByRole('button',{name:'Send recovery link'}).click();
 await expect(page.getByRole('status')).toContainText('If this email belongs');
 const messages=await(await request.get('/__local/inbox')).json();const recovery=messages.data.find(m=>m.email===email&&m.kind==='recovery');expect(recovery).toBeTruthy();
 const before=await(await request.post('/api/auth/vendor-platform/login',{data:{identifier:email,password:'OriginalOwner123!'}})).json();
 await page.goto('/app'+recovery.link);await expect(page).not.toHaveURL(/token_hash/);
 await page.getByLabel('New password',{exact:true}).fill('ReplacementOwner123!');await page.getByLabel('Confirm password').fill('ReplacementOwner123!');await page.getByRole('button',{name:'Change password'}).click();
 await expect(page.getByRole('status')).toContainText('password has been changed');
 expect((await request.get('/api/vendor-platform/me',{headers:{Authorization:`Bearer ${before.access_token}`}})).status()).toBe(401);
 expect((await request.post('/api/auth/vendor-platform/login',{data:{identifier:email,password:'OriginalOwner123!'}})).status()).toBe(401);
 await page.getByRole('link',{name:'Back to Vendor sign in'}).click();await page.getByLabel('Email').fill(email);await page.getByLabel('Password',{exact:true}).fill('ReplacementOwner123!');await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page.getByRole('heading',{name:'Recovery Kitchen'})).toBeVisible();

 let release; const blocked=new Promise(resolve=>{release=resolve;});let pendingRoute;let count=0;
 await page.route('**/api/vendor-platform/me',async route=>{if(++count===1){pendingRoute=route;await blocked;await route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({code:'VENDOR_ACCESS_DENIED',error:'Old session denied'})});}else await route.continue();});
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await expect.poll(()=>Boolean(pendingRoute)).toBe(true);
 await page.getByRole('button',{name:'Account menu',exact:true}).click();await page.getByRole('button',{name:'Sign out',exact:true}).click();
 await page.getByLabel('Email').fill(email);await page.getByLabel('Password',{exact:true}).fill('ReplacementOwner123!');await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Recovery Kitchen'})).toBeVisible();
 const newToken=await page.evaluate(()=>JSON.parse(localStorage.getItem('vendor-app-integration-session')).access_token);
 release();await page.waitForResponse(r=>r.url().endsWith('/api/vendor-platform/me')&&r.status()===403);
 await expect(page.getByRole('heading',{name:'Recovery Kitchen'})).toBeVisible();
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('vendor-app-integration-session')).access_token)).toBe(newToken);
 await page.goto('/app/login');await expect(page).toHaveURL(/\/app\/login$/);
 await expect.poll(()=>page.evaluate(()=>localStorage.getItem('vendor-app-integration-session'))).toBeNull();
});

test('legacy vendor route still requires employee authentication',async({page})=>{
 await page.goto('/app/vendor/meal-check-in');await expect(page).toHaveURL(/\/app\/login$/);
});
