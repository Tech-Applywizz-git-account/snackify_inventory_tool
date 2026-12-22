import { verifyMealQrToken } from './service.js';

export async function resolveLegacyOfficeScan({repo,service,actor,session,token,date,secret,key}) {
  const decoded=verifyMealQrToken(token,secret);
  if(!decoded)return null;
  const target=await repo.legacyTarget(actor.id,session,decoded.bookingId,decoded.mealDate);
  if(!target)return null;
  if(date!==decoded.mealDate)return {status:400,body:{code:'INVALID_INPUT',error:'Token date does not match the selected date.'}};
  const result=await service.scan(actor,session,target.service_id,{token,expected_revision_id:target.revision_id},
    key||'legacy-office:'+decoded.bookingId,'office');
  const scanner_href='/vendor-office/services/'+target.service_id+'/scan';
  if(result.status==='reversed')return {status:409,body:{code:'SCAN_REVERSED',
    error:'That earlier confirmation was reversed. Use the office service scanner for a new confirmation.',scanner_href}};
  return {status:200,body:{...result,status:result.status==='recorded'?'served':'already_served',
    already_served:result.status!=='recorded',employee:{name:'Published meal',choice:''},scanner_href}};
}
