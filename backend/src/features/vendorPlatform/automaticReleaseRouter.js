import {Router} from 'express';import {timingSafeEqual} from 'node:crypto';
export function createAutomaticReleaseRouter({service,secret,enabled=false}){
 const router=Router();
 router.post('/vendor-count-release',async(req,res)=>{
  res.set('Cache-Control','no-store');
  if(!enabled)return res.status(404).json({code:'FEATURE_DISABLED',error:'Automatic publication is not enabled.'});
  if(typeof secret!=='string'||secret.length<32)return res.status(503).json({code:'CONFIGURATION_INCOMPLETE',error:'Configure the dedicated automatic-publication secret.'});
  const supplied=Buffer.from(req.get('Authorization')?.replace(/^Bearer /,'')||''),expected=Buffer.from(secret);
  if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected))return res.status(401).json({error:'Unauthorized.'});
  try{res.json({data:await service.tick(req.body||{})});}
  catch(e){res.status(e.status||503).json({code:e.code||'RELEASE_UNAVAILABLE',error:e.status<500?e.message:'Automatic publication is unavailable. Review status before retrying.'});}
 });return router;
}
