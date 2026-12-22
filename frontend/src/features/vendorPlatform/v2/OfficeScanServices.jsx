import {useEffect,useRef,useState} from 'react';
import {useSearchParams} from 'react-router-dom';
import {RefreshCw,ScanLine,ArrowLeftRight,ArrowRight} from 'lucide-react';
import {Link} from './Links.jsx';
import {Frame} from './Frame.jsx';
import {todayIST,validDate} from './policy.js';
import {dateLabel,mealLabel,timeLabel} from './dailyOperationsPresentation.js';
const clock=value=>new Date(value).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit'});
const localDay=value=>new Date(value).toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
export function OfficeScanServices({client,onLogout}){
 const [params,setParams]=useSearchParams();
 const date=validDate(params.get('from'))?params.get('from'):validDate(params.get('date'))?params.get('date'):todayIST();
 const [draft,setDraft]=useState(date),[data,setData]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[records,setRecords]=useState({});
 const generation=useRef(0),typingDate=useRef(false);
 const visible=data?.date===date?data:null;
 async function load(){
  const g=++generation.current;setLoading(true);setError('');setData(null);setRecords({});
  try{const services=await client.scanServices({from:date,to:date},'office');if(g!==generation.current)return;
   if(!Array.isArray(services)||services.some(s=>s.meal_date!==date))throw Error('The returned services do not match this date. Refresh to try again.');
   setData({date,services,updatedAt:new Date().toISOString()});setLoading(false);
   await Promise.all(services.filter(s=>s.scan_ready).map(async s=>{
    try{const result=await client.readScans(s.id,'office');if(g===generation.current)setRecords(r=>({...r,[s.id]:{data:result}}));}
    catch(e){if(g===generation.current)setRecords(r=>({...r,[s.id]:{error:e.message}}));}
   }));
  }catch(e){if(g===generation.current){setError(e.message);setData(null);}}
  finally{if(g===generation.current)setLoading(false);}
 }
 useEffect(()=>{setDraft(date);load();return()=>{generation.current++;};},[client,date]);
 function apply(value,{reload=false}={}){if(!validDate(value)){setError('Choose a complete, valid meal date.');return;}setError('');if(value===date){if(reload)load();}else setParams({date:value,from:value,to:value});}
 return <Frame title="Office meal check-in" onLogout={onLogout}>
  <p className="v2-intro">Choose Lunch or Dinner, then scan employee meal tokens to record office check-ins.</p>
  <section className="v2-office-date-header"><div><h2>Meal check-in · {dateLabel(date)}</h2><p>{date<todayIST()?'Past service date':date===todayIST()?"Today's meal services":'Upcoming service date'} · IST</p></div>
   <form className="v2-office-date-controls" onSubmit={e=>{e.preventDefault();apply(draft);}}>
    <button type="button" className="vp-quiet" aria-pressed={date===todayIST()} onClick={()=>{setDraft(todayIST());apply(todayIST(),{reload:true});}}>Today</button>
    <label>Meal date<input type="date" required value={draft} onPointerDown={()=>{typingDate.current=false;}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();typingDate.current=false;apply(e.currentTarget.value);}else if(e.key!=='Tab')typingDate.current=true;}} onChange={e=>{const value=e.target.value;setDraft(value);if(!typingDate.current&&validDate(value))apply(value);}} onBlur={e=>{typingDate.current=false;if(!e.relatedTarget?.closest('button'))apply(e.target.value);}}/></label>
    <button type="button" className="vp-quiet v2-refresh-icon" aria-label="Refresh check-ins" title="Refresh check-ins" disabled={loading} onClick={()=>{setDraft(date);load();}}><RefreshCw size={18} className={loading?'v2-is-loading':''} aria-hidden="true"/></button>
   </form>
  </section>
  {draft!==date&&<p className="v2-office-filter-note" role="status">{validDate(draft)?'Press Enter or leave the date field to load this day.':'Choose a complete, valid meal date.'}</p>}
  {error&&<div className="vp-error" role="alert">{error} <button className="vp-quiet" onClick={load}>Retry</button></div>}
  {loading&&<p role="status">Loading meals for {dateLabel(date)}…</p>}
  {visible&&<><p className="v2-office-updated">{visible.services.length} {visible.services.length===1?'service':'services'} · Updated {timeLabel(visible.updatedAt)}</p>
   {!visible.services.length?<section className="v2-card v2-office-empty"><ScanLine size={24} aria-hidden="true"/><h3>No published meal services for this date</h3><p>Choose another date or ask an administrator to check the meal setup.</p></section>:<div className="v2-service-grid v2-office-service-grid">{[...visible.services].sort((a,b)=>a.shift===b.shift?0:a.shift==='day'?-1:1).map(s=>{
    const entry=records[s.id],read=entry?.data,now=new Date().getTime(),window=read?.window;
    const closed=window?.closes_at&&now> Date.parse(window.closes_at),early=window?.opens_at&&now<Date.parse(window.opens_at);
    const status=!s.scan_ready?'Setup required':closed?'Scan window closed':early?'Not open yet':window?'Ready to scan':'Scanner available';
    const target='/vendor-office/services/'+s.id+'/scan?'+new URLSearchParams({date,from:date,to:date});
    return <section key={s.id} className="v2-card v2-office-service"><header><h3>{mealLabel(s.shift)}</h3><span className={'v2-stage-badge '+(s.scan_ready&&!closed&&!early?'is-success':'')}>{status}</span></header><p className="v2-office-vendor">{s.vendor.name}</p>
     <p className="v2-office-hours">{s.service_start_at&&s.service_end_at?`${clock(s.service_start_at)} – ${clock(s.service_end_at)}${localDay(s.service_start_at)!==localDay(s.service_end_at)?' (next day)':''} IST`:'Service hours unavailable'}</p>
     <div className="v2-office-counts"><div><span>Office check-ins</span><strong>{read?read.counts.office:'—'}</strong></div><div><span>Published meals</span><strong>{Array.isArray(s.counts)?s.counts.reduce((sum,l)=>sum+l.final_qty,0):'—'}</strong></div></div>
     {s.scan_ready&&!entry&&<p className="vp-help">Loading check-in totals…</p>}{entry?.error&&<p className="vp-help">Check-in totals unavailable. Open the scanner to review access or retry refresh.</p>}
     {!s.scan_ready&&<p className="v2-blocker">An administrator must finish scanner setup for this service.</p>}
     <div className="v2-office-actions">{s.scan_ready&&<Link className={closed||early?'vp-quiet':'v2-primary'} to={target}>{closed||early?'View scanner':'Open scanner'}</Link>}</div>
     <footer className="v2-office-card-footer"><Link className="v2-office-comparison" to={'/vendor-office/scan-comparison?'+new URLSearchParams({from:date,to:date,service_id:s.id})} aria-label="Compare office and vendor scans"><ArrowLeftRight size={17} aria-hidden="true"/><span><strong>Compare scans</strong><small>Office and vendor check-ins</small></span><ArrowRight size={16} aria-hidden="true"/></Link></footer>
    </section>;
   })}</div>}</>}
 </Frame>;
}
