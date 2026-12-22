export function createPaymentClient(request){const base='/api/vendor-platform';const post=async(path,body,key)=>(await request(base+path,{body,headers:{'Idempotency-Key':key}})).data;return{
 recordPayment:(id,body,key)=>post(`/invoices/${id}/payments`,body,key),reversePayment:(id,body,key)=>post(`/payments/${id}/reverse`,body,key),reconcilePayment:(id,body,key)=>post(`/invoices/${id}/payment-reconciliation`,body,key),
 async uploadPaymentProof(id,file,key){const body=new FormData();body.append('file',file);return post(`/invoices/${id}/payment-proofs`,body,key);},
 downloadPaymentProof:async id=>(await request(base+`/payment-proofs/${id}`,{binary:true})).blob,
 paymentStatement:async month=>(await request(base+'/payment-statement?'+new URLSearchParams({month}))).data,
};}
