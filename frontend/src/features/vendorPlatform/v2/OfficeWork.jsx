import {useEffect,useRef,useState} from 'react';
import {useSearchParams} from 'react-router-dom';
import {RefreshCw,Sun,Moon,ArrowRight} from 'lucide-react';
import {Link} from './Links.jsx';
import {todayIST,validDate} from './policy.js';
import {dateLabel} from './dailyOperationsPresentation.js';
const time=v=>new Date(v).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit'});
export function OfficeWork({client}){
 const [params,setParams]=useSearchParams(),raw=params.get('date')||params.get('from'),date=validDate(raw)?raw:todayIST();
 const [draft,setDraft]=useState(date),[data,setData]=useState(null),[records,setRecords]=useState({}),[error,setError]=useState(''),[loading,setLoading]=useState(true),[refresh,setRefresh]=useState(0);
 const generation=useRef(0);
 useEffect(()=>setDraft(date),[date]);
 useEffect(()=>{const g=++generation.current;setData(null);setRecords({});setError('');setLoading(true);
  client.workspace({date,scope:'day'}).then(async r=>{if(g!==generation.current)return;if(r.role!=='office_boy'||r.date!==date||r.range?.from!==date||r.range?.to!==date)throw Error('The workspace does not match your role or selected date. Refresh to try again.');setData(r);setLoading(false);
   await Promise.all((r.services||[]).filter(s=>s.scan_ready).map(async s=>{try{const read=await client.readScans(s.id,'office');if(g!==generation.current)return;if(read.service.id!==s.id||read.service.meal_date!==date)throw Error('Meal details changed. Refresh this day.');setRecords(v=>({...v,[s.id]:{data:read}}));}catch(e){if(g===generation.current)setRecords(v=>({...v,[s.id]:{error:e.message}}));}}));
  }).catch(e=>{if(g===generation.current){setError(e.message);setData(null);}}).finally(()=>{if(g===generation.current)setLoading(false);});return()=>{generation.current++;};
 },[client,date,refresh]);
 function apply(value){if(validDate(value)){setDraft(value);if(value===date)setRefresh(n=>n+1);else setParams({date:value});}}
 const services=data?.services||[],deliveries=data?.deliveries||[],rows=[...new Map([...services,...deliveries].map(s=>[s.id,{...deliveries.find(d=>d.id===s.id),...services.find(d=>d.id===s.id),id:s.id}])).values()].sort((a,b)=>a.shift===b.shift?0:a.shift==='day'?-1:1);
 return <div className="v2-office-work"><p className="v2-intro">Scan employee meals and follow deliveries for your selected day.</p>
 <div className="v2-staff-work-header"><div><h2>Meals for {dateLabel(date)}</h2><p className="v2-muted">{date===todayIST()?"Today's work":date<todayIST()?'Past service date':'Upcoming service date'} · IST</p></div><form className="v2-staff-work-filters" onSubmit={e=>{e.preventDefault();apply(draft);}}><button type="button" className="vp-quiet" aria-pressed={date===todayIST()} onClick={()=>apply(todayIST())}>Today</button><label>Work date<input type="date" required value={draft} onChange={e=>setDraft(e.target.value)}/></label><button className="vp-primary" disabled={!validDate(draft)||draft===date}>Apply</button><button type="button" className="vp-quiet v2-staff-work-refresh" aria-label="Refresh selected day" title="Refresh selected day" disabled={loading} onClick={()=>setRefresh(n=>n+1)}><RefreshCw size={18} aria-hidden="true"/></button></form></div>
 {draft!==date&&<p role="status" className="v2-muted">Date changed. Apply to load; displayed meals are for {dateLabel(date)}.</p>}
 {loading&&<p role="status">Loading work for {dateLabel(date)}…</p>}{error&&<p role="alert" className="vp-error">{error} <button className="vp-quiet" onClick={()=>setRefresh(n=>n+1)}>Retry</button></p>}
 {data&&<>{rows.length?<div className="v2-service-grid">{rows.map(s=>{const entry=records[s.id],read=entry?.data,summary=read?.booking_summary,early=read&&new Date().getTime()<Date.parse(read.window.opens_at),closed=read&&new Date().getTime()>Date.parse(read.window.closes_at),label=!s.scan_ready?'Setup required':entry?.error?'Access unavailable':!read?'Checking scanner':early?'Not open yet':closed?'Scan window closed':'Ready to scan';const context=new URLSearchParams({date,from:date,to:date});return <section className="v2-card v2-office-work-meal" key={s.id}><header className="v2-staff-meal-heading"><h2>{s.shift==='night'?<Moon size={22}/>:<Sun size={22}/>} {s.shift==='night'?'Dinner':'Lunch'}</h2><span className="v2-badge">{label}</span></header><p>{s.vendor_name||read?.service.vendor.name||'Vendor unavailable'}</p>{read&&<p className="v2-muted">Scan window: {time(read.window.opens_at)} – {time(read.window.closes_at)}{new Date(read.window.opens_at).toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'})!==new Date(read.window.closes_at).toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'})?' (next day)':''} IST</p>}
 <div className="v2-staff-scan-counts"><div><span>Employee bookings</span><strong>{summary?.booked??'—'}</strong></div><div><span>Office check-ins</span><strong>{summary?.checked_in??'—'}</strong></div><div><span>Not yet checked in</span><strong>{summary?.not_checked_in??'—'}</strong></div></div>{summary&&<p className="v2-muted">Published extras: {summary.extras} · No employee tokens</p>}
 {!s.scan_ready&&<p className="v2-blocker">An administrator needs to finish scanner setup.</p>}{entry?.error&&<p role="alert" className="vp-error">Scanner details unavailable. Open Scan meals to review or refresh this day.</p>}
 {s.scan_ready&&<Link className={early||closed?'vp-quiet v2-office-work-view':'v2-primary'} to={'/vendor-office/services/'+s.id+'/scan?'+context}>{early||closed?'View scanner':'Open scanner'} <ArrowRight size={18} aria-hidden="true"/></Link>}
 {s.status&&<div className="v2-office-work-delivery"><span>Delivery: {{delivered:'Confirmed',pending:'Not confirmed',not_delivered:'Issue reported'}[s.status]||s.status}</span><Link to={'/vendor-deliveries?'+context+'&service_id='+s.id}>{s.status==='pending'&&data.delivery_updates_enabled?'Review delivery':'View delivery'} →</Link></div>}
 </section>;})}</div>:<section className="v2-card"><h2>No published meal services</h2><p>Choose another date or ask an administrator to check the meal setup.</p></section>}
 {Object.entries(data.sections||{}).filter(([,s])=>s.state!=='ready').map(([key,s])=><p role="status" className="v2-blocker" key={key}>{s.message}</p>)}
 <Link className="v2-daily-all" to={'/vendor-office/scan?'+new URLSearchParams({date,from:date,to:date})}>Open Scan meals for this date →</Link></>}
 </div>;
}
