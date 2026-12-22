import {Router} from 'express';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import {jwtSessionId} from './nativeAuth.js';
export function createInvoiceRouter(service,{enabled=false}={}){
 const router=Router();const paths=['/invoices','/invoice-files'];
 router.use(paths,(_req,res,next)=>{res.set('Cache-Control','no-store');if(!enabled)return res.status(404).json({code:'FEATURE_DISABLED',error:'Vendor invoicing is not enabled.'});next();});
 const sid=req=>jwtSessionId(req.jwt);
 const wrap=fn=>async(req,res)=>{try{res.json({data:await fn(req)});}catch(e){const status=e.status||503;res.status(status).json({code:e.code||'INVOICES_UNAVAILABLE',error:status>=500?'Invoice processing is unavailable. Review current status before retrying.':e.message});}};
 const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:10485760,files:1,fields:0}}).single('file');
 router.post('/invoice-files',(req,res,next)=>req.user?.role==='vendor'?next():res.status(403).json({error:'Vendor owner upload required.'}),rateLimit({windowMs:15*60*1000,max:10,keyGenerator:req=>req.user.id,standardHeaders:true,legacyHeaders:false}),(req,res,next)=>upload(req,res,e=>{if(e)return res.status(400).json({code:'INVALID_FILE',error:'Upload one PDF, JPEG or PNG within the attachment limit.'});next();}),wrap(req=>service.upload(req.user,sid(req),req.file,req.get('Idempotency-Key'))));
 router.get('/invoice-files/:id',async(req,res)=>{try{const f=await service.download(req.user,sid(req),req.params.id);res.set({'Content-Type':f.mime,'Content-Disposition':`attachment; filename="${f.filename}"`,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store, private'}).send(f.bytes);}catch(e){res.status(e.status||503).json({code:e.code||'ATTACHMENT_UNAVAILABLE',error:e.status&&e.status<500?e.message:'Attachment is unavailable.'});}});
 router.get('/invoices/candidates',wrap(req=>service.candidates(req.user,sid(req),req.query.month)));
 router.get('/invoices',wrap(req=>service.list(req.user,sid(req),req.query)));
 router.get('/invoices/:id',wrap(req=>service.detail(req.user,sid(req),req.params.id)));
 router.post('/invoices',wrap(req=>service.submit(req.user,sid(req),req.body,req.get('Idempotency-Key'))));
 router.post('/invoices/:id/review',wrap(req=>service.review(req.user,sid(req),req.params.id,req.body,req.get('Idempotency-Key'))));
 router.post('/invoices/:id/adjustments',wrap(req=>service.adjust(req.user,sid(req),req.params.id,req.body,req.get('Idempotency-Key'))));
 return router;
}
