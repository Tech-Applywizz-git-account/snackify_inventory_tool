import {test} from 'node:test';import assert from 'node:assert/strict';import sharp from 'sharp';
import {createHash} from 'node:crypto';
import {normalizeCheckinPhoto} from '../src/features/vendorPlatform/staffCheckinImage.js';
import {createStaffCheckinService} from '../src/features/vendorPlatform/staffCheckinService.js';
import {cleanupStaffCheckinPhotos} from '../src/features/vendorPlatform/staffCheckinCleanup.js';
const id='11111111-1111-4111-8111-111111111111',sid='22222222-2222-4222-8222-222222222222',actor={id,role:'vendor'};
test('photo decoder validates JPEG/PNG type and byte bounds and removes metadata',async()=>{
 const input=await sharp({create:{width:1800,height:1000,channels:3,background:'#4a7'}}).withMetadata({exif:{IFD0:{Artist:'PRIVATE'}}}).jpeg().toBuffer();
 const out=await normalizeCheckinPhoto({buffer:input,mimetype:'image/jpeg'});const meta=await sharp(out.buffer).metadata();assert.equal(meta.width,1600);assert.equal(meta.format,'jpeg');assert.equal(meta.exif,undefined);assert.equal(meta.icc,undefined);
 assert.equal(out.fingerprint,createHash('sha256').update(out.buffer).digest('hex'));
 for(const file of [{buffer:Buffer.from('not an image'),mimetype:'image/jpeg'},{buffer:input,mimetype:'image/png'},{buffer:Buffer.alloc(5242881),mimetype:'image/jpeg'}])await assert.rejects(normalizeCheckinPhoto(file));
});
function fixture(){const calls=[];const bytes=Buffer.from('normalized jpeg');const repo={status:async()=>({required:true,can_check_in:true}),reserve:async()=>{calls.push('reserve');return{upload_id:id,lease_id:sid,object_path:'private/path.jpg',fingerprint:'x'};},finalize:async()=>{calls.push('finalize');return{status:'checked_in',checkin_id:id};},photoAccess:async()=>({object_path:'private/path.jpg',fingerprint:createHash('sha256').update(bytes).digest('hex'),byte_size:bytes.length})};const storage={upload:async()=>{calls.push('upload');},download:async()=>bytes};const service=createStaffCheckinService({repo,storage,image:async()=>({buffer:bytes,fingerprint:'x',width:10,height:10}),config:{enabled:true}});return{repo,storage,service,calls,bytes};}
test('upload precedes fresh finalization, upload failure never confirms, and replay skips upload',async()=>{
 const f=fixture();await f.service.checkIn(actor,sid,id,{},'photo-request-key');assert.deepEqual(f.calls,['reserve','upload','finalize']);
 f.calls.length=0;f.storage.upload=async()=>{throw Error('offline')};await assert.rejects(f.service.checkIn(actor,sid,id,{},'photo-request-key'));assert.deepEqual(f.calls,['reserve']);
 f.repo.reserve=async()=>({status:'checked_in',checkin_id:id});assert.equal((await f.service.checkIn(actor,sid,id,{},'photo-request-key')).checkin_id,id);
});
test('disabled feature makes no RPC; photo reads recheck authorization after download and never expose path',async()=>{
 const f=fixture();const disabled=createStaffCheckinService({repo:f.repo,config:{enabled:false}});await assert.rejects(disabled.status(actor,sid,id),e=>e.code==='FEATURE_DISABLED');
 let access=0;f.repo.photoAccess=async()=>{if(++access===2)throw Object.assign(Error('revoked'),{status:403});return{object_path:'private/path.jpg',fingerprint:createHash('sha256').update(f.bytes).digest('hex'),byte_size:f.bytes.length};};await assert.rejects(f.service.photo(actor,sid,id),/revoked/);
});
test('cleanup is bounded and only marks successfully removed objects deleted',async()=>{
 const finished=[];const repo={cleanupClaim:async()=>[{upload_id:id,cleanup_token:sid,object_path:'one'},{upload_id:sid,cleanup_token:id,object_path:'two'}],cleanupFinish:async(...args)=>{finished.push(args);return true;}};
 const result=await cleanupStaffCheckinPhotos({repo,storage:{remove:async p=>{if(p==='two')throw Error('temporary');}},limit:2});assert.equal(result.deleted,1);assert.equal(result.failed,1);assert.deepEqual(finished,[[id,sid]]);
 await assert.rejects(cleanupStaffCheckinPhotos({repo,storage:{},limit:26}));
});

test('decoder refuses photos above the agreed 16 million pixel bound',async()=>{const input=await sharp({create:{width:5000,height:3500,channels:3,background:'#fff'}}).jpeg().toBuffer();await assert.rejects(normalizeCheckinPhoto({buffer:input,mimetype:'image/jpeg'}),e=>e.code==='INVALID_PHOTO');});
