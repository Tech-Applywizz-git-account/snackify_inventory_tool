import assert from 'node:assert/strict';
import { test } from 'node:test';
process.env.SUPABASE_URL='http://127.0.0.1:1';
process.env.SUPABASE_SERVICE_ROLE_KEY='dummy-no-network';
process.env.SUPABASE_ANON_KEY='dummy-no-network';
process.env.JWT_SECRET='test-only-snackify-auth-secret-32-chars-ok';
const {supabaseAdmin}=await import('../src/lib/supabase.js');
const {signAccessToken}=await import('../src/lib/jwtSession.js');
const {authMiddleware}=await import('../src/middleware/auth.js');
test('dedicated owners denied legacy APIs while employee and legacy vendor behavior is preserved',async()=>{
  const oldGet=supabaseAdmin.auth.getUser;const oldFrom=supabaseAdmin.from;
  let dedicated=true;let role='vendor';
  supabaseAdmin.auth.getUser=async()=>({data:{user:{id:'test-user',app_metadata:{vendor_platform:dedicated}}},error:null});
  supabaseAdmin.from=()=>{const q={select(){return q;},eq(){return q;},async single(){return{data:{id:'test-user',role,active:true},error:null};}};return q;};
  const token=signAccessToken({id:'test-user',email:'test@applywizz.ai',session_version:0},{aal:'aal2',sessionVersion:0});
  async function invoke(path){const result={};const res={status(code){result.status=code;return res;},json(body){result.body=body;return res;}};await authMiddleware({path,header:()=>`Bearer ${token}`},res,error=>{if(error)throw error;result.passed=true;});return result;}
  try{
    assert.equal((await invoke('/meals/my-bookings')).status,403);
    assert.equal((await invoke('/meal-checkin/summary')).status,403);
    assert.equal((await invoke('/vendor-platform/me')).passed,true);
    assert.equal((await invoke('/vendor-platform-spoof/me')).status,403);
    dedicated=false;assert.equal((await invoke('/meal-checkin/summary')).passed,true);
    role='staff';assert.equal((await invoke('/meals/my-bookings')).passed,true);
  }finally{supabaseAdmin.auth.getUser=oldGet;supabaseAdmin.from=oldFrom;}
});
