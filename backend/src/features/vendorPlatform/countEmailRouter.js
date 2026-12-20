import {Router} from 'express';
import {timingSafeEqual} from 'node:crypto';
export function createCountEmailRouter({service,secret,enabled=false}){
 const router=Router();
 router.use(['/vendor-meal-count','/vendor-email-retry'],(_req,res,next)=>{res.set('Cache-Control','no-store');if(!enabled)return res.status(404).json({code:'FEATURE_DISABLED',error:'Vendor count email is not enabled.'});next();});
 router.use(['/vendor-meal-count','/vendor-email-retry'],(req,res,next)=>{
  const supplied=req.get('Authorization')?.replace(/^Bearer /,'')||'';
  if(typeof secret!=='string'||secret.length<32)return res.status(503).json({code:'CONFIGURATION_INCOMPLETE',error:'Configure the dedicated vendor email endpoint secret.'});
  const a=Buffer.from(supplied),b=Buffer.from(secret);if(a.length!==b.length||!timingSafeEqual(a,b))return res.status(401).json({error:'Unauthorized.'});next();
 });
 const wrap=fn=>async(req,res)=>{try{res.json({data:await fn(req.body||{})});}catch(e){const status=e.status||503;res.status(status).json({code:e.code||'EMAIL_UNAVAILABLE',error:status>=500?'Count email processing is unavailable. Review sending status before retrying.':e.message});}};
 router.post('/vendor-meal-count',wrap(body=>service.count(body)));
 router.post('/vendor-email-retry',wrap(body=>service.retry(body)));
 return router;
}
