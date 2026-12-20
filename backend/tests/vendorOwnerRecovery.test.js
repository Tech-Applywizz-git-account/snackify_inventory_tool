import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createVendorPlatformService} from '../src/features/vendorPlatform/service.js';
function fixture(){const state={pending:false,completed:false,proof:false,sessions:new Set(['existing-session']),password:'OriginalOwner123!',sent:[],failPassword:false,known:true,eligible:true};
 const user={id:'owner-a',app_metadata:{vendor_platform:true,role:'vendor'}};
 const native={async findByEmail(){return state.known?user:null;},async generateInvitation(){state.proof=true;return{token_hash:'native-recovery-proof'};},async verifyRecovery(token){if(token!=='native-recovery-proof'||!state.proof)throw new Error('Invalid proof');state.proof=false;state.sessions.add('recovery-session');return{user,access_token:'recovery-session'};},async revokeInvitationSession(){state.sessions.clear();},async setPassword(id,password){if(state.failPassword)throw new Error('Provider update failed');state.password=password;},async login(email,password){if(password!==state.password)throw new Error('Invalid');state.sessions.add('new-session');return{user,access_token:'new-session',refresh_token:'new-refresh',session_id:'new-session'};},async revokeLoginSession(token){state.sessions.delete(token);}};
 const repo={async policyEnabled(){return true;},async loginTicket(){return 0;},async admitSession(){},async revokeSession(){},async recoverableOwner(){return state.eligible;},async recoveryPending(){return state.pending;},async beginRecovery(id,operation){if(state.pending)throw Object.assign(new Error('Recovery already pending'),{status:409,code:'RECOVERY_IN_PROGRESS'});state.pending=true;state.operation=operation;},async completeRecovery(id,operation){assert.equal(operation,state.operation);state.pending=false;state.completed=true;},async ownerContext(id,sid){return !state.pending&&state.eligible&&state.sessions.has(sid)?{vendor:{id:'vendor-a'},membership:{role:'owner'}}:null;}};
 const service=createVendorPlatformService({native,repo,sessionGuardEnabled:true,recoveryEnabled:true,appUrl:'http://localhost:5190',sendRecovery:async(email,link)=>state.sent.push({email,link})});return{state,service};}
