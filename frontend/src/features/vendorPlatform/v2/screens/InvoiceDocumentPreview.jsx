import {useEffect,useState} from 'react';
import {WeeklyDialog} from '../WeeklyDialog.jsx';
export function InvoiceDocumentPreview({client,fileId,number,onClose,onError}){
 const [document,setDocument]=useState(null),[error,setError]=useState('');
 useEffect(()=>{let live=true,url;client.downloadInvoiceFile(fileId).then(blob=>{if(!live)return;if(!['application/pdf','image/jpeg','image/png'].includes(blob.type))throw Error('This file cannot be previewed. Use Download to open it on your device.');url=URL.createObjectURL(blob);setDocument({url,type:blob.type});}).catch(e=>{if(live){setError(e.message);if([401,403,404].includes(e.status))onError(e);}});return()=>{live=false;if(url)URL.revokeObjectURL(url);};},[client,fileId]);
 return <WeeklyDialog title="Invoice document" context={number} className="v2-invoice-preview" onClose={onClose}>{error?<p role="alert" className="vp-error">{error}</p>:!document?<p role="status">Loading invoice document…</p>:<>{document.type==='application/pdf'?<iframe title="Invoice PDF preview" src={document.url+'#toolbar=0&navpanes=0&view=FitH'}/>:<img alt={'Invoice '+number} src={document.url}/>}</>}<footer><span>Original invoice attachment</span>{document&&<a className="vp-quiet" href={document.url} download={'invoice-'+number+(document.type==='application/pdf'?'.pdf':document.type==='image/png'?'.png':'.jpg')}>Download</a>}</footer></WeeklyDialog>;
}
