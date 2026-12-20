import {useEffect,useRef,useState} from 'react';
import {useSearchParams} from 'react-router-dom';
import {RefreshCw,ChevronDown,ArrowLeftRight} from 'lucide-react';
import {Link} from '../Links.jsx';
import {Frame} from '../Frame.jsx';
import {uuid} from '../routes.js';
import {todayIST,validDate} from '../policy.js';
import {dateLabel,mealLabel,timeLabel} from '../dailyOperationsPresentation.js';
import {Warnings} from './ScanComparisonView.jsx';
const groups={office_only:'Office only',vendor_only:'Vendor only',matched:'Both sides confirmed'};
const choices={veg:'Vegetarian',egg:'Egg',non_veg:'Non-vegetarian'};
function filters(params){return {date:validDate(params.get('from'))?params.get('from'):validDate(params.get('date'))?params.get('date'):todayIST(),shift:['day','night'].includes(params.get('shift'))?params.get('shift'):'',choice:['veg','egg','non_veg'].includes(params.get('choice'))?params.get('choice'):'',service_id:uuid(params.get('service_id'))?params.get('service_id'):''};}
const key=q=>[q.date,q.shift,q.choice,q.service_id].join(':');
export function DailyScanComparison({client,onLogout}){
 const [params,setParams]=useSearchParams(),query=filters(params),queryKey=key(query);
 const [draft,setDraft]=useState(query),[resolved,setResolved]=useState(query),[options,setOptions]=useState([]),[report,setReport]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[refresh,setRefresh]=useState(0),[updated,setUpdated]=useState(null);
 const [selection,setSelection]=useState(null),[detail,setDetail]=useState(null),[detailBusy,setDetailBusy]=useState(false),[detailError,setDetailError]=useState('');
 const epoch=useRef(0),detailEpoch=useRef(0);
 function clearDetail(){detailEpoch.current++;setSelection(null);setDetail(null);setDetailError('');setDetailBusy(false);}
 const apiQuery=q=>({from:q.date,to:q.date,...(q.shift?{shift:q.shift}:{}),...(q.choice?{choice:q.choice}:{}),...(q.service_id?{service_id:q.service_id}:{})});
 useEffect(()=>{setDraft(query);},[queryKey]);
 useEffect(()=>{
  const g=++epoch.current;setResolved(query);setBusy(true);setError('');setReport(null);setOptions([]);clearDetail();
  (async()=>{try{
   const services=await client.scanServices({from:query.date,to:query.date},'office');if(g!==epoch.current)return;
   if(!Array.isArray(services)||services.some(s=>s.meal_date!==query.date))throw Error('The returned services do not match the applied date. Refresh to try again.');
   setOptions(services);const linked=query.service_id?services.find(s=>s.id===query.service_id):null;
   if(query.service_id&&!linked)throw Error('This service is unavailable for the selected date or your current access.');
   if(linked&&query.shift&&query.shift!==linked.shift)throw Error('The service and meal shift do not match. Choose the meal again.');
   const q={...query,shift:linked?.shift||query.shift};setResolved(q);setDraft(d=>key(d)===key(query)?q:d);
   if(!q.shift)return;
   const r=await client.scanReport(apiQuery(q),'office');if(g!==epoch.current)return;
   if(r.services.some(s=>s.meal_date!==q.date||s.shift!==q.shift||(q.service_id&&s.id!==q.service_id)))throw Error('The comparison does not match the applied service. Refresh to try again.');
   setReport(r);setUpdated(new Date().toISOString());if(r.services.length===1){const service=r.services[0];setSelection({service,bucket:service.totals.office_only?'office_only':service.totals.vendor_only?'vendor_only':'matched'});}
  }catch(e){if(g===epoch.current){setReport(null);setError(e.message);clearDetail();}}
  finally{if(g===epoch.current)setBusy(false);}})();
  return()=>{epoch.current++;detailEpoch.current++;};
 },[client,queryKey,refresh]);
 useEffect(()=>{
  if(!selection)return;const g=++detailEpoch.current;setDetail(null);setDetailError('');setDetailBusy(true);
  client.scanUnmatched(selection.service.id,{side:selection.bucket,...(resolved.choice?{choice:resolved.choice}:{})},'office').then(r=>{if(g===detailEpoch.current)setDetail(r);}).catch(e=>{if(g!==detailEpoch.current)return;setDetailError(e.message);if([401,403,404].includes(e.status)){epoch.current++;setReport(null);setOptions([]);setError(e.message);}}).finally(()=>{if(g===detailEpoch.current)setDetailBusy(false);});
  return()=>{detailEpoch.current++;};
 },[client,selection]);
 function change(name,value){setDraft(d=>({...d,[name]:value,...(['date','shift'].includes(name)?{service_id:''}:{})}));}
 function apply(e){e.preventDefault();if(!validDate(draft.date)||!draft.shift){setError('Choose a valid date and Lunch or Dinner.');return;}const q={from:draft.date,to:draft.date,shift:draft.shift,...(draft.choice?{choice:draft.choice}:{}),...(draft.service_id?{service_id:draft.service_id}:{})};if(key(draft)===key(resolved))setRefresh(n=>n+1);else setParams(q);}
 async function moreDetails(){
  if(detailBusy||!detail?.next_cursor)return;const g=++detailEpoch.current;setDetailBusy(true);setDetailError('');
  try{const r=await client.scanUnmatched(selection.service.id,{side:selection.bucket,cursor:detail.next_cursor,...(resolved.choice?{choice:resolved.choice}:{})},'office');if(g!==detailEpoch.current)return;
   if(r.snapshot_id!==detail.snapshot_id){setSelection(s=>({...s}));return;}setDetail(d=>({...r,rows:[...d.rows,...r.rows]}));
  }catch(e){if(g!==detailEpoch.current)return;if(e.code==='INVALID_INPUT'&&/restart pagination/i.test(e.message)){setSelection(s=>({...s}));return;}setDetail(null);setDetailError(e.message);if([401,403,404].includes(e.status)){epoch.current++;setReport(null);setOptions([]);setError(e.message);}}
  finally{if(g===detailEpoch.current)setDetailBusy(false);}
 }
 async function moreServices(){
  if(busy||!report?.next_cursor)return;const g=++epoch.current;setBusy(true);setError('');clearDetail();
  try{const r=await client.scanReport({...apiQuery(resolved),cursor:report.next_cursor},'office');if(g!==epoch.current)return;if(r.snapshot_id!==report.snapshot_id){setRefresh(n=>n+1);return;}setReport(p=>({...r,services:[...p.services,...r.services]}));}
  catch(e){if(g!==epoch.current)return;if(e.code==='INVALID_INPUT'&&/restart pagination/i.test(e.message)){setRefresh(n=>n+1);return;}setReport(null);setError(e.message);}
  finally{if(g===epoch.current)setBusy(false);}
 }
 const dirty=key(draft)!==key(resolved),back='/vendor-office/scan?'+new URLSearchParams({date:resolved.date,from:resolved.date,to:resolved.date});
 const available=options.filter(s=>s.shift===draft.shift),totals=report?.totals;
 return <Frame title="Scan comparison" onLogout={onLogout}>
  <Link className="vp-back" to={back}>← Back to Office meal check-in</Link><p className="v2-intro">Find bookings confirmed by one side and check which bookings both sides confirmed.</p>
  <div className="v2-comparison-context"><h2>{dateLabel(resolved.date)}{resolved.shift?' · '+mealLabel(resolved.shift):''}</h2><p>{resolved.service_id?options.find(s=>s.id===resolved.service_id)?.vendor.name:'Office and vendor check-ins'} · IST</p></div>
  <form className="vp-card v2-comparison-filters" onSubmit={apply}>
   <label>Meal date<input type="date" required value={draft.date} onChange={e=>change('date',e.target.value)}/></label>
   <label>Meal shift<span className="v2-daily-select"><select aria-label="Meal shift" required value={draft.shift} onChange={e=>change('shift',e.target.value)}><option value="">Choose meal</option><option value="day">Lunch</option><option value="night">Dinner</option></select><ChevronDown size={16} aria-hidden="true"/></span></label>
   <label>Meal choice<span className="v2-daily-select"><select aria-label="Meal choice" value={draft.choice} onChange={e=>change('choice',e.target.value)}><option value="">All choices</option>{Object.entries(choices).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select><ChevronDown size={16} aria-hidden="true"/></span></label>
   <div className="v2-comparison-filter-actions"><button className="vp-primary" disabled={!validDate(draft.date)||!draft.shift}>Apply</button><button type="button" className="vp-quiet v2-refresh-icon" aria-label="Refresh comparison" title="Refresh comparison" disabled={busy} onClick={()=>setRefresh(n=>n+1)}><RefreshCw size={18} aria-hidden="true"/></button></div>
   {available.length>1&&draft.date===resolved.date&&<label className="v2-comparison-service-filter">Vendor service<span className="v2-daily-select"><select value={draft.service_id} onChange={e=>change('service_id',e.target.value)}><option value="">All services for this meal</option>{available.map(s=><option value={s.id} key={s.id}>{s.vendor.name}</option>)}</select><ChevronDown size={16} aria-hidden="true"/></span></label>}
   {dirty&&<p className="v2-comparison-dirty" role="status">Filters changed. Apply to update comparison.</p>}
  </form>
  {error&&<p role="alert" className="vp-error">{error}</p>}{busy&&<p role="status">Loading comparison…</p>}
  {!busy&&!resolved.shift&&!error&&<section className="v2-card v2-comparison-empty"><ArrowLeftRight size={24} aria-hidden="true"/><p>Choose Lunch or Dinner, then apply to view the comparison.</p></section>}
  {report&&!busy&&<>
   <section aria-label="Comparison summary" className="v2-comparison-summary"><header><h2>Booking confirmations</h2><span>Updated {timeLabel(updated)}</span></header><p>Each group compares the same booking and meal choice—not just the difference between totals.</p>
    <dl className="v2-comparison-metrics">{[['office_only','Office only'],['vendor_only','Vendor only'],['matched','Both sides confirmed']].map(([value,label])=><div key={value}><dt>{label}</dt><dd>{totals[value]}</dd></div>)}</dl>
    <div className="v2-comparison-published"><span><strong>{totals.published_booked}</strong> booked meals</span><span><strong>{totals.extras}</strong> extras</span><span><strong>{totals.published}</strong> published meals</span></div>
    <p className="v2-comparison-note">Extras have no employee booking tokens. Published quantities determine billing; scanning does not change invoice amounts.</p><p className="v2-comparison-note">Bookings confirmed by neither side are not included in this report.</p><Warnings value={report.provenance_warnings}/>
   </section>
   <section className="v2-comparison-services" aria-label="Service comparisons">{report.services.map(s=><article className="v2-card v2-comparison-service" key={s.id}><header><div><h3>{s.vendor.name}</h3><p>{mealLabel(s.shift)} · Revision {s.revision_no} · Office {s.totals.office} / Vendor {s.totals.vendor}</p></div><Link className="vp-quiet" to={'/vendor-office/services/'+s.id+'/scan?'+new URLSearchParams({date:s.meal_date,from:s.meal_date,to:s.meal_date})}>Open scanner</Link></header><div className="v2-comparison-groups" role="group" aria-label={'Record groups for '+s.vendor.name}>{Object.entries(groups).map(([bucket,label])=><button type="button" key={bucket} aria-pressed={selection?.service.id===s.id&&selection.bucket===bucket} onClick={()=>setSelection({service:s,bucket})}>{label}<strong>{s.totals[bucket]}</strong></button>)}</div></article>)}
    {!report.services.length&&<section className="v2-card"><h3>No published services for this selection</h3><p>Choose another date or meal.</p></section>}{report.next_cursor&&<button className="vp-quiet" onClick={moreServices} disabled={busy}>Load more services</button>}
   </section>
  </>}
  {selection&&report&&!busy&&<section className="v2-card v2-comparison-records" aria-label="Selected meal records"><header><div><h2>{groups[selection.bucket]}</h2><p>{selection.service.vendor.name} · {dateLabel(resolved.date)} · {mealLabel(resolved.shift)}</p></div></header>
   {detailBusy&&<p role="status">Loading meal records…</p>}{detailError&&<p role="alert" className="vp-error">{detailError} <button className="vp-quiet" onClick={()=>setSelection(s=>({...s}))}>Retry records</button></p>}
   {detail&&<><p className="v2-comparison-note">{detail.total} {detail.total===1?'record':'records'} in this group · {detail.rows.length} loaded</p><Warnings value={detail.provenance_warnings}/><div className="v2-comparison-record-head" aria-hidden="true"><span>Employee</span><span>Meal choice</span><span>Booking reference</span></div><div className="v2-comparison-record-list">{detail.rows.map(r=><article key={r.booking_id+':'+r.choice}><div><strong>{r.name}</strong>{r.employee_code&&<small>{r.employee_code}</small>}</div><span>{choices[r.choice]||r.choice}</span><code>{r.booking_id}</code>{(r.revision_excluded||r.booking_unavailable)&&<p>{r.revision_excluded?'Excluded from the latest published roster; retained as scan evidence. ':''}{r.booking_unavailable?'Current booking unavailable or changed.':''}</p>}</article>)}</div>{!detail.rows.length&&<p className="v2-comparison-empty">No active records in this group.</p>}{detail.next_cursor&&<button className="vp-quiet" disabled={detailBusy} onClick={moreDetails}>Load more meal records</button>}</>}
  </section>}
 </Frame>;
}
