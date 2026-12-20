import {Router} from 'express';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import {jwtSessionId} from './nativeAuth.js';
export function createPaymentRouter(service,{enabled=false}={}){
 const router=Router();router.use(['/invoices','/payments','/payment-proofs','/payment-statement'],(_req,res,next)=>{res.set('Cache-Control','no-store');if(!enabled)return res.status(404).json({code:'FEATURE_DISABLED',error:'Vendor payments are not enabled.'});next();});
 const sid=req=>jwtSessionId(req.jwt);const wrap=fn=>async(req,res)=>{try{res.json({data:await fn(req)});}catch(e){res.status(e.status||503).json({code:e.code||'PAYMENTS_UNAVAILABLE',error:e.status&&e.status<500?e.message:'Payment processing is unavailable. Review current status before retrying.'});}};
 const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:10485760,files:1,fields:0}}).single('file');
 router.post('/invoices/:id/payment-proofs',(req,res,next)=>['admin','finance','leadership'].includes(req.user?.role)?next():res.status(403).json({error:'Finance access required.'}),rateLimit({windowMs:900000,max:10,keyGenerator:req=>req.user.id,standardHeaders:true,legacyHeaders:false}),(req,res,next)=>upload(req,res,e=>e?res.status(400).json({code:'INVALID_FILE',error:'Upload one PDF, JPEG or PNG within the attachment limit.'}):next()),wrap(req=>service.upload(req.user,sid(req),req.params.id,req.file,req.get('Idempotency-Key'))));
 router.get('/payment-proofs/:id',async(req,res)=>{try{const f=await service.download(req.user,sid(req),req.params.id);res.set({'Content-Type':f.mime,'Content-Disposition':`attachment; filename="${f.filename}"`,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store, private'}).send(f.bytes);}catch(e){res.status(e.status||503).json({code:e.code||'ATTACHMENT_UNAVAILABLE',error:e.status&&e.status<500?e.message:'Proof is unavailable.'});}});
 router.post('/invoices/:id/payments',wrap(req=>service.record(req.user,sid(req),req.params.id,req.body,req.get('Idempotency-Key'))));
 router.post('/payments/:id/reverse',wrap(req=>service.reverse(req.user,sid(req),req.params.id,req.body,req.get('Idempotency-Key'))));
 router.post('/invoices/:id/payment-reconciliation',wrap(req=>service.reconcile(req.user,sid(req),req.params.id,req.body,req.get('Idempotency-Key'))));
 router.get('/payment-statement',wrap(req=>service.statement(req.user,sid(req),req.query)));return router;
}
