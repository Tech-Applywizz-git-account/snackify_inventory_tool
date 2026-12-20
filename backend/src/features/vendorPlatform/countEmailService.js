import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {validMealDate} from '../../lib/mealMenu.js';
import {requireVendorAdmin,vendorError} from './service.js';
import {buildVendorMealCountEmail} from './vendorEmailTemplates.js';
const envelope=z.object({to:z.array(z.string().email()).min(1).max(100),cc:z.array(z.string().email()).max(100)});
export function createCountEmailService({repo,config={},recipients,send,prepareSend}){
 function configured(){
  if(!config.enabled)throw vendorError(404,'FEATURE_DISABLED','Vendor count email is not enabled.');
  let url;try{url=new URL(config.appUrl);}catch{}
  if(!url||!['https:','http:'].includes(url.protocol)||url.username||url.password||!z.string().email().safeParse(config.sender).success||!config.coexistenceConfirmed||config.providerConfigured===false||!Number.isInteger(config.maxAttempts)||config.maxAttempts<1||config.maxAttempts>3||!Number.isInteger(config.retrySeconds)||config.retrySeconds<1||config.retrySeconds>86400||!Number.isInteger(config.leaseSeconds)||config.leaseSeconds<30||config.leaseSeconds>600||!Number.isInteger(config.timeoutMs)||config.timeoutMs<1000||config.timeoutMs>15000||config.leaseSeconds*1000<config.timeoutMs*3)
   throw vendorError(422,'CONFIGURATION_INCOMPLETE','Approve email sender, portal URL, retry settings and existing-report coexistence before sending.');
 }
 async function currentRecipients(){if(config.ownerOnly)return{to:[],cc:[]};const result=envelope.safeParse(await recipients());if(!result.success)throw vendorError(422,'CONFIGURATION_INCOMPLETE','Configure internal meal-report TO/CC recipients.');return result.data;}
 function message(job){
  const snapshot=job.snapshot;
  const {subject,text,html}=buildVendorMealCountEmail({job,appUrl:config.appUrl});
  return {audience:job.audience,to:job.recipients.to,cc:job.recipients.cc,sender:config.sender,subject,text,html,snapshot,timeoutMs:config.timeoutMs};
 }
 async function process(ids){
  const outcome={sent:0,failed:0,skipped:0};
  const deadline=Date.now()+45000;
  for(const {id} of ids){if(Date.now()+2*config.timeoutMs>deadline){outcome.deferred=true;break;}const attempt=randomUUID();const job=await repo.claim(id,attempt,config.leaseSeconds,config.maxAttempts);if(!job){outcome.skipped++;continue;}
   let started=false;
   try{
    if(job.audience==='internal'){
     const active=await currentRecipients();if(JSON.stringify(active.to)!==JSON.stringify(job.recipients.to)||JSON.stringify(active.cc)!==JSON.stringify(job.recipients.cc)){await repo.finish(id,attempt,{sent:false,error:'RECIPIENT_CONFIGURATION_CHANGED'});outcome.failed++;continue;}
    }
    const content=message(job);
    const transport=prepareSend?await prepareSend():send;
    if(!await repo.begin(id,attempt)){outcome.skipped++;continue;}
    started=true;await transport(content);
    if(!await repo.finish(id,attempt,{sent:true}))throw new Error('Acknowledgement lost');
    outcome.sent++;
   }catch(error){
    // Once submission may have begun, only an explicit provider rejection is safe to retry.
    const retryable=job.attempts<config.maxAttempts&&((!started&&error.retryable!==false)||(error.retryable===true&&error.ambiguous===false));
    await repo.finish(id,attempt,{sent:false,retryable,error:started?(error.ambiguous||!error.code?'DELIVERY_UNKNOWN':error.code):'PRE_SEND_FAILURE',delay:Math.min(86400,Math.max(config.retrySeconds*(job.attempts===1?1:3),Number(error.retryAfterSeconds)||0))}).catch(()=>{});
    outcome.failed++;
   }
  }
  return outcome;
 }
 async function prepare(body){configured();const input=z.object({meal_date:z.string().refine(validMealDate),shift:z.enum(['day','night'])}).strict().safeParse(body);if(!input.success)throw vendorError(400,'INVALID_INPUT','Supply a valid meal_date and day/night shift.');return repo.prepare(input.data,await currentRecipients());}
 return{
  prepare,
  async reviewRetry(actor,id,body,key){
   requireVendorAdmin(actor);configured();const r=z.object({job_id:z.string().uuid(),reason:z.string().trim().min(3).max(500)}).strict().safeParse(body);
   if(!z.string().uuid().safeParse(id).success||!r.success||!z.string().min(8).max(100).safeParse(key).success)throw vendorError(400,'INVALID_INPUT','Choose a notification and supply a reason.');
   return repo.reviewRetry(actor.id,id,r.data.job_id,r.data.reason,key);
  },
  async count(body){configured();const input=z.object({meal_date:z.string().refine(validMealDate),shift:z.enum(['day','night'])}).strict().safeParse(body);if(!input.success)throw vendorError(400,'INVALID_INPUT','Supply a valid meal_date and day/night shift.');
   const addresses=await currentRecipients();const jobs=await repo.prepare(input.data,addresses);await repo.due();return process(jobs);
  },
  async retry(body={}){configured();if(Object.keys(body).length)throw vendorError(400,'INVALID_INPUT','Retry accepts an empty body.');return process(await repo.due());},
  async status(actor,id){requireVendorAdmin(actor);if(!z.string().uuid().safeParse(id).success)throw vendorError(400,'INVALID_INPUT','Invalid service.');return {enabled:config.enabled===true,jobs:config.enabled?await repo.status(id):[]};},
 };
}