test('forgot-password responds generically and sends only for eligible active owners',async()=>{const a=fixture();const b=fixture();b.state.known=false;const c=fixture();c.state.eligible=false;
 const expected=await a.service.forgotPassword({email:'OWNER@example.com'});assert.deepEqual(await b.service.forgotPassword({email:'unknown@example.com'}),expected);assert.deepEqual(await c.service.forgotPassword({email:'employee@example.com'}),expected);assert.equal(a.state.sent.length,1);assert.match(a.state.sent[0].link,/vendor\/recover#token_hash=native-recovery-proof/);assert.equal(a.state.sent[0].email,'owner@example.com');assert.equal(b.state.sent.length,0);assert.equal(c.state.sent.length,0);
});
test('native recovery revokes old sessions, changes password and requires fresh login',async()=>{const f=fixture();await f.service.forgotPassword({email:'owner@example.com'});await f.service.resetPassword({token_hash:'native-recovery-proof',password:'ReplacementOwner123!'});assert.equal(f.state.pending,false);assert.equal(f.state.completed,true);assert.equal(f.state.sessions.size,0);
 await assert.rejects(f.service.login({identifier:'owner@example.com',password:'OriginalOwner123!'}),e=>e.status===401);assert.equal((await f.service.login({identifier:'owner@example.com',password:'ReplacementOwner123!'})).access_token,'new-session');
 await assert.rejects(f.service.resetPassword({token_hash:'native-recovery-proof',password:'AnotherOwner123!'}),e=>e.status===400);
});
test('partial provider reset failure remains locked and cannot silently restore access',async()=>{const f=fixture();await f.service.forgotPassword({email:'owner@example.com'});f.state.failPassword=true;
 await assert.rejects(f.service.resetPassword({token_hash:'native-recovery-proof',password:'ReplacementOwner123!'}));assert.equal(f.state.pending,true);assert.equal(f.state.completed,false);
 await assert.rejects(f.service.login({identifier:'owner@example.com',password:'OriginalOwner123!'}),e=>e.status===401);await assert.rejects(f.service.me({id:'owner-a',role:'vendor'},'existing-session'),e=>e.status===403);
 const before=f.state.sent.length;await f.service.forgotPassword({email:'owner@example.com'});assert.equal(f.state.sent.length,before);
});
test('weak password or invalid proof cannot start a recovery lock',async()=>{const f=fixture();await assert.rejects(f.service.resetPassword({token_hash:'native-recovery-proof',password:'short'}),e=>e.status===400);await assert.rejects(f.service.resetPassword({token_hash:'invalid-proof',password:'ReplacementOwner123!'}),e=>e.status===400);assert.equal(f.state.pending,false);});

import {readFile} from 'node:fs/promises';
import {seededOperationsDatabase,OWNER_A,SESSION_A,ADMIN_ID} from './helpers/vendorOperationsFixture.js';
test('prepared recovery SQL blocks sessions until matching completion and retains deactivation',async()=>{
 const {db}=await seededOperationsDatabase();
 try{
  await db.exec(await readFile(new URL('../spikes/vendor-owner-recovery.experimental.sql',import.meta.url),'utf8'));
  assert.ok((await db.query('SELECT vendor_owner_context($1,$2) AS data',[OWNER_A,SESSION_A])).rows[0].data);
  await db.query('SELECT vendor_begin_owner_recovery($1,$2)',[OWNER_A,ADMIN_ID]);
  assert.equal((await db.query('SELECT vendor_owner_context($1,$2) AS data',[OWNER_A,SESSION_A])).rows[0].data,null);
  await assert.rejects(db.query('SELECT vendor_begin_owner_recovery($1,$2)',[OWNER_A,SESSION_A]),/RECOVERY_IN_PROGRESS/);
  await assert.rejects(db.query('SELECT vendor_complete_owner_recovery($1,$2)',[OWNER_A,SESSION_A]),/RECOVERY_CONFLICT/);
  await db.query('UPDATE profiles SET active=false WHERE id=$1',[OWNER_A]);
  await db.query('SELECT vendor_complete_owner_recovery($1,$2)',[OWNER_A,ADMIN_ID]);
  assert.equal((await db.query('SELECT vendor_owner_context($1,$2) AS data',[OWNER_A,SESSION_A])).rows[0].data,null);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM vendor_platform_events WHERE action LIKE 'owner_recovery_%'")).rows[0].n,2);
  await db.exec('SET ROLE authenticated');
  await assert.rejects(db.query('SELECT vendor_complete_owner_recovery($1,$2)',[OWNER_A,ADMIN_ID]),/permission denied/);
 }finally{await db.close();}
});

import {createVendorPlatformRouters} from '../src/features/vendorPlatform/router.js';
import express from 'express';
import http from 'node:http';
test('deployed API rejects recovery routes by default without invoking the provider',async()=>{
 let calls=0;const app=express();app.use(express.json());app.use(createVendorPlatformRouters({forgotPassword(){calls++;},resetPassword(){calls++;}}).auth);
 // Exercise Express without opening a socket.
 for(const path of ['/forgot-password','/reset-password']){
  const req=new http.IncomingMessage({remoteAddress:'127.0.0.1'});req.method='POST';req.url=path;req.headers={'content-type':'application/json'};req.body={};
  const res=new http.ServerResponse(req);let output='';res.write=chunk=>{output+=chunk;return true;};
  await new Promise(resolve=>{res.end=chunk=>{output+=chunk||'';resolve();};app.handle(req,res);});
  assert.equal(res.statusCode,404);assert.equal(JSON.parse(output).code,'FEATURE_DISABLED');
 }
 assert.equal(calls,0);
});
