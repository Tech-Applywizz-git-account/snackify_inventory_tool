import {getMailRecipients} from '../../lib/mailRecipients.js';
import {getReportRecipientEmails} from '../../lib/mealReportHelpers.js';
import {prepareVendorMealCountSend,isGraphConfigured,VENDOR_EMAIL_SENDER} from '../../lib/microsoftGraph.js';
import {createCountEmailRepository} from './countEmailRepository.js';
import {createCountEmailService} from './countEmailService.js';
export function createCountEmailRuntime(db,env,{repo=createCountEmailRepository(db),stagingMailboxes}={}){
 return createCountEmailService({repo,config:{
  enabled:env.VENDOR_COUNT_EMAIL_ENABLED==='true',providerConfigured:isGraphConfigured(),appUrl:env.VENDOR_PLATFORM_APP_URL,sender:VENDOR_EMAIL_SENDER,
  maxAttempts:Number(env.VENDOR_COUNT_EMAIL_MAX_ATTEMPTS),retrySeconds:Number(env.VENDOR_COUNT_EMAIL_RETRY_SECONDS),leaseSeconds:Number(env.VENDOR_COUNT_EMAIL_LEASE_SECONDS),timeoutMs:Number(env.VENDOR_COUNT_EMAIL_TIMEOUT_MS),
  coexistenceConfirmed:env.VENDOR_COUNT_EMAIL_COEXISTENCE_CONFIRMED==='true',
 },prepareSend:async()=>{
  const send=await prepareVendorMealCountSend(Number(env.VENDOR_COUNT_EMAIL_TIMEOUT_MS));
  if(!stagingMailboxes)return send;
  return async message=>{
   if([...message.to,...message.cc].some(email=>!stagingMailboxes.has(email.toLowerCase())))
    throw Object.assign(new Error('Recipient is outside the staging test mailbox list.'),{
     code:'STAGING_RECIPIENT_NOT_ALLOWED',retryable:false,ambiguous:false,
    });
   await send(message);
  };
 },recipients:async()=>{
  if(stagingMailboxes)return {to:[...stagingMailboxes],cc:[]};
  const {data,error}=await db.from('profiles').select('id,email,role').eq('active',true);if(error)throw error;
  const addresses=await getMailRecipients('meal_report',{fallbackTo:getReportRecipientEmails(data||[])});
  const clean=list=>[...new Set(list.map(s=>s.trim().toLowerCase()))].sort();const to=clean(addresses.to);return{to,cc:clean(addresses.cc).filter(s=>!to.includes(s))};
 }});
}
