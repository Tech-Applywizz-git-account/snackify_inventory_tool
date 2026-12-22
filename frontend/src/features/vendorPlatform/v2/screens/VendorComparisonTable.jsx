import {useEffect,useRef,useState} from 'react';
import {useSearchParams} from 'react-router-dom';
import {RefreshCw,ChevronDown,ChevronLeft,ChevronRight,CheckCircle2,MinusCircle} from 'lucide-react';
import {Frame} from '../Frame.jsx';
import {Link} from '../Links.jsx';
import {todayIST,validDate} from '../policy.js';
import {uuid} from '../routes.js';
import {dateLabel,mealLabel,timeLabel} from '../dailyOperationsPresentation.js';
import {Warnings} from './ScanComparisonView.jsx';
const choices={veg:'Vegetarian',egg:'Egg',non_veg:'Non-vegetarian'};
const groups={all:'All bookings',one_side:'One side only',office_only:'Office only',vendor_only:'Vendor only',neither:'Neither side',matched:'Both sides'};
function read(params){return {date:validDate(params.get('from'))?params.get('from'):validDate(params.get('date'))?params.get('date'):todayIST(),shift:['day','night'].includes(params.get('shift'))?params.get('shift'):'day',choice:Object.hasOwn(choices,params.get('choice'))?params.get('choice'):'',search:(params.get('search')||'').slice(0,100),group:Object.hasOwn(groups,params.get('group'))?params.get('group'):'all',vendor_id:uuid(params.get('vendor_id'))?params.get('vendor_id'):'',service_id:uuid(params.get('service_id'))?params.get('service_id'):''};}
const scopeKey=q=>[q.date,q.shift,q.choice,q.search,q.service_id,q.vendor_id].join('|');
export function VendorComparisonTable({client,onLogout,side='vendor'}){
 const [params,setParams]=useSearchParams(),applied={...read(params),...(side==='office'?{vendor_id:''}:{})},scope=scopeKey(applied),appliedKey=scope+'|'+applied.group;
 const [draft,setDraft]=useState(applied),[resolved,setResolved]=useState(applied),[data,setData]=useState(null),[busy,setBusy]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState(''),[refresh,setRefresh]=useState(0),[page,setPage]=useState(0),[updated,setUpdated]=useState(null);
 const generation=useRef(0),snapshot=useRef(null),lastKey=useRef(appliedKey),rowsHeading=useRef(null),pageRequested=useRef(false);
 useEffect(()=>{setDraft(applied);},[scope]);
 useEffect(()=>{
  const g=++generation.current;setBusy(true);setError('');setData(null);
  const changed=lastKey.current!==appliedKey;lastKey.current=appliedKey;
  if(changed&&page!==0){snapshot.current=null;setPage(0);return;}
  (async()=>{try{
   let q=applied;
   if(applied.service_id&&!params.get('shift')){
    const options=await client.scanServices({from:applied.date,to:applied.date},side);if(g!==generation.current)return;
    if(options.some(s=>s.meal_date!==applied.date))throw Error('The available services do not match the applied date.');
    const linked=applied.service_id?options.find(s=>s.id===applied.service_id):null;
    if(applied.service_id&&!linked)throw Error('This service is unavailable for this date or your current access.');
    if(linked)q={...q,shift:params.get('shift')?q.shift:linked.shift};
   }
   setResolved(q);setDraft(d=>scopeKey(d)===scopeKey(applied)?{...d,shift:q.shift,vendor_id:q.vendor_id}:d);
   const r=await client.comparisonRoster({date:q.date,shift:q.shift,group:q.group,page,limit:25,...(q.choice?{choice:q.choice}:{}),...(q.search?{search:q.search}:{}),...(q.service_id?{service_id:q.service_id}:{}),...(q.vendor_id?{vendor_id:q.vendor_id}:{}),...(page>0&&snapshot.current?{snapshot_id:snapshot.current}:{})},side);
   if(g!==generation.current)return;if(r.date!==q.date||r.shift!==q.shift)throw Error('The returned comparison does not match the applied date and meal.');
   snapshot.current=r.snapshot_id;setData(r);setUpdated(new Date().toISOString());if(pageRequested.current){pageRequested.current=false;requestAnimationFrame(()=>{rowsHeading.current?.focus({preventScroll:true});rowsHeading.current?.scrollIntoView({block:'start',behavior:'instant'});});}
  }catch(e){if(g!==generation.current)return;if(e.status===409&&e.code==='STALE_VERSION'&&page>0){snapshot.current=null;setPage(0);setNotice('Check-ins changed. The list restarted from the first page.');return;}setError(e.message);setData(null);}
  finally{if(g===generation.current)setBusy(false);}})();
  return()=>{generation.current++;};
 },[client,appliedKey,page,refresh,side]);
 function navigate(q){snapshot.current=null;setPage(0);setNotice('');setParams({from:q.date,to:q.date,shift:q.shift,...(q.choice?{choice:q.choice}:{}),...(q.search?{search:q.search}:{}),...(q.service_id?{service_id:q.service_id}:{}),...(q.vendor_id?{vendor_id:q.vendor_id}:{}),group:q.group});}
 function apply(e){e.preventDefault();if(!validDate(draft.date))return;if(scopeKey(draft)===scopeKey(resolved))reload();else navigate({...draft,group:applied.group});}
 function reload(){snapshot.current=null;setNotice('');if(page!==0)setPage(0);else setRefresh(n=>n+1);}
 function quick(values){navigate({...resolved,...values,service_id:'',...(side==='office'?{vendor_id:''}:{})});}
 const dirty=scopeKey(draft)!==scopeKey(resolved),totals=data?.summary;
 const count=group=>group==='all'?totals?.total:group==='one_side'?(totals?.office_only||0)+(totals?.vendor_only||0):totals?.[group];
 function status(confirmed,label){return <span className={'v2-vendor-confirmation '+(confirmed?'is-confirmed':'is-missing')}><span className="v2-mobile-side">{label}: </span>{confirmed?<CheckCircle2 size={15} aria-hidden="true"/>:<MinusCircle size={15} aria-hidden="true"/>}{confirmed?'Confirmed':'Not recorded'}</span>;}
 return <Frame title="Scan comparison" onLogout={onLogout}>
  <Link className="vp-back" to={(side==='office'?'/vendor-office/scan?':'/vendor/services?')+new URLSearchParams({from:resolved.date,to:resolved.date,date:resolved.date})}>← {side==='office'?'Back to Office meal check-in':'Back to meal services'}</Link>
  <p className="v2-intro">Compare office and vendor check-ins for the same published booking.</p>
  <header className="v2-vendor-comparison-context"><div><h2>{dateLabel(resolved.date)} · {mealLabel(resolved.shift)}</h2><p>{data?.services.length===1?data.services[0].vendor.name:side==='office'?'Assigned meal service':'Your business services'} · IST</p></div><div className="v2-vendor-meal-quick"><button className="vp-quiet" aria-pressed={resolved.date===todayIST()} onClick={()=>quick({date:todayIST()})}>Today</button><div className="v2-daily-presets">{[['day','Lunch'],['night','Dinner']].map(([value,label])=><button key={value} className="vp-quiet" aria-pressed={resolved.shift===value} onClick={()=>quick({shift:value})}>{label}</button>)}</div></div></header>
  <form className="vp-card v2-vendor-comparison-filters" onSubmit={apply}><label>Meal date<input type="date" required value={draft.date} onChange={e=>setDraft(d=>({...d,date:e.target.value,service_id:'',vendor_id:''}))}/></label><label>Meal choice<span className="v2-daily-select"><select aria-label="Meal choice" value={draft.choice} onChange={e=>setDraft(d=>({...d,choice:e.target.value}))}><option value="">All choices</option>{Object.entries(choices).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select><ChevronDown size={16} aria-hidden="true"/></span></label><label>Find employee<input type="search" maxLength={100} placeholder="Name or employee code" value={draft.search} onChange={e=>setDraft(d=>({...d,search:e.target.value}))}/></label><div className="v2-comparison-filter-actions"><button className="vp-primary" disabled={!validDate(draft.date)}>Apply</button><button type="button" className="vp-quiet v2-refresh-icon" title="Refresh comparison" aria-label="Refresh comparison" disabled={busy} onClick={reload}><RefreshCw size={18} aria-hidden="true"/></button></div>{dirty&&<p className="v2-comparison-dirty" role="status">Filters changed. Apply to update results.</p>}</form>
  {notice&&<p role="status" className="vp-help">{notice}</p>}{error&&<p role="alert" className="vp-error">{error} <button className="vp-quiet" onClick={reload}>Retry comparison</button></p>}{busy&&<p role="status">Loading booking comparison…</p>}
  {data&&!busy&&<><section aria-label="Comparison summary"><dl className="v2-vendor-comparison-metrics">{[['office_only','Office only'],['vendor_only','Vendor only'],['neither','Neither side'],['matched','Both sides']].map(([value,label])=><div key={value}><dt>{label}</dt><dd>{totals[value]}</dd></div>)}</dl><p className="v2-comparison-note">Counts follow the applied date, meal choice and employee search. “Neither side” means a published booking with no confirmation on either side.</p><Warnings value={data.provenance_warnings}/></section>
   <section className="vp-card v2-vendor-booking-comparison" aria-label="Booking comparison"><header><h2 ref={rowsHeading} tabIndex={-1}>Booking comparison</h2><span>Updated {timeLabel(updated)}</span></header><div className="v2-vendor-match-filters" role="group" aria-label="Confirmation filters">{Object.entries(groups).map(([value,label])=><button type="button" key={value} aria-label={label} aria-pressed={applied.group===value} onClick={()=>navigate({...resolved,group:value})}>{label}<span>{count(value)}</span></button>)}</div>
    <div className="v2-vendor-comparison-head" aria-hidden="true"><span>Employee / meal choice</span><span>Office check-in</span><span>Vendor check-in</span></div><div className="v2-vendor-comparison-rows">{data.rows.map(r=><article key={r.service_id+':'+r.booking_id}><div><strong>{r.name}</strong><small>{r.employee_code?r.employee_code+' · ':''}{choices[r.choice]||r.choice}{data.services.length>1?' · '+r.vendor_name:''}</small></div>{status(r.office,'Office')}{status(r.vendor,'Vendor')}{r.booking_unavailable&&<p>Booking changed or unavailable. Check-ins shown are recorded evidence, not permission to serve.</p>}</article>)}</div>
    {!data.rows.length&&<p className="v2-comparison-empty">{data.services.length?'No bookings match these filters.':'No published meal services for this date and meal.'}</p>}
    <nav className="v2-roster-pagination" aria-label="Comparison pages"><span className="v2-roster-range">Showing {data.total?page*25+1:0}–{Math.min((page+1)*25,data.total)} of {data.total} bookings</span><div className="v2-roster-page-controls"><button type="button" className="vp-quiet" aria-label="Previous comparison page" disabled={page===0} onClick={()=>{pageRequested.current=true;setPage(p=>p-1);}}><ChevronLeft size={16}/>Previous</button><span className="v2-roster-page-number">Page {page+1} of {Math.max(1,Math.ceil(data.total/25))}</span><button type="button" className="vp-quiet" aria-label="Next comparison page" disabled={(page+1)*25>=data.total} onClick={()=>{pageRequested.current=true;setPage(p=>p+1);}}>Next<ChevronRight size={16}/></button></div></nav>
   </section><p className="v2-comparison-note">Only current published bookings are listed; employees who never booked are not included. Extras have no employee booking tokens. This report is read-only and does not change invoices.</p></>}
 </Frame>;
}
