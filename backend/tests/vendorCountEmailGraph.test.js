import assert from 'node:assert/strict';
import {test} from 'node:test';
test('Graph count adapter preserves TO/CC, accepts provider success and classifies failure safely',async()=>{
 process.env.MICROSOFT_TENANT_ID='fictional-test-tenant';process.env.MICROSOFT_CLIENT_ID='fictional-client';process.env.MICROSOFT_CLIENT_SECRET='fictional-secret';
 const {prepareVendorMealCountSend}=await import('../src/lib/microsoftGraph.js');const previous=globalThis.fetch;let mode=202;let envelope;
 globalThis.fetch=async(url,options)=>{
  if(String(url).includes('/oauth2/'))return new Response(JSON.stringify({access_token:'fictional-token',expires_in:3600}),{status:200});
  envelope=JSON.parse(options.body);if(mode==='network')throw new Error('Simulated network failure');return new Response(null,{status:mode,headers:{'Retry-After':'120'}});
 };
 try{const send=await prepareVendorMealCountSend(1000);const message={sender:'sender@example.com',to:['ops@example.com'],cc:['cc@example.com'],subject:'Count',html:'<p>2 meals</p>'};
  await send(message);assert.equal(envelope.message.ccRecipients[0].emailAddress.address,'cc@example.com');
  mode=429;await assert.rejects(send(message),e=>e.retryable===true&&e.ambiguous===false&&e.retryAfterSeconds===120);
  mode=503;await assert.rejects(send(message),e=>e.ambiguous===true&&!e.retryable);
  mode='network';await assert.rejects(send(message),e=>e.code==='DELIVERY_UNKNOWN'&&!e.retryable);
 }finally{globalThis.fetch=previous;}
});
