import {useEffect,useRef,useState} from 'react';
import {Mail,RefreshCw} from 'lucide-react';
const statusLabel={pending:'Pending',processing:'Sending',sent:'Provider accepted',failed:'Failed',obsolete:'Outdated'};
export function CountEmailStatus({client,service,autoLoad=false,showPreviewTools=true,onBusyChange}){
 const [data,setData]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[retry,setRetry]=useState(null),[reason,setReason]=useState('');
 const generation=useRef(0),key=useRef(null);
 useEffect(()=>{generation.current++;setData(null);setRetry(null);setReason('');setError('');setBusy(false);return()=>{generation.current++;};},[service.id,service.current_revision?.id]);
 useEffect(()=>{onBusyChange?.(busy);},[busy,onBusyChange]);
 useEffect(()=>()=>onBusyChange?.(false),[onBusyChange]);
 useEffect(()=>{if(autoLoad)load();},[autoLoad,service.id,service.current_revision?.id]);
 async function load(capture=false){const g=++generation.current;setBusy(true);setError('');try{if(capture)await client.captureCountEmail({meal_date:service.meal_date,shift:service.shift});const result=await client.countEmailStatus(service.id);if(g===generation.current)setData(result);}catch(e){if(g===generation.current){setError(e.message);setData(null);}}finally{if(g===generation.current)setBusy(false);}}
 async function requestRetry(e){e.preventDefault();const g=++generation.current;setBusy(true);setError('');key.current||=crypto.randomUUID();try{await client.reviewCountEmailRetry(service.id,{job_id:retry,reason},key.current);const result=await client.countEmailStatus(service.id);if(g===generation.current){setData(result);setRetry(null);setReason('');key.current=null;}}catch(e){if(g===generation.current)setError(e.message);}finally{if(g===generation.current)setBusy(false);}}
 const currentJobs=data?.jobs?.filter(job=>job.revision_id===service.current_revision?.id)||[];
 const earlierJobs=data?.jobs?.filter(job=>job.revision_id!==service.current_revision?.id)||[];
 return <section className="vp-fulfilment v2-email-status" aria-label="Count email sending" aria-busy={busy}>
  <header className="v2-email-header"><div><h3>Count emails</h3><p>Revision {service.current_revision?.revision_no} · Sending status by recipient group</p></div><button type="button" className="vp-quiet v2-email-refresh" aria-label="Check email status" title="Refresh email status" disabled={busy} onClick={()=>load()}><RefreshCw size={17} aria-hidden="true"/></button></header>
  {showPreviewTools&&client.captureCountEmail&&<button className="vp-quiet" disabled={busy} onClick={()=>load(true)}>Capture local count emails</button>}
  {busy&&<p className="v2-email-loading" role="status">Refreshing email status…</p>}
  {error&&<p role="alert" className="vp-error">{error}</p>}
  {data?.enabled===false&&<p className="v2-email-empty">Count emails are not enabled.</p>}
  {data?.enabled&&<>
   {!currentJobs.length&&<p className="v2-email-empty">No email tasks have been prepared for this revision yet.</p>}
   <ul className="v2-email-tasks" aria-label="Count email tasks">{currentJobs.map(job=><li key={job.id}>
    <div className="v2-email-task-heading"><span className="v2-email-audience"><Mail size={16} aria-hidden="true"/>{job.audience==='owner'?'Vendor owner':'Internal recipients'}</span><span className={'v2-email-badge is-'+job.status}>{statusLabel[job.status]||job.status}</span></div>
    <p className="v2-email-attempts">{job.attempts} / 3 attempts</p>
    {job.status==='failed'&&<p className="v2-email-failure">{job.last_error==='DELIVERY_UNKNOWN'?'Delivery outcome unknown. Verify before retrying.':job.attempts>=3?'Attempt limit reached. Sending stopped.':job.retryable?'Retry scheduled.':'Admin review required.'}</p>}
    {job.status==='failed'&&job.last_error&&<details className="v2-email-error-detail"><summary>Failure details</summary><p>{job.last_error}</p></details>}
    {job.status==='failed'&&!job.retryable&&job.attempts<3&&job.last_error!=='DELIVERY_UNKNOWN'&&client.reviewCountEmailRetry&&<button type="button" className="vp-quiet" disabled={busy} onClick={()=>{setRetry(job.id);setReason('');key.current=null;}}>Review retry</button>}
   </li>)}</ul>
   <p className="v2-email-note">Email failures do not change published meal counts. “Provider accepted” does not confirm inbox delivery.</p>
   <details className="v2-email-policy"><summary>Retry policy</summary><p>At most 3 total attempts. Temporary failures wait before retrying; permanent or uncertain outcomes stop. A reviewed retry does not reset the attempt limit.</p></details>
   {earlierJobs.length>0&&<details className="v2-email-policy"><summary>Earlier revision email history</summary><ul aria-label="Earlier count email tasks">{earlierJobs.map(job=><li key={job.id}>Revision {job.revision_no} · {job.audience==='owner'?'Vendor owner':'Internal recipients'} · {statusLabel[job.status]||job.status} · {job.attempts} attempts</li>)}</ul></details>}
  </>}
  {retry&&<form className="v2-email-retry" onSubmit={requestRetry}><label>Retry reason<input value={reason} required minLength={3} maxLength={500} onChange={e=>{setReason(e.target.value);key.current=null;}}/></label><p className="vp-help">Correct the cause first. This queues a background retry and does not reset the three-attempt limit.</p><div className="vp-actions"><button className="vp-primary" disabled={busy||reason.trim().length<3}>Queue safe retry</button><button type="button" className="vp-quiet" disabled={busy} onClick={()=>setRetry(null)}>Cancel</button></div></form>}
 </section>;
}
