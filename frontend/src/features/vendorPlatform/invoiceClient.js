export function createInvoiceClient(request){const base='/api/vendor-platform';const get=async path=>(await request(base+path)).data;const post=async(path,body,key)=>(await request(base+path,{body,headers:{'Idempotency-Key':key}})).data;return{
 invoices:month=>get('/invoices?'+new URLSearchParams({month})),invoice:id=>get(`/invoices/${id}`),invoiceCandidates:month=>get('/invoices/candidates?'+new URLSearchParams({month})),
 async uploadInvoice(file,key){const body=new FormData();body.append('file',file);return post('/invoice-files',body,key);},
 submitInvoice:(body,key)=>post('/invoices',body,key),reviewInvoice:(id,body,key)=>post(`/invoices/${id}/review`,body,key),adjustInvoice:(id,body,key)=>post(`/invoices/${id}/adjustments`,body,key),
 downloadInvoiceFile:async id=>(await request(base+`/invoice-files/${id}`,{binary:true})).blob,
};}
