import {Sun,Moon,TriangleAlert} from 'lucide-react';
import {Link} from './Links.jsx';
import {dateLabel,timeLabel,mealLabel,stateLabel} from './dailyOperationsPresentation.js';
import {sumCounts,countsDiffer,needsAttention} from './dailyOperationsModel.js';
const choiceLabel={veg:'Vegetarian',non_veg:'Non-vegetarian',egg:'Egg'};
const tone=state=>['failed','rejected','not_delivered'].includes(state)?'is-danger':['overdue','needs_attention'].includes(state)?'is-warning':['accepted','delivered','sent','published'].includes(state)?'is-success':'';
function Status({value}){return <span className={'v2-daily-state '+tone(value)}>{stateLabel(value)}</span>;}
function Counts({row}){
 const lines=row.published_counts||row.current_counts;
 return <div className="v2-meal-count">{lines?<><strong>{sumCounts(lines,'final_qty')}<span> meals</span></strong><p>{sumCounts(lines,'booked_qty')} booked + {sumCounts(lines,'extra_qty')} extras</p><span className="v2-meal-count-caption">{row.published_counts?'Released to vendor':'Not published'}</span></>:<p>Count not available</p>}{lines&&<ul className="v2-meal-category-list" aria-label={row.published_counts?'Released meal categories':'Current meal categories'}>{lines.map(line=><li key={line.choice}><div><span>{choiceLabel[line.choice]||line.choice}</span><strong>{line.final_qty} <span>meals</span></strong></div><small>{line.booked_qty} booked + {line.extra_qty} extras</small></li>)}</ul>}{countsDiffer(row)&&<span className="v2-daily-count-change">Current: {sumCounts(row.current_counts,'booked_qty')} booked + {sumCounts(row.current_counts,'extra_qty')} extras. Differs from released count.</span>}</div>;
}
function Issues({row}){
 return row.issues.length>0?<details className={'v2-meal-issues '+(needsAttention(row)?'needs-attention':'')}><summary><TriangleAlert size={13} aria-hidden="true"/>{row.issues.length} {needsAttention(row)?'issue':'notice'}{row.issues.length===1?'':'s'}</summary><ul>{row.issues.map(issue=><li key={issue.code}>{issue.message}</li>)}</ul></details>:null;
}
function Actions({row,disabled,onAction}){
 return <div className="v2-meal-actions">{row.allowed_actions.map(action=>action.href?<Link key={action.kind} to={action.href} preserveContext={!action.href.includes('vendor-weekly')} className="vp-quiet">{action.label}</Link>:<button type="button" className="vp-quiet" key={action.kind} disabled={disabled} onClick={event=>onAction(row,action,event)}>{action.label}</button>)}{row.service_id&&row.delivery==='not_delivered'&&<Link to={'/vendor-deliveries?'+new URLSearchParams({from:row.meal_date,to:row.meal_date,service_id:row.service_id})} className="vp-quiet">Review delivery</Link>}</div>;
}
function Response({row}){
 return <><Status value={row.vendor_response}/>{row.response_due_at&&row.publication.state==='published'&&<span className="v2-meal-due">Due {timeLabel(row.response_due_at)}</span>}{row.response_reason&&<p className="v2-meal-reason">{row.response_reason}</p>}</>;
}
function Timing({row}){
 return row.release?.enabled?<details className="v2-daily-release-detail"><summary>Publication timing</summary><p>{stateLabel(row.release.state)}{row.release.automatic_at?' · Cutoff '+timeLabel(row.release.automatic_at):''}{row.release.method?' · Published '+stateLabel(row.release.method).toLowerCase():''}{row.release.reason?' · '+row.release.reason:''}</p></details>:null;
}
const ordered=rows=>[...rows].sort((a,b)=>a.shift===b.shift?0:a.shift==='day'?-1:1);
export function DailyServiceList({rows,singleDay,selectedId,disabled,onAction}){
 if(singleDay)return <section className="v2-meal-cards" aria-label="Daily meal services">{ordered(rows).map(row=>{
  const Icon=row.shift==='day'?Sun:Moon;
  return <article key={row.meal_date+row.shift} className={'vp-card v2-meal-card '+(selectedId&&selectedId===row.service_id?'is-selected':'')} aria-label={mealLabel(row.shift)+' meal service'} data-daily-service={row.service_id||''}>
    <header><div className="v2-meal-card-title"><span className={'v2-meal-icon '+row.shift}><Icon size={19} aria-hidden="true"/></span><h3>{mealLabel(row.shift)}</h3></div><Status value={row.publication.state}/></header>
    <p className="v2-meal-supplier">{row.vendor.name||'Vendor not configured'}{row.publication.revision_no&&<span>Revision {row.publication.revision_no}</span>}</p>
    <Counts row={row}/>
    <dl className="v2-meal-status-grid"><div className="v2-meal-response"><dt>Vendor response</dt><dd><Response row={row}/></dd></div><div><dt>Preparation</dt><dd><Status value={row.preparation}/></dd></div><div><dt>Delivery</dt><dd><Status value={row.delivery}/></dd></div><div><dt>Email</dt><dd><Status value={row.email.state}/></dd></div></dl>
    <Issues row={row}/><Timing row={row}/><footer><Actions row={row} disabled={disabled} onAction={onAction}/></footer>
  </article>;
 })}</section>;
 const groups=Map.groupBy?Map.groupBy(rows,row=>row.meal_date):rows.reduce((map,row)=>map.set(row.meal_date,[...(map.get(row.meal_date)||[]),row]),new Map());
 return <section className="v2-meal-range" aria-label="Meal services by date">{[...groups.keys()].sort().map(date=><section key={date} className="vp-card v2-meal-day-group" aria-label={'Meals for '+dateLabel(date)}><header><h3>{dateLabel(date)}</h3><span>{groups.get(date).length} services</span></header>{ordered(groups.get(date)).map(row=><article className="v2-meal-compact-row" key={row.meal_date+row.shift} aria-label={mealLabel(row.shift)+' meal service'} data-daily-service={row.service_id||''}>
  <div className="v2-meal-row-identity"><strong>{mealLabel(row.shift)}</strong><span>{row.vendor.name||'Vendor not configured'}</span><span className="v2-meal-row-publication">{stateLabel(row.publication.state)}{row.publication.revision_no?' · Revision '+row.publication.revision_no:''}</span><Issues row={row}/></div>
  <Counts row={row}/><div className="v2-meal-row-progress"><Response row={row}/><div className="v2-meal-progress-secondary"><span>Preparation: {stateLabel(row.preparation)}</span><span>Delivery: {stateLabel(row.delivery)}</span><span>Email: {stateLabel(row.email.state)}</span></div><Timing row={row}/></div><Actions row={row} disabled={disabled} onAction={onAction}/>
 </article>)}</section>)}</section>;
}
