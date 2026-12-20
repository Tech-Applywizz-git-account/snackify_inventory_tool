import {vendorError} from './service.js';
export function createInvoiceRepository(db){
 async function call(name,args){const{data,error}=await db.rpc(name,args);if(error){const message=String(error.message||'');const codes={FORBIDDEN:403,NOT_FOUND:404,INVALID_INPUT:400,CONFIGURATION_INCOMPLETE:422,STALE_VERSION:409,STALE_SOURCE:409,RECONCILIATION_HOLD:409,INVOICE_CONFLICT:409,IDEMPOTENCY_CONFLICT:409,UPLOAD_PENDING:409};const code=Object.keys(codes).find(c=>message.startsWith(c+':'));if(code)throw vendorError(codes[code],code,message.split(':').slice(1).join(':').trim());throw error;}return data;}
 return{
  file:(actor,sid,mode,input)=>call('vendor_invoice_file',{p_actor:actor,p_session:sid,p_mode:mode,p_input:input}),
  submit:(actor,sid,input,key)=>call('vendor_invoice_submit',{p_actor:actor,p_session:sid,p_input:input,p_key:key}),
  review:(actor,sid,id,input,key)=>call('vendor_invoice_review',{p_actor:actor,p_session:sid,p_id:id,p_input:input,p_key:key}),
  adjust:(actor,sid,id,input,key)=>call('vendor_invoice_adjust',{p_actor:actor,p_session:sid,p_id:id,p_input:input,p_key:key}),
  read:(actor,sid,id=null,month=null)=>call('vendor_invoice_read',{p_actor:actor,p_session:sid,p_id:id,p_month:month}),
  candidates:(actor,sid,month)=>call('vendor_invoice_candidates',{p_actor:actor,p_session:sid,p_month:month}),
 };
}
