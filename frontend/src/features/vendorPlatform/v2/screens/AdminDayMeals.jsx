import {Link} from '../Links.jsx';
const publication={published:'Published',draft:'Draft — not sent',not_created:'Not loaded',unknown:'Unavailable'};
const response={accepted:'Accepted',awaiting:'Awaiting response',pending:'Awaiting response',overdue:'Response overdue',rejected:'Declined',not_published:'Count not sent'};
const preparation={not_started:'Not started',preparing:'Preparing',dispatched:'Dispatched'};
const delivery={delivered:'Delivered',not_delivered:'Delivery issue',pending:'Not confirmed'};
export function AdminDayMeals({daily,dateLabel,href}){
 const rows=daily.services;
 return <section className="v2-admin-day" aria-label={'Meal services for '+dateLabel}>
  <div className="v2-admin-day-intro"><h2>Meal services</h2>{!Array.isArray(rows)?<p>Meal details are unavailable. Open Daily meals to check them.</p>:!rows.length?<p>No meals scheduled for this date.</p>:daily.needs_attention===0?<p className="v2-clear-status">No meal issues for this date.</p>:<p>{daily.needs_attention} meal service{daily.needs_attention===1?' needs':'s need'} attention for this date.</p>}</div>
  {Array.isArray(rows)&&<div className="v2-admin-meal-grid">{rows.map(s=><article className="vp-card v2-admin-meal" key={s.meal_date+':'+s.shift}>
   <div className="v2-admin-meal-title"><h3>{s.shift==='night'?'Dinner':'Lunch'}</h3><span className="v2-badge">{delivery[s.delivery]==='Delivered'?'Delivered':publication[s.publication]||'Check status'}</span></div>
   <p className="v2-meal-supplier">{s.vendor_name||'Vendor not assigned'}</p>
   <dl><div><dt>Published count</dt><dd>{s.count===null||s.count===undefined?'Not sent':s.count+' meals'}</dd></div><div><dt>Vendor response</dt><dd>{response[s.vendor_response]||'Check status'}</dd></div><div><dt>Preparation</dt><dd>{preparation[s.preparation]||'Check status'}</dd></div><div><dt>Delivery</dt><dd>{delivery[s.delivery]||'Check status'}</dd></div></dl>
   {s.issues?.length>0&&<ul className="v2-meal-issues">{s.issues.map(i=><li key={i.code}>{i.message}</li>)}</ul>}
   <Link className="v2-meal-action" to={s.action?.href||href}>{s.action?.label||'View meal service'} →</Link>
  </article>)}</div>}
  <Link className="v2-daily-all" to={href}>Open Daily meals for this date →</Link>
 </section>;
}
