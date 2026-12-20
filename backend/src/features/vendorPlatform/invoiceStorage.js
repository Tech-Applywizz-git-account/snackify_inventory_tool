export function createInvoiceStorage(db){const bucket=db.storage.from('vendor-platform-invoices');async function privateBucket(){const{data,error}=await db.storage.getBucket('vendor-platform-invoices');if(error||data?.public!==false)throw new Error('Private invoice bucket is not configured.');}return{
 async upload(path,bytes,mime){await privateBucket();const{error}=await bucket.upload(path,bytes,{contentType:mime,upsert:false,cacheControl:'0'});if(error)throw new Error('Private attachment upload failed.');},
 async download(path){await privateBucket();const{data,error}=await bucket.download(path);if(error||!data)throw new Error('Private attachment unavailable.');return Buffer.from(await data.arrayBuffer());},
};}
