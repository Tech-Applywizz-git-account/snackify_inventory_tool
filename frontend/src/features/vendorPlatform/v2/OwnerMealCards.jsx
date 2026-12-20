import {useEffect,useState} from 'react';
import {Sun,Moon,ArrowRight,CalendarDays} from 'lucide-react';
import {Link} from './Links.jsx';
import {useVendorIdentity} from '../VendorNavigation.jsx';
const choice={veg:'Vegetarian',egg:'Egg',non_veg:'Non-vegetarian'};
const responses={awaiting:'Awaiting your response',pending:'Awaiting your response',accepted:'Accepted',rejected:'Declined'};
const stages={not_started:'Not started',preparing:'Preparing',dispatched:'Dispatched'};
export function OwnerMealCards({data,client}){
 const identity=useVendorIdentity();
 const [windows,setWindows]=useState({}),[now,setNow]=useState(Date.now());
 useEffect(()=>{let live=true;setWindows({});for(const s of data.services.filter(s=>s.scan_ready&&s.response==='accepted'&&s.preparation==='dispatched'))client.readScans(s.id,'vendor').then(r=>{if(live&&r.service.id===s.id&&r.service.meal_date===data.date)setWindows(v=>({...v,[s.id]:r.window}));}).catch(()=>{});const timer=setInterval(()=>setNow(Date.now()),30000);return()=>{live=false;clearInterval(timer);};},[data,client]);
 return <section aria-label="Your meal services"><div className="v2-service-grid">{[...data.services].sort((a,b)=>a.shift===b.shift?0:a.shift==='day'?-1:1).map(s=>{
 const window=windows[s.id],scanOpen=window&&now>=Date.parse(window.opens_at)&&now<=Date.parse(window.closes_at);
 const review=['awaiting','pending'].includes(s.response),prepare=s.response==='accepted'&&s.preparation==='not_started',dispatch=s.response==='accepted'&&s.preparation==='preparing',enabled=data.sections?.fulfilment?.state==='ready';
 const action=review?'Review count':enabled&&prepare?'Start preparing':enabled&&dispatch?'Mark dispatched':'View service';
 const href='/vendor/services?'+new URLSearchParams({date:data.date,from:data.date,to:data.date,service_id:s.id});
 const lines=s.counts,totals=lines?.reduce((n,c)=>({booked:n.booked+c.booked_qty,extras:n.extras+c.extra_qty,total:n.total+c.final_qty}),{booked:0,extras:0,total:0});
 return <article className="v2-card v2-owner-work-meal" key={s.id}><header className="v2-staff-meal-heading"><h2>{s.shift==='night'?<Moon size={22} aria-hidden="true"/>:<Sun size={22} aria-hidden="true"/>}{s.shift==='night'?'Dinner':'Lunch'}</h2><span className="v2-badge">{s.delivery==='delivered'?'Delivered':s.delivery==='not_delivered'?'Not delivered':responses[s.response]||'Check service'}</span></header><p className="v2-muted">{s.vendor_name||'Your business'} · Revision {s.revision_no||'—'}</p><div className="v2-owner-order-total"><span>Published order</span><strong>{totals?.total??s.count} <small>meals</small></strong><p>{totals?`${totals.booked} employee bookings + ${totals.extras} extras`:'Open the service for the booking and extras breakdown.'}</p></div>
 {lines&&<dl className="v2-owner-order-categories">{lines.map(c=><div key={c.choice}><dt>{choice[c.choice]||c.choice}</dt><dd><strong>{c.final_qty}</strong><span>{c.booked_qty} booked + {c.extra_qty} extras</span></dd></div>)}</dl>}
 <p className="v2-owner-preparation">{s.delivery==='delivered'?'Delivery':'Preparation'} <strong>{s.delivery==='delivered'?'Delivered':s.response==='accepted'?(stages[s.preparation]||'Check service'):s.response==='rejected'?'Not accepted':'Awaiting acceptance'}</strong></p>
 {s.response==='rejected'&&<p className="v2-blocker">You declined this count. Open the service to review its status.</p>}
 <Link className={action==='View service'?'vp-quiet v2-office-work-view':'v2-primary'} to={href}>{action}<ArrowRight size={18} aria-hidden="true"/></Link>
 {s.scan_ready&&s.response==='accepted'&&s.preparation==='dispatched'&&<Link className="v2-owner-scan-link" to={'/vendor/services/'+s.id+'/scan?'+new URLSearchParams({date:data.date,from:data.date,to:data.date})}><span>{scanOpen?'Scan employee meals':'View scanner'}</span><ArrowRight size={18} aria-hidden="true"/></Link>}
 {identity?.meal_ratings_feature_enabled&&s.shift==='day'&&s.delivery==='delivered'&&<Link className="v2-owner-feedback-link" to={'/vendor/meal-ratings?'+new URLSearchParams({from:data.date,to:data.date})}>View feedback<ArrowRight size={18} aria-hidden="true"/></Link>}
 </article>;
 })}</div>{!data.services.length&&<section className="v2-card v2-owner-empty"><span className="v2-owner-empty-icon"><CalendarDays size={23} aria-hidden="true"/></span><div><h2>No published meals for this date</h2><p>Meal counts will appear here once the company publishes them. You can check another date above.</p></div></section>}</section>;
}
