import {useEffect,useRef,useState} from 'react';
import {Link,useSearchParams} from '../Links.jsx';
import {uuid} from '../routes.js';
import {todayIST} from '../policy.js';
import {addDays,validRange,readDailyRange,rangeKey,datePreset,needsAttention} from '../dailyOperationsModel.js';
import {DailyServiceList} from '../DailyServiceList.jsx';
import {dateLabel,timeLabel,mealLabel} from '../dailyOperationsPresentation.js';
import {WeeklyDialog} from '../WeeklyDialog.jsx';
import {CalendarDays,RefreshCw,ChevronDown} from 'lucide-react';
import {VendorFrame} from './Views.jsx';
import {AdminAllocation} from './ServiceViews.jsx';
export function DailyOperationsView({client,onLogout}){
  const [params,setParams]=useSearchParams();
  const urlRange=readDailyRange(params),urlRangeKey=rangeKey(urlRange);
  const [filters,setFilters]=useState(urlRange),[preset,setPreset]=useState(()=>datePreset(urlRange));
  const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [creating,setCreating]=useState(false),[reviewBusy,setReviewBusy]=useState(false);
  const [publicationHelp,setPublicationHelp]=useState(false);
  const generation=useRef(0),command=useRef(false),applied=useRef(urlRange),origin=useRef(null),previousSelection=useRef(null);
  const attentionOnly=params.get('attention')==='1';
  // A result must describe the applied URL, not unfinished form edits or an older request.
  const visibleData=data&&rangeKey(data)===urlRangeKey?data:null;
  const selectedId=params.get('service_id');
  const selection=uuid(selectedId)?visibleData?.services.find(row=>row.service_id===selectedId):null;
  const selectionRef=useRef(null);selectionRef.current=selection;
  const dirty=rangeKey(filters)!==urlRangeKey;
  async function load(range,{keepData=false}={}){
    const g=++generation.current;setBusy(true);setError('');
    if(!keepData)setData(null);
    try{
      const result=await client.dailyOperations(range);
      if(g!==generation.current)return;
      if(rangeKey(result)!==rangeKey(range))throw Error('The returned dates or meal do not match your selection. Refresh to try again.');
      setData(result);
    }catch(e){if(g===generation.current){setError(e.message);setData(null);}}
    finally{if(g===generation.current)setBusy(false);}
  }
  useEffect(()=>{
    applied.current=urlRange;setFilters(urlRange);setPreset(datePreset(urlRange));load(urlRange);
    return ()=>{generation.current++;};
  },[client,urlRangeKey]);
  function restoreList(id){
    requestAnimationFrame(()=>{
      const point=origin.current;
      const fallback=document.querySelector(`[data-daily-service="${id}"] button`)||document.getElementById('daily-results-heading');
      (point?.element?.isConnected?point.element:fallback)?.focus({preventScroll:true});
      if(point)window.scrollTo({top:point.y,behavior:'instant'});
    });
  }
  useEffect(()=>{
    if(!selection&&previousSelection.current)restoreList(previousSelection.current);
    previousSelection.current=selection?.service_id||null;
  },[selection?.service_id]);
  function navigateRange(range,{serviceId,attention=attentionOnly,replace=false}={}){
    const next={from:range.from,to:range.to,shift:range.shift};
    if(attention)next.attention='1';
    if(serviceId)next.service_id=serviceId;
    setParams(next,{replace});
  }
  function apply(range=filters){
    if(!validRange(range)){setError('Choose valid dates in order, covering at most 31 days.');return;}
    if(rangeKey(range)===urlRangeKey){setFilters(range);load(range,{keepData:true});}
    else navigateRange(range);
  }
  function quick(from,to){apply({...filters,from,to});}
  function changePreset(value){
    setPreset(value);
    if(value==='today')quick(todayIST(),todayIST());
    else if(value==='tomorrow')quick(addDays(todayIST(),1),addDays(todayIST(),1));
    else if(value==='yesterday')quick(addDays(todayIST(),-1),addDays(todayIST(),-1));
    else if(value==='past7')quick(addDays(todayIST(),-6),todayIST());
    else if(value==='next7')quick(todayIST(),addDays(todayIST(),6));
  }
  function editFilter(name,value){setFilters(f=>({...f,[name]:value}));setError('');}
  function openReview(row,event){
    origin.current={element:event.currentTarget,y:window.scrollY};
    navigateRange(applied.current,{serviceId:row.service_id});
  }
  function closeReview(){if(!reviewBusy&&!busy){navigateRange(applied.current,{replace:true});setReviewBusy(false);}}
  async function createDraft(row,event){
    if(command.current)return;
    command.current=true;origin.current={element:event.currentTarget,y:window.scrollY};
    const g=++generation.current;setCreating(true);setError('');
    const range=applied.current;
    try{
      const service=await client.materialize({meal_date:row.meal_date,shift:row.shift});
      if(g!==generation.current)return;
      const result=await client.dailyOperations(range);
      if(g!==generation.current)return;
      if(rangeKey(result)!==rangeKey(range))throw Error('The returned service range does not match. Refresh results.');
      setData(result);navigateRange(range,{serviceId:service.id});
    }catch(e){if(g===generation.current){setError(e.message);setData(null);}}
    finally{command.current=false;setCreating(false);}
  }
  const rows=visibleData?.services||[],attention=rows.filter(needsAttention).length;
  const shown=rows.filter(row=>!attentionOnly||needsAttention(row)).sort((a,b)=>Number(needsAttention(b))-Number(needsAttention(a))||a.meal_date.localeCompare(b.meal_date)||a.shift.localeCompare(b.shift));
  return <VendorFrame title="Daily meal operations" admin onLogout={onLogout}>
    <div className="v2-daily-intro"><p className="vp-page-description">Review counts for tomorrow and follow today’s meal services.</p><Link className="vp-text-link" to="/vendor-weekly" preserveContext={false}>Weekly setup →</Link></div>
    <div className="v2-daily-publication">
      <div className="v2-daily-publication-header">
        <div className="v2-daily-publication-title"><CalendarDays size={16} aria-hidden="true"/><span>{visibleData?visibleData.automation?.enabled?'Publication: Manual review + automatic cutoff':'Publication: Manual':busy?'Loading publication status…':'Publication status unavailable'}</span></div>
        <button type="button" className="vp-quiet v2-publication-toggle" aria-expanded={publicationHelp} aria-controls="daily-publication-help" onClick={()=>setPublicationHelp(open=>!open)}>How publication works<ChevronDown size={15} aria-hidden="true"/></button>
      </div>
      {publicationHelp&&<p id="daily-publication-help">{visibleData?.automation?.enabled?'Valid unpublished services release at their configured cutoff. Services with automatic publication disabled stay manual.':'Publication follows the service’s existing configuration. Manual counts are released when an administrator publishes them.'} Publication, vendor acceptance and email sending are tracked separately.</p>}
    </div>
    <form className="vp-card v2-daily-filters" aria-label="Meal service filters" onSubmit={event=>{event.preventDefault();apply();}}>
      <div className="v2-daily-filter-main">
        <div className="v2-daily-presets" aria-label="Quick meal dates">
          <button type="button" className="vp-quiet" disabled={creating} aria-pressed={filters.from===todayIST()&&filters.to===todayIST()} onClick={()=>quick(todayIST(),todayIST())}>Today</button>
          <button type="button" className="vp-quiet" disabled={creating} aria-pressed={filters.from===addDays(todayIST(),1)&&filters.to===addDays(todayIST(),1)} onClick={()=>quick(addDays(todayIST(),1),addDays(todayIST(),1))}>Tomorrow</button>
        </div>
        <label>Date range<span className="v2-daily-select"><select aria-label="Date range" value={preset} disabled={creating} onChange={event=>changePreset(event.target.value)}><option value="today">Today</option><option value="tomorrow">Tomorrow</option><option value="yesterday">Yesterday</option><option value="past7">Past 7 days (including today)</option><option value="next7">Next 7 days (including today)</option><option value="custom">Custom range</option></select><ChevronDown size={16} aria-hidden="true"/></span></label>
        <label>Meal shift<span className="v2-daily-select"><select aria-label="Meal shift" value={filters.shift} disabled={creating} onChange={event=>editFilter('shift',event.target.value)}><option value="all">All meals</option><option value="day">Lunch</option><option value="night">Dinner</option></select><ChevronDown size={16} aria-hidden="true"/></span></label>
        <div className="v2-daily-filter-actions"><button className="vp-primary" disabled={busy||creating}>Apply filters</button><button type="button" className="vp-quiet v2-daily-refresh" aria-label="Refresh results" title="Refresh results" disabled={busy||creating} onClick={()=>load(applied.current,{keepData:true})}><RefreshCw size={18} aria-hidden="true"/></button></div>
      </div>
      {preset==='custom'&&<div className="v2-daily-custom-range"><label>From date<input type="date" required value={filters.from} disabled={creating} onChange={e=>editFilter('from',e.target.value)}/></label><label>Through date<input type="date" required min={filters.from} value={filters.to} disabled={creating} onChange={e=>editFilter('to',e.target.value)}/></label><span>Up to 31 days · IST</span></div>}
      <div className="v2-daily-filter-footer"><label className="vp-checkbox"><input type="checkbox" checked={attentionOnly} disabled={creating} onChange={e=>{
        const next=new URLSearchParams(params);if(e.target.checked)next.set('attention','1');else next.delete('attention');setParams(next,{replace:true});
      }}/>Needs attention only</label>{dirty&&<p role="status">Filters changed. Apply to update results.</p>}</div>
    </form>
    {error&&<div className="vp-error" role="alert">{error}<button type="button" className="vp-quiet" disabled={busy||creating} onClick={()=>load(applied.current)}>Retry results</button></div>}
    {(busy||creating)&&<p role="status" className="vp-muted">{creating?'Loading service counts…':'Loading daily status…'}</p>}
    {visibleData&&<>
      <div className="vp-daily-heading v2-daily-results-heading"><div><h2 id="daily-results-heading" tabIndex={-1}>Meals for {dateLabel(visibleData.from)}{visibleData.to!==visibleData.from?' – '+dateLabel(visibleData.to):''}</h2><p>{mealLabel(visibleData.shift)} · {attentionOnly?`${shown.length} of ${rows.length}`:rows.length} services · {attention} need attention</p></div><span className="v2-daily-updated">Updated {timeLabel(visibleData.refreshed_at)}</span></div>
      {shown.some(row=>!row.published_counts&&row.meal_date>addDays(todayIST(),1))&&<p className="v2-daily-future-note">Future booking counts may be incomplete. Review the final count before publishing.</p>}
      {shown.length?<DailyServiceList rows={shown} singleDay={visibleData.from===visibleData.to} selectedId={selection?.service_id} disabled={busy||creating} onAction={(row,action,event)=>action.kind==='create_draft'?createDraft(row,event):action.kind==='refresh'?load(applied.current):openReview(row,event)}/>:<section className="vp-card v2-daily-empty"><h3>{attentionOnly&&rows.length?'No services need attention':'No meal services in this range'}</h3><p>{attentionOnly&&rows.length?'Clear the attention filter to see all meal services.':'Choose another date or review weekly setup.'}</p>{attentionOnly&&<button type="button" className="vp-quiet" onClick={()=>navigateRange(applied.current,{attention:false,replace:true})}>Show all services</button>}</section>}
    </>}
    {selection?.service&&<WeeklyDialog title="Meal count review" className="v2-service-modal" context={`${dateLabel(selection.meal_date)} · ${mealLabel(selection.shift)} · ${selection.vendor.name||'Vendor'}`} busy={reviewBusy||busy} onClose={closeReview}>
      <section role="region" aria-label="Meal count review">
        <AdminAllocation key={selection.service_id} embedded taskLayout taskResponse={selection.vendor_response} showWeekly={false} client={client} initialService={selection.service} onBusyChange={setReviewBusy} onServiceChanged={async service=>{
          if(selectionRef.current?.service_id===service.id)await load(applied.current,{keepData:true});
        }}/>
      </section>
    </WeeklyDialog>}
  </VendorFrame>;
}
