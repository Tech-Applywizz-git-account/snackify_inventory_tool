import{vendorError}from'./service.js';
export function createStaffRepository(db){async function call(name,args){const{data,error}=await db.rpc(name,args);if(error){const text=String(error.message||'');const codes={FORBIDDEN:403,NOT_FOUND:404,FEATURE_DISABLED:404,INVALID_INPUT:400,STALE_VERSION:409,IDENTITY_CONFLICT:409,IDEMPOTENCY_CONFLICT:409,STAFF_HELD:409};const code=Object.keys(codes).find(c=>text.startsWith(c+':'));if(code)throw vendorError(codes[code],code,text.slice(code.length+1).trim());throw error;}return data;}return{
 owner:(actor,sid,kind,target,input,key)=>call('vendor_staff_owner_command',{p_actor:actor,p_session:sid,p_kind:kind,p_target:target,p_input:input,p_key:key}),
 finish:(actor,sid,operation,user,temp)=>call('vendor_staff_finish',{p_actor:actor,p_session:sid,p_operation:operation,p_user:user,p_temp_seconds:temp}),
 auth:(actor,sid,mode,input={})=>call('vendor_staff_auth_command',{p_actor:actor,p_session:sid,p_mode:mode,p_input:input}),
 context:(actor,sid,scope='minimal')=>call('vendor_staff_context',{p_actor:actor,p_session:sid,p_required:scope}),
 isStaff:actor=>call('vendor_staff_is_member',{p_actor:actor}),
};}
