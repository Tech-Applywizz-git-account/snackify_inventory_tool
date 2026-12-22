import {test} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import {createCountEmailRouter} from '../src/features/vendorPlatform/countEmailRouter.js';
const secret='fictional-test-only-vendor-email-secret-123';
async function invoke(router,path,token,body={}){const app=express();app.use('/api/cron',router);app.post('/api/cron/meal-booking-night-shift-report',(_req,res)=>res.json({legacy:true}));const req=new http.IncomingMessage({remoteAddress:'127.0.0.1'});req.method='POST';req.url=path;req.headers={authorization:token?'Bearer '+token:''};req.body=body;const res=new http.ServerResponse(req);let output='';res.write=chunk=>{output+=chunk;return true;};await new Promise(resolve=>{res.end=chunk=>{output+=chunk||'';resolve();};app.handle(req,res);});return{status:res.statusCode,body:JSON.parse(output)};}
test('new email endpoints require dedicated bearer secret; existing cron routes pass through unchanged',async()=>{
 let count=0;const router=createCountEmailRouter({enabled:true,secret,service:{async count(){count++;return{sent:2};},async retry(){return{sent:0};}}});
 assert.equal((await invoke(router,'/api/cron/vendor-meal-count',null)).status,401);
 assert.equal((await invoke(router,'/api/cron/vendor-meal-count?secret='+secret,null)).status,401);
 assert.equal((await invoke(router,'/api/cron/vendor-meal-count',secret)).body.data.sent,2);
 assert.equal((await invoke(router,'/api/cron/vendor-email-retry',secret)).status,200);
 assert.equal((await invoke(router,'/api/cron/meal-booking-night-shift-report',null)).body.legacy,true);assert.equal(count,1);
 assert.equal((await invoke(createCountEmailRouter({}),'/api/cron/vendor-meal-count',secret)).status,404);
});
