import {randomUUID,createHash} from 'node:crypto';
import {z} from 'zod';
import {vendorError} from './service.js';
import {validMealDate} from '../../lib/mealMenu.js';
const uuid=z.string().uuid(),month=z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/),money=z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),keySchema=z.string().min(8).max(100);
function parse(schema,input){const result=schema.safeParse(input);if(!result.success)throw vendorError(400,'INVALID_INPUT','Check invoice fields, amount, file and selected services.');return result.data;}
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
function mime(bytes){if(bytes.subarray(0,5).toString()==='%PDF-')return'application/pdf';if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return'image/png';if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return'image/jpeg';return null;}
export function createInvoiceService({repo,storage,config={}}){
 function configured(){if(!config.enabled)throw vendorError(404,'FEATURE_DISABLED','Vendor invoicing is not enabled.');if(!config.billingBasisConfirmed||!Number.isInteger(config.maxBytes)||config.maxBytes<1024||config.maxBytes>10485760)throw vendorError(422,'CONFIGURATION_INCOMPLETE','Approve billing basis and attachment limits before invoicing.');}
 function actor(a,sid,ownerOnly=false){configured();parse(uuid,a?.id);parse(uuid,sid);if(a?.role==='vendor')return;if(ownerOnly||!['admin','leadership','finance'].includes(a?.role)||(a.role!=='leadership'&&a.aal!=='aal2'))throw vendorError(403,'FORBIDDEN','Owner or finance access required.');}
 async function checkedFile(a,sid,id){const f=await repo.file(a.id,sid,'access',{id:parse(uuid,id)});try{const bytes=Buffer.from(await storage.download(f.object_path));if(bytes.length!==f.bytes||digest(bytes)!==f.sha256)throw new Error('Integrity mismatch');return{bytes,mime:f.mime,filename:`invoice-${f.id}.${f.mime==='application/pdf'?'pdf':f.mime==='image/png'?'png':'jpg'}`};}catch{throw vendorError(503,'ATTACHMENT_UNAVAILABLE','Private attachment is missing or failed its integrity check.');}}
 return{
  async upload(a,sid,file,key){actor(a,sid,true);if(!file?.buffer||!file.buffer.length||file.buffer.length>config.maxBytes)throw vendorError(400,'INVALID_INPUT','Attachment is missing or exceeds the upload limit.');const detected=mime(file.buffer);if(!detected||detected!==file.mimetype)throw vendorError(400,'INVALID_INPUT','Use a PDF, JPEG or PNG matching its file type.');
   const f=await repo.file(a.id,sid,'reserve',{id:randomUUID(),request_key:parse(keySchema,key),filename:String(file.originalname||'invoice').replace(/[\r\n\\/]/g,'_').slice(0,150),mime:detected,bytes:file.buffer.length,sha256:digest(file.buffer)});
   if(!f.reused){await storage.upload(f.object_path,file.buffer,detected);await repo.file(a.id,sid,'ready',{id:f.id});}
   return{id:f.id,filename:f.filename,mime:f.mime,bytes:f.bytes};
  },
  async download(a,sid,id){actor(a,sid);return checkedFile(a,sid,id);},
  async submit(a,sid,body,key){actor(a,sid,true);const input=parse(z.object({invoice_id:uuid.optional(),invoice_number:z.string().trim().min(1).max(100),invoice_date:z.string().refine(validMealDate),billing_month:month,declared_total_paise:money,file_id:uuid,service_ids:z.array(uuid).min(1).max(62).refine(v=>new Set(v).size===v.length),expected_version:z.number().int().nonnegative()}).strict(),body);if(Boolean(input.invoice_id)!==(input.expected_version>0))throw vendorError(400,'INVALID_INPUT','Existing invoice version required for resubmission.');await checkedFile(a,sid,input.file_id);return repo.submit(a.id,sid,input,parse(keySchema,key));},
  async review(a,sid,id,body,key){actor(a,sid);if(a.role==='vendor')throw vendorError(403,'FORBIDDEN','Finance review required.');const input=parse(z.object({expected_version:z.number().int().positive(),decision:z.enum(['approve','return']),reason:z.string().trim().max(500).optional()}).strict(),body);if(input.decision==='return'&&(!input.reason||input.reason.length<3))throw vendorError(400,'INVALID_INPUT','Give a return reason.');if(input.decision==='approve'){const current=await repo.read(a.id,sid,parse(uuid,id));if(current.status==='submitted'&&current.version===input.expected_version)await checkedFile(a,sid,current.current_version.file_id);}return repo.review(a.id,sid,parse(uuid,id),input,parse(keySchema,key));},
  async adjust(a,sid,id,body,key){actor(a,sid);if(a.role==='vendor')throw vendorError(403,'FORBIDDEN','Finance adjustment approval required.');const input=parse(z.object({expected_adjustment_count:z.number().int().nonnegative(),amount_paise:z.number().int().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER).refine(n=>n!==0),reason:z.string().trim().min(3).max(500),approval_confirmed:z.literal(true)}).strict(),body);return repo.adjust(a.id,sid,parse(uuid,id),input,parse(keySchema,key));},
  async detail(a,sid,id){actor(a,sid);return {...await repo.read(a.id,sid,parse(uuid,id)),payment_feature_enabled:config.paymentsEnabled===true};},
  async list(a,sid,query={}){actor(a,sid);return (await repo.read(a.id,sid,null,query.month?parse(month,query.month):null)).map(i=>({...i,payment_feature_enabled:config.paymentsEnabled===true}));},
  async candidates(a,sid,value){actor(a,sid,true);return repo.candidates(a.id,sid,parse(month,value));},
 };
}
