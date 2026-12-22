import {Link,useSearchParams} from '../Links.jsx';
import {useVendorIdentity} from '../../VendorNavigation.jsx';
import {uuid} from '../routes.js';
import {readDeliveryFilters,deliveryFilterKey,deliveryPreset,monthRange,validRange,addDays,todayIST} from '../deliveryFilters.js';
import {dateLabel,mealLabel,timeLabel} from '../dailyOperationsPresentation.js';
import {WeeklyDialog} from '../WeeklyDialog.jsx';
import {RefreshCw,ChevronDown,Truck} from 'lucide-react';
import {useEffect,useRef,useState} from 'react';
import {VendorFrame} from './Views.jsx';
const labels={pending:'Pending confirmation',delivered:'Delivered',not_delivered:'Not delivered'};
const instant=value=>new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})+' IST';
export function DeliveryHistory({delivery,compact=false}){
 if(!delivery)return null;
 if(compact)return <section className="v2-delivery-record" aria-label="Delivery confirmation">{delivery.earnings_hold&&<p className="vp-error">Earnings on hold: service recorded as not delivered.</p>}<h4>Delivery record</h4>{delivery.events.length?<ol aria-label="Delivery history">{[...delivery.events].reverse().map(event=><li key={event.id}><div className="v2-delivery-record-title"><strong>{event.event_no>1?'Correction · ':''}{labels[event.result]}</strong><time dateTime={event.occurred_at}>{instant(event.occurred_at)}</time></div>{event.reason&&<p className="v2-delivery-record-note">{event.reason}</p>}<p className="v2-delivery-record-meta">Recorded by {{office_boy:'Office staff',facility_manager:'Facility manager',admin:'Company admin',leadership:'Leadership'}[event.actor_role]||event.actor_role.replaceAll('_',' ')} · Revision {event.revision_no}</p></li>)}</ol>:<p className="v2-muted">No delivery result has been recorded yet.</p>}</section>;

 return <section className="vp-fulfilment" aria-label="Delivery confirmation">
  <h3>Delivery confirmation</h3><p>Operations result: <strong>{labels[delivery.status]}</strong></p>
  {delivery.earnings_hold&&<p className="vp-error">Earnings on hold: service recorded as not delivered.</p>}
  {delivery.events.length>0&&<ol aria-label="Delivery history">{delivery.events.map(event=><li key={event.id}>
   <strong>{event.event_no>1?'Correction: ':''}{labels[event.result]}</strong> · <time dateTime={event.occurred_at}>{instant(event.occurred_at)}</time>
   <p>{event.reason}</p><p className="vp-help">Recorded by {event.actor_role.replaceAll('_',' ')} · Count revision {event.revision_no}</p>
  </li>)}</ol>}
  <p className="vp-help">Operations confirmation is separate from owner dispatch. Financial reconciliation is handled separately.</p>
 </section>;
}
export function OperationsDeliveries({client,onLogout,backHref='/'}){
 const identity=useVendorIdentity(),[params,setParams]=useSearchParams();
 const applied=readDeliveryFilters(params),rangeKey=applied.from+':'+applied.to;
 const [draft,setDraft]=useState(applied),[preset,setPreset]=useState(()=>deliveryPreset(applied)),[month,setMonth]=useState(applied.from.slice(0,7));
 const [data,setData]=useState(null),[loading,setLoading]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [mode,setMode]=useState('view'),[reason,setReason]=useState(''),[result,setResult]=useState('');
 const generation=useRef(0),keys=useRef(new Map()),command=useRef(false),origin=useRef(null),openMode=useRef(null),previous=useRef(null),snapshot=useRef(null);
 const visible=data?.rangeKey===rangeKey?data:null;
 const selected=uuid(params.get('service_id'))?visible?.services.find(s=>s.id===params.get('service_id')):null;
 const status=selected?.delivery?.status||'pending';
 const dirty=deliveryFilterKey(draft)!==deliveryFilterKey(applied)||(preset==='month'&&!monthRange(month));
 async function load(range={from:applied.from,to:applied.to}){
  const g=++generation.current;setLoading(true);setError('');
  try{
   const fresh=await client.deliveries({from:range.from,to:range.to});
   if(g!==generation.current)return null;
   if(fresh.services.some(s=>s.meal_date<range.from||s.meal_date>range.to))throw Error('The returned services do not match the selected dates. Refresh to try again.');
   setData({...fresh,rangeKey:range.from+':'+range.to,updatedAt:new Date().toISOString()});return fresh;
  }catch(e){if(g===generation.current){setData(null);setError(e.message);}return null;}
  finally{if(g===generation.current)setLoading(false);}
 }
 useEffect(()=>{setDraft(applied);},[deliveryFilterKey(applied)]);
 useEffect(()=>{setDraft(applied);setPreset(deliveryPreset(applied));setMonth(applied.from.slice(0,7));load(applied);return()=>{generation.current++;};},[client,rangeKey]);
 function restore(id){requestAnimationFrame(()=>{
  const point=origin.current,target=point?.element?.isConnected?point.element:document.querySelector(`[data-delivery-id="${id}"] button`)||document.getElementById('delivery-results-heading');
  target?.focus({preventScroll:true});if(point)window.scrollTo({top:point.y,behavior:'instant'});
 });}
 useEffect(()=>{
  if(selected?.id!==previous.current){
   if(!selected&&previous.current)restore(previous.current);
   if(selected){const next=openMode.current||'view';setMode(next);snapshot.current=selected;setResult('');setReason('');setNotice('');openMode.current=null;}
   previous.current=selected?.id||null;
  }
 },[selected?.id]);
 useEffect(()=>{if(selected)requestAnimationFrame(()=>{const dialog=document.querySelector('.v2-delivery-modal');dialog?.querySelector('h3')?.focus({preventScroll:true});if(dialog)dialog.scrollTop=0;});},[mode]);
 function navigate(filters,{serviceId,replace=false}={}){setParams({from:filters.from,to:filters.to,shift:filters.shift,result:filters.result,...(serviceId?{service_id:serviceId}:{})},{replace});}
 function apply(filters=draft){
  if(preset==='month'&&filters===draft&&!monthRange(month)){setError('Choose a valid month.');return;}
  if(!validRange(filters)){setError('Choose dates in order, covering at most 31 days.');return;}
  setNotice('');setError('');
  if(deliveryFilterKey(filters)===deliveryFilterKey(applied))load(applied);
  else navigate(filters);
 }
 function quick(from,to){apply({...draft,from,to});}
 function changePreset(value){setPreset(value);if(value==='yesterday')quick(addDays(todayIST(),-1),addDays(todayIST(),-1));else if(value==='past7')quick(addDays(todayIST(),-6),todayIST());else if(value==='month'){const value=draft.from.slice(0,7);setMonth(value);setDraft(f=>({...f,...monthRange(value)}));}}
 function open(service,event,next='view'){origin.current={element:event.currentTarget,y:window.scrollY};openMode.current=next;navigate(applied,{serviceId:service.id});}
 function close(){if(saving)return;navigate(applied,{replace:true});setMode('view');setResult('');setReason('');}
 function begin(next){snapshot.current=selected;setMode(next);setResult('');setReason('');setError('');setNotice('');}
 async function submit(event){
  event.preventDefault();if(command.current||!selected||!result||((mode==='correct'||result==='not_delivered')&&reason.trim().length<3))return;
  const current=snapshot.current;if(!current||current.id!==selected.id)return;
  command.current=true;setSaving(true);setError('');setNotice('');
  const body={revision_id:current.current_revision.id,expected_version:current.version,result,reason:mode==='confirm'&&result==='delivered'?'Delivery confirmed':reason.trim()};
  const signature=JSON.stringify([current.id,body]);if(!keys.current.has(signature))keys.current.set(signature,crypto.randomUUID());
  try{
   await client.confirmDelivery(current.id,body,keys.current.get(signature));
   setMode('view');setReason('');setResult('');setNotice('Delivery result recorded.');
   const fresh=await load(applied);if(!fresh)setError('Delivery result was saved, but the list could not refresh. Refresh results before recording another change.');
  }catch(e){setError(e.message);if(e.status===409){await load(applied);setError('This service changed. Review the current result before trying again.');setMode('view');setReason('');setResult('');keys.current.clear();}}
  finally{command.current=false;setSaving(false);}
 }
 const mealRows=(visible?.services||[]).filter(s=>applied.shift==='all'||s.shift===applied.shift);
 const rows=mealRows.filter(s=>applied.result==='all'||(s.delivery?.status||'pending')===applied.result).sort((a,b)=>a.meal_date.localeCompare(b.meal_date)||(a.shift===b.shift?0:a.shift==='day'?-1:1));
 const groups=rows.reduce((map,s)=>map.set(s.meal_date,[...(map.get(s.meal_date)||[]),s]),new Map());
 const editing=mode==='confirm'||mode==='correct';
 const mayEdit=visible?.delivery_enabled&&(status==='pending'||visible.can_correct);
 function row(service){const state=service.delivery?.status||'pending';return <article key={service.id} className="vp-card v2-delivery-card" data-delivery-id={service.id}><header><h3>{mealLabel(service.shift)}</h3><span className={'v2-stage-badge '+(state==='delivered'?'is-success':state==='not_delivered'?'is-danger':'')}>{labels[state]}</span></header><p>{service.vendor_name}</p><span className="v2-delivery-revision">Published count · Revision {service.current_revision.revision_no}</span><div className="v2-meal-actions">{state==='pending'&&visible.delivery_enabled&&<button type="button" className="vp-quiet" disabled={saving} onClick={e=>open(service,e,'confirm')}>Confirm delivery</button>}<button type="button" className="vp-quiet" onClick={e=>open(service,e)}>View details</button></div></article>;}
 return <VendorFrame operations title="Vendor deliveries" onLogout={onLogout} backHref={backHref}>
  <p className="vp-page-description">Confirm whether each meal service arrived. Published quantities and individual meal scans are recorded separately.</p>
  <form className="vp-card v2-daily-filters" aria-label="Delivery filters" onSubmit={e=>{e.preventDefault();apply();}}>
   <div className="v2-daily-filter-main v2-delivery-filter-main"><div className="v2-daily-presets"><button type="button" className="vp-quiet" aria-pressed={draft.from===todayIST()&&draft.to===todayIST()} disabled={saving} onClick={()=>quick(todayIST(),todayIST())}>Today</button><button type="button" className="vp-quiet" aria-pressed={draft.from===addDays(todayIST(),-1)&&draft.to===draft.from} disabled={saving} onClick={()=>quick(addDays(todayIST(),-1),addDays(todayIST(),-1))}>Yesterday</button></div>
    <label>Delivery dates<span className="v2-daily-select"><select aria-label="Delivery dates" value={preset} disabled={saving} onChange={e=>changePreset(e.target.value)}><option value="current" disabled>Today</option><option value="yesterday">Yesterday</option><option value="past7">Past 7 days</option><option value="month">Choose month</option><option value="custom">Custom range</option></select><ChevronDown size={16} aria-hidden="true"/></span></label>
    <label>Meal shift<span className="v2-daily-select"><select aria-label="Meal shift" value={draft.shift} onChange={e=>setDraft(f=>({...f,shift:e.target.value}))}><option value="all">All meals</option><option value="day">Lunch</option><option value="night">Dinner</option></select><ChevronDown size={16} aria-hidden="true"/></span></label>
    <label>Delivery status<span className="v2-daily-select"><select aria-label="Delivery status" value={draft.result} onChange={e=>setDraft(f=>({...f,result:e.target.value}))}><option value="all">All results</option><option value="pending">Awaiting confirmation</option><option value="delivered">Delivered</option><option value="not_delivered">Not delivered</option></select><ChevronDown size={16} aria-hidden="true"/></span></label>
    <div className="v2-daily-filter-actions"><button className="vp-primary" disabled={loading||saving}>Apply filters</button><button type="button" className="vp-quiet v2-daily-refresh" title="Refresh deliveries" aria-label="Refresh deliveries" disabled={loading||saving} onClick={()=>load(applied)}><RefreshCw size={18} aria-hidden="true"/></button></div>
   </div>
   {preset==='month'&&<div className="v2-daily-custom-range"><label>Delivery month<input type="month" aria-label="Delivery month" required value={month} onChange={e=>{setMonth(e.target.value);const range=monthRange(e.target.value);if(range)setDraft(f=>({...f,...range}));}}/></label></div>}
   {preset==='custom'&&<div className="v2-daily-custom-range"><label>From date<input type="date" required value={draft.from} onChange={e=>setDraft(f=>({...f,from:e.target.value}))}/></label><label>Through date<input type="date" required min={draft.from} value={draft.to} onChange={e=>setDraft(f=>({...f,to:e.target.value}))}/></label><span>Up to 31 days · IST</span></div>}
   {dirty&&<div className="v2-daily-filter-footer"><p role="status">Filters changed. Apply to update results.</p></div>}
  </form>
  {error&&!selected&&<p role="alert" className="vp-error">{error}</p>}{notice&&!selected&&<p role="status" className="vp-success">{notice}</p>}{loading&&!selected&&<p role="status">Loading deliveries…</p>}
  {visible&&<><div className="vp-daily-heading v2-daily-results-heading"><div><h2 id="delivery-results-heading" tabIndex={-1}>Deliveries for {dateLabel(applied.from)}{applied.to!==applied.from?' – '+dateLabel(applied.to):''}</h2><p>{rows.length} of {mealRows.length} services · {mealRows.filter(s=>!s.delivery||s.delivery.status==='pending').length} awaiting confirmation</p></div><span className="v2-daily-updated">Updated {timeLabel(visible.updatedAt)}</span></div>
   {!visible.delivery_enabled&&<p className="v2-delivery-disabled">Delivery updates are not enabled. Existing results remain available for review.</p>}
   {rows.length?(applied.from===applied.to?<section className="v2-delivery-cards" aria-label="Daily deliveries">{rows.map(row)}</section>:<section className="v2-delivery-range" aria-label="Deliveries by date">{[...groups].map(([day,services])=><section className="vp-card v2-delivery-date-group" key={day}><h3>{dateLabel(day)}</h3>{services.map(row)}</section>)}</section>):<section className="vp-card v2-daily-empty"><Truck size={24} aria-hidden="true"/><h3>No deliveries match these filters</h3><p>Only published meal services appear here. Choose another date or result filter.</p></section>}
  </>}
  {selected&&<WeeklyDialog title={mode==='confirm'?'Confirm delivery':mode==='correct'?'Correct delivery result':'Delivery details'} className="v2-delivery-modal" context={`${dateLabel(selected.meal_date)} · ${mealLabel(selected.shift)} · ${selected.vendor_name}`} busy={saving} onClose={close}>
   {error&&<p className="vp-error" role="alert">{error}</p>}{notice&&<p className="vp-success" role="status">{notice}</p>}
   <div className="v2-delivery-result"><span className={"v2-stage-badge "+(status==='delivered'?'is-success':status==='not_delivered'?'is-danger':'')}>{labels[status]}</span><span>Count revision {selected.current_revision.revision_no}</span></div>
   {editing&&mayEdit?<form onSubmit={submit} className="v2-delivery-form"><fieldset disabled={saving}><legend>Delivery result</legend><div className="v2-delivery-options">{['delivered','not_delivered'].filter(value=>status==='pending'||value!==status).map(value=><label key={value}><input type="radio" name="delivery-result" required value={value} checked={result===value} onChange={()=>setResult(value)}/>{labels[value]}</label>)}</div></fieldset>{(mode==='correct'||result==='not_delivered')&&<label>{mode==='correct'?'Reason for correction':'Delivery note'}<textarea required minLength={3} maxLength={500} disabled={saving} value={reason} onChange={e=>setReason(e.target.value)}/></label>}<p className="vp-help">{mode==='correct'?'The previous result remains in history. This records a new correction.':result==='not_delivered'?'Add a note explaining why the meal service was not delivered.':'Confirm receipt of the whole meal service.'}</p><div className="vp-actions"><button type="button" className="vp-quiet" disabled={saving} onClick={()=>{setMode('view');setReason('');setResult('');}}>Cancel</button><button className="vp-primary" disabled={saving||!result||((mode==='correct'||result==='not_delivered')&&reason.trim().length<3)}>{saving?'Recording…':mode==='correct'?'Record correction':'Submit'}</button></div></form>:<>
    {!visible.delivery_enabled&&<p className="vp-help">Delivery updates are not enabled.</p>}<DeliveryHistory delivery={selected.delivery} compact/>
    <div className="v2-delivery-detail-actions">{visible.delivery_enabled&&(status==='pending'?<button type="button" className="vp-primary" disabled={saving||loading} onClick={()=>begin('confirm')}>Confirm delivery</button>:visible.can_correct?<button type="button" className="vp-quiet" disabled={saving||loading} onClick={()=>begin('correct')}>Correct result</button>:<p className="vp-help">Contact an administrator if this result needs a correction.</p>)}{['admin','leadership','office_boy'].includes(identity?.role)&&<Link className="vp-quiet" to={'/vendor-office/services/'+selected.id+'/scan?'+new URLSearchParams({date:selected.meal_date,from:selected.meal_date,to:selected.meal_date})}>Open office scanner</Link>}</div>
   </>}
  </WeeklyDialog>}
 </VendorFrame>;
}
