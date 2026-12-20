import{test,expect}from'@playwright/test';
import{serviceStaffFixture}from'./helpers/serviceStaffFixture.js';
for(const phase of ['ready','pending'])test(`owner sign-in help ${phase}: concise status without audit activity`,async({page,request})=>{
 const f=await serviceStaffFixture(request),s=await(await request.post('/__local/admin-login',{data:{email:'admin@example.com',password:'LocalAdmin123!'}})).json();
 await page.route('**/api/vendor-platform/admin/vendors/*/recovery',route=>route.fulfill({json:{data:{enabled:true,phase,can_restart:true,events:[{action:'password_login_admitted',created_at:'2026-12-08T09:00:00Z'}]}}}));
 await page.addInitScript(s=>localStorage.setItem('vendor-app-integration-session',JSON.stringify(s)),s);await page.goto('/app/vendor-admin');const row=page.getByRole('row').filter({hasText:f.email});await row.getByText('Sign-in help',{exact:true}).click();await expect(row.getByText(phase==='ready'?'No recovery issue detected.':'Password reset is incomplete. The owner may need help.',{exact:true})).toBeVisible();await expect(row.getByText(/password login admitted/)).toHaveCount(0);await expect(row.getByRole('button',{name:'Restart interrupted recovery',exact:true})).toHaveCount(phase==='pending'?1:0);await row.getByRole('button',{name:'Check status again',exact:true}).click();await expect(row.getByText(/password login admitted/)).toHaveCount(0);
});
