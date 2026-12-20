import{randomBytes}from'node:crypto';import{z}from'zod';import{vendorError}from'./service.js';
const uuid=z.string().uuid(),key=z.string().min(8).max(100),phone=z.string().regex(/^\+[1-9]\d{7,14}$/),reason=z.string().trim().min(3).max(500),version=z.number().int().nonnegative();
function parse(schema,input){const r=schema.safeParse(input);if(!r.success)throw vendorError(400,'INVALID_INPUT','Check the international phone number, name, reason, password and current version.');return r.data;}
export function createStaffService({repo,native,config={}}){
 function gate(){if(!config.enabled)throw vendorError(404,'FEATURE_DISABLED','Staff access is not enabled.');if(!config.providerVerified)throw vendorError(422,'PROVIDER_UNVERIFIED','Staff sign-in is not available yet. Contact your owner.');if(!Number.isInteger(config.minPasswordLength)||config.minPasswordLength<12||config.minPasswordLength>64||!Number.isInteger(config.tempSeconds)||config.tempSeconds<60||config.tempSeconds>604800||!Number.isInteger(config.sessionSeconds)||config.sessionSeconds<60||config.sessionSeconds>86400)throw vendorError(422,'CONFIGURATION_INCOMPLETE','Configure staff password, temporary credential and application session limits.');}
 function actor(a,s){parse(uuid,a?.id);parse(uuid,s);}
 async function mutate(a,s,kind,id,input,k){gate();actor(a,s);const body=parse(kind==='create'?z.object({name:z.string().trim().min(2).max(100),phone_e164:phone,reason}).strict():z.object({expected_version:version,reason}).strict(),input);const operation=await repo.owner(a.id,s,kind,id?parse(uuid,id):null,body,parse(key,k));if(operation.replayed||kind==='deactivate')return operation;
  const length=Math.max(16,config.minPasswordLength),password=randomBytes(Math.ceil((length-4)*3/4)).toString('base64url').slice(0,length-4)+'aA1!';let userId=id;
  if(kind==='create'){if(await native.findByPhone(body.phone_e164))throw vendorError(409,'IDENTITY_CONFLICT','Existing account needs administrator resolution.');userId=(await native.createStaff(body.phone_e164,body.name,password,operation.operation_id)).id;}
  else await native.setStaffPassword(id,password,operation.operation_id);
  const result=await repo.finish(a.id,s,operation.operation_id,userId,config.tempSeconds);return{...result,temporary_password:password};
 }
 return{
  enabled:()=>config.enabled===true&&config.providerVerified===true,
  isStaff:id=>repo.isStaff(id),
  create:(a,s,b,k)=>mutate(a,s,'create',null,b,k),reset:(a,s,id,b,k)=>mutate(a,s,'reset',id,b,k),deactivate:(a,s,id,b,k)=>mutate(a,s,'deactivate',id,b,k),reactivate:(a,s,id,b,k)=>mutate(a,s,'reactivate',id,b,k),
  async list(a,s){gate();actor(a,s);return repo.owner(a.id,s,'list',null,{},'list-read-only');},
  async me(a,s){gate();actor(a,s);return{...await repo.context(a.id,s),password_policy:{min_length:config.minPasswordLength}};},
  async logout(a,s){actor(a,s);return repo.auth(a.id,s,'logout');},
  async login(body){gate();const input=parse(z.object({phone,password:z.string().min(1).max(128)}).strict(),body);let session;try{const user=await native.findByPhone(input.phone);if(!user?.id)throw new Error('Unknown');const ticket=await repo.auth(user.id,null,'ticket');session=await native.staffLogin(input.phone,input.password);if(session.user.id!==user.id)throw new Error('Identity changed');const data=await repo.auth(user.id,session.session_id,'admit',{generation:ticket.generation,session_seconds:config.sessionSeconds});return{access_token:session.access_token,refresh_token:session.refresh_token,session_id:session.session_id,user:{id:session.user.id,email:session.user.email??null,app_metadata:{role:'vendor',vendor_platform:true},user_metadata:{full_name:data.profile?.name}},data:{...data,password_policy:{min_length:config.minPasswordLength}}};}catch{if(session?.access_token)await native.revokeLoginSession(session.access_token).catch(()=>{});throw vendorError(401,'INVALID_CREDENTIALS','Staff sign-in failed. Check credentials or contact your owner.');}},
  async changePassword(a,s,body,k){gate();actor(a,s);const input=parse(z.object({current_password:z.string().min(1).max(128),new_password:z.string().min(config.minPasswordLength).max(128).regex(/[a-z]/).regex(/[A-Z]/).regex(/[0-9]/)}).strict(),body);if(input.current_password===input.new_password)throw vendorError(400,'INVALID_INPUT','Choose a different password.');const context=await repo.context(a.id,s);let proof;try{proof=await native.staffLogin(context.profile.phone,input.current_password);if(proof.user.id!==a.id)throw new Error('Identity mismatch');}catch{throw vendorError(401,'INVALID_CREDENTIALS','Current password could not be verified.');}finally{if(proof?.access_token)await native.revokeLoginSession(proof.access_token).catch(()=>{});}
   const op=await repo.auth(a.id,s,'change_begin',{request_key:parse(key,k)});await native.setStaffPassword(a.id,input.new_password,op.operation_id);return repo.auth(a.id,s,'change_finish',{operation_id:op.operation_id});
  },
 };
}
