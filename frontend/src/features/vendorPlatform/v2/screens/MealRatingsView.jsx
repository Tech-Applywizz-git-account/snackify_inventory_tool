import {todayIST,validDate} from '../policy.js';
import {useEffect,useRef,useState} from 'react';
import {Star,MessageSquare,Utensils,RefreshCw,ChevronDown} from 'lucide-react';
import {VendorFrame} from './Views.jsx';
import {useVendorIdentity} from '../../VendorNavigation.jsx';
import '../../mealRatings.css';
const dateText=value=>new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeZone:'Asia/Kolkata'}).format(new Date(value));
const timeText=value=>value?new Intl.DateTimeFormat('en-IN',{hour:'numeric',minute:'2-digit',timeZone:'Asia/Kolkata'}).format(new Date(value)):'Time not recorded';
const score=value=>value===null||value===undefined?'—':Number(value).toFixed(1)+' / 5';
const reviewWord=n=>n===1?'review':'reviews';
function initialRange(){const query=new URLSearchParams(window.location.search),raw=query.get('date')||query.get('from'),date=validDate(raw)?raw:todayIST();return {from:date,to:date,meal_type:'all',rating:'all',comments_only:'false',sort:'newest'};}
const yesterday=()=>new Date(Date.parse(todayIST()+'T12:00:00Z')-86400000).toISOString().slice(0,10);
function FeedbackComment({review}){
 const[expanded,setExpanded]=useState(false),[overflow,setOverflow]=useState(false);const text=useRef(null);
 useEffect(()=>{const element=text.current;if(!element)return;const measure=()=>{if(!expanded)setOverflow(element.scrollHeight>element.clientHeight+1);};measure();const observer=typeof ResizeObserver==='function'?new ResizeObserver(measure):null;observer?.observe(element);window.addEventListener('resize',measure);return()=>{observer?.disconnect();window.removeEventListener('resize',measure);};},[review.comment,expanded]);
 if(!review.comment?.trim())return <span className="vp-help">Rating only—no comment</span>;
 return <><p ref={text} id={'comment-'+review.id} className={'vp-feedback-comment'+(expanded?' is-expanded':'')}>{review.comment}</p>{(overflow||expanded)&&<button className="vp-feedback-expand" type="button" aria-expanded={expanded} aria-controls={'comment-'+review.id} onClick={()=>setExpanded(value=>!value)}>{expanded?'Show less':'Read full comment'}</button>}</>;
}
function groupedReviews(reviews){const groups=new Map();for(const r of reviews){const key=JSON.stringify([r.service_id,r.meal_date,r.shift,r.service_start_at,r.service_end_at]);if(!groups.has(key))groups.set(key,{key,service:r,reviews:[]});groups.get(key).reviews.push(r);}return [...groups.values()];}
export function MealRatingsView({client,onLogout}){
 const identity=useVendorIdentity();const identityKey=identity?.external&&identity.membership_role==='owner'?(identity.email||identity.name):null;
 const[draft,setDraft]=useState(initialRange),[applied,setApplied]=useState(initialRange),[pages,setPages]=useState([null]),[reload,setReload]=useState(0),[result,setResult]=useState(null),[error,setError]=useState(null),[busy,setBusy]=useState(false);
 const cursor=pages.at(-1),generation=useRef(0),feedbackTop=useRef(null),fromDate=useRef(null),typing=useRef(false);const queryKey=JSON.stringify([applied,cursor]);const allowed=identityKey&&identity?.meal_ratings_feature_enabled===true;
 useEffect(()=>{
  const mine=++generation.current;setResult(null);setError(null);if(!allowed){setBusy(false);return;}
  setBusy(true);client.mealRatings({...applied,limit:10,...(cursor?{cursor}:{})}).then(data=>{if(generation.current===mine)setResult({data,identityKey,queryKey});}).catch(e=>{if(generation.current===mine)setError({message:e.message,identityKey,queryKey});}).finally(()=>{if(generation.current===mine)setBusy(false);});
  return()=>{generation.current++;};
 },[client,allowed,identityKey,queryKey,reload]);
 const data=allowed&&result?.identityKey===identityKey&&result?.queryKey===queryKey?result.data:null;
 const visibleError=error?.identityKey===identityKey&&error?.queryKey===queryKey?error.message:null;
 function chooseFilters(next){generation.current++;setResult(null);setPages([null]);setDraft({...next});setApplied({...next});setReload(n=>n+1);}
 function chooseDate(date){if(validDate(date))chooseFilters({...applied,from:date,to:date});}
 function apply(event){event.preventDefault();chooseDate(draft.from);}
 const hasMealFilters=applied.meal_type!=='all'||applied.rating!=='all'||applied.comments_only!=='false';
 function clearMealFilters(){chooseFilters({...applied,meal_type:'all',rating:'all',comments_only:'false'});}
 function changePage(next){generation.current++;setResult(null);setPages(next);feedbackTop.current?.focus();}
 const range=data?.page?`Showing ${data.page.from}–${data.page.to} of ${data.page.total} ${reviewWord(data.page.total)}`:'';
 function pagination(position){return data&&data.summary.review_count>0&&<nav className={'vp-feedback-pagination vp-feedback-pagination-'+position} aria-label={'Feedback pages '+position+' list'}><span>{range}</span><div><button className="vp-quiet" disabled={pages.length===1||busy} onClick={()=>changePage(pages.slice(0,-1))}>Previous page</button><button className="vp-primary" disabled={!data.next_cursor||busy} onClick={()=>changePage([...pages,data.next_cursor])}>Next page</button></div></nav>;}
 return <VendorFrame title="Meal feedback" onLogout={onLogout}>
  <p className="vp-page-description">Anonymous ratings and comments for your meals. All times are in IST.</p>
  {!allowed?<p role="alert" className="vp-error">Meal ratings are not available for this account.</p>:<>
   <div className="v2-feedback-filter-panel"><form className="v2-feedback-datebar" onSubmit={apply} aria-label="Meal feedback date">
    <div className="v2-date-shortcuts"><button type="button" aria-pressed={applied.from===todayIST()} onClick={()=>chooseDate(todayIST())}>Today</button><button type="button" aria-pressed={applied.from===yesterday()} onClick={()=>chooseDate(yesterday())}>Yesterday</button></div>
    <label>Meal date<input ref={fromDate} type="date" required value={draft.from} onKeyDown={e=>{if(e.key.length===1||['Backspace','Delete','ArrowUp','ArrowDown'].includes(e.key))typing.current=true;if(e.key==='Enter'){typing.current=false;}}} onChange={e=>{const date=e.target.value;setDraft(v=>({...v,from:date,to:date}));if(!typing.current&&validDate(date))chooseDate(date);}} onBlur={e=>{typing.current=false;if(validDate(e.target.value)&&e.target.value!==applied.from)chooseDate(e.target.value);}}/></label>
    <div className="v2-feedback-fixed-shift"><span>Meal shift</span><div aria-label="Meal shift: Lunch">Lunch</div></div>
    <button type="button" className="vp-quiet" aria-label="Refresh feedback" title="Refresh feedback" disabled={busy} onClick={()=>chooseFilters(applied)}><RefreshCw size={18}/></button>
    <p id="feedback-shift-note">Lunch feedback is currently supported. Dinner feedback is not available yet.</p>
   </form>
   <section className="v2-feedback-review-filters" aria-label="Review filters">
    <label>Meal category<span className="v2-feedback-select"><select aria-label="Meal category" value={applied.meal_type} onChange={e=>chooseFilters({...applied,meal_type:e.target.value})}><option value="all">All categories</option><option value="veg">Vegetarian</option><option value="non_veg">Non-vegetarian</option></select><ChevronDown size={16} aria-hidden="true"/></span></label>
    <label>Rating<span className="v2-feedback-select"><select aria-label="Rating" value={applied.rating} onChange={e=>chooseFilters({...applied,rating:e.target.value})}><option value="all">All ratings</option><option value="low">1–2 stars</option>{[3,4,5].map(n=><option key={n} value={n}>{n} stars</option>)}</select><ChevronDown size={16} aria-hidden="true"/></span></label>
    <label className="v2-feedback-comments"><input type="checkbox" aria-label="Only show reviews with comments" aria-describedby="feedback-comments-hint" checked={applied.comments_only==='true'} onChange={e=>chooseFilters({...applied,comments_only:String(e.target.checked)})}/><span>Only show reviews with comments<small id="feedback-comments-hint">Hide reviews that contain a star rating without written feedback.</small></span></label>
    {hasMealFilters&&<button className="vp-quiet" type="button" onClick={clearMealFilters}>Clear filters</button>}
   </section></div>
   {busy&&<p role="status" className="vp-top-gap">Loading meal feedback…</p>}
   {visibleError&&<div className="vp-card vp-top-gap"><p role="alert" className="vp-error">{visibleError}</p><button className="vp-quiet" onClick={()=>setReload(n=>n+1)}>Retry</button></div>}
   {data&&<>
    {data.simulated&&<p className="vp-rating-demo" role="note">Preview data · Fictional employee reviews</p>}
    {data.summary.review_count>0&&<section className="vp-rating-summary v2-feedback-summary" aria-label="Rating summary">
     <div className="vp-card" aria-label="Average rating"><Star size={22} aria-hidden="true"/><span>Average rating</span><strong>{score(data.summary.average_rating)}</strong><small>Across all {data.summary.review_count} matching {reviewWord(data.summary.review_count)}</small></div>
     <div className="vp-card" aria-label="Review count"><MessageSquare size={22} aria-hidden="true"/><span>Reviews</span><strong>{data.summary.review_count}</strong><small>Reviews matching the selected filters</small></div>
     <div className="vp-card v2-feedback-category-summary"><Utensils size={22} aria-hidden="true"/><span>By meal category</span>{['veg','non_veg'].map(type=>{const entry=data.summary.by_meal_type[type];return <p key={type}><span>{type==='veg'?'Vegetarian':'Non-vegetarian'}</span><strong>{score(entry.average_rating)}</strong><small>{entry.review_count} {reviewWord(entry.review_count)}</small></p>;})}</div>
     <section className="v2-feedback-distribution" aria-label="Rating breakdown"><h2>Rating breakdown</h2><p>Share of matching reviews</p><div className="v2-feedback-bars">{[5,4,3,2,1].map(n=>{const count=data.summary.rating_distribution[n]||0,percent=Math.round(count/data.summary.review_count*100);return <div key={n}><span>{n}<Star size={12} aria-hidden="true"/></span><div className="v2-feedback-bar" role="meter" aria-label={`${n} star reviews`} aria-valuemin={0} aria-valuemax={data.summary.review_count} aria-valuenow={count}><span style={{width:`${count/data.summary.review_count*100}%`}}/></div><strong>{count}</strong><small>{percent}%</small></div>;})}</div></section>
    </section>}
   </>}
   <section className="vp-top-gap" aria-label="Employee meal feedback" aria-busy={busy}>
    {data&&data.summary.review_count>0&&<div className="vp-rating-list-heading"><div><h2 ref={feedbackTop} tabIndex={-1}>Reviews</h2><p className="vp-help">{data.summary.review_count} matching {reviewWord(data.summary.review_count)} · Employee identities are hidden</p></div><label className="v2-feedback-sort">Sort by<span className="v2-feedback-select"><select aria-label="Sort by" value={applied.sort} onChange={e=>chooseFilters({...applied,sort:e.target.value})}><option value="newest">Newest first</option><option value="lowest">Lowest rating first</option><option value="highest">Highest rating first</option></select><ChevronDown size={16} aria-hidden="true"/></span></label></div>}
    {data&&data.summary.review_count===0?<div className="vp-rating-empty" role="status">
     <span className="vp-rating-empty-icon"><MessageSquare size={26} aria-hidden="true"/></span>
     <h3>{hasMealFilters?'No feedback matches these filters':'No feedback received for this meal yet'}</h3>
     <p>{dateText(applied.from+'T12:00:00Z')} · Lunch</p>
     <div className="vp-rating-empty-actions"><button className="vp-quiet" onClick={()=>fromDate.current?.focus()}>Change date</button>{hasMealFilters&&<button className="vp-quiet" onClick={clearMealFilters}>Clear filters</button>}</div>
    </div>:null}
    {data&&data.summary.review_count>0&&!data.reviews.length?<p>No more feedback on this page. Return to the previous page or apply filters again.</p>:null}
    {pagination('above')}
    {data&&groupedReviews(data.reviews).map(group=><section className="vp-feedback-group" key={group.key} aria-label={dateText(group.service.meal_date+'T12:00:00Z')+' Lunch feedback'}>
     <div className="vp-feedback-service"><h3>{dateText(group.service.meal_date+'T12:00:00Z')} · Lunch</h3><span>Service: {timeText(group.service.service_start_at)}–{timeText(group.service.service_end_at)} IST</span></div>
     <table className="vp-feedback-table" aria-label="Individual employee ratings"><thead><tr><th>Employee rating</th><th>Meal choice</th><th>Comment</th></tr></thead><tbody>{group.reviews.map(review=><tr key={review.id}>
      <td><span className="vp-feedback-mobile-label">Employee rating</span><strong className="vp-feedback-score" data-rating={review.rating}><Star size={13} aria-hidden="true"/>{review.rating} / 5</strong></td>
      <td><span className="vp-feedback-mobile-label">Meal choice</span>{review.meal_type==='veg'?'Vegetarian':'Non-vegetarian'}</td>
      <td className="vp-feedback-comment-cell"><FeedbackComment review={review}/></td>
     </tr>)}</tbody></table>
    </section>)}
    {pagination('below')}
    {data&&data.summary.review_count>0&&<p className="vp-help vp-top-gap">Employee identities are hidden; comments may still identify their author.</p>}
   </section>
  </>}
 </VendorFrame>;
}
