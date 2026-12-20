import {useEffect,useState} from 'react';
import {Link} from './Links.jsx';
import {WeeklyDialog} from './WeeklyDialog.jsx';

export const mealSetupHref=id=>'/vendor-weekly?'+new URLSearchParams({vendor_id:id,setup:'add'});
const weekdays=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const dateLabel=value=>new Date(value+'T12:00:00Z').toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'});
function lifecycle(schedule){
  if(schedule.cancelled_at||['cancelled','ended','history'].includes(schedule.lifecycle))return 'history';
  const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
  if(schedule.effective_to&&schedule.effective_to<today)return 'history';
  return schedule.lifecycle==='upcoming'||schedule.effective_from>today?'upcoming':'current';
}
export function VendorBusinessDetails({vendor,client,onClose}){
  const [schedules,setSchedules]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
  useEffect(()=>{
    let live=true;setLoading(true);setError('');setSchedules([]);
    client.weekly().then(data=>{
      if(live)setSchedules(data.schedules.filter(s=>s.vendor_id===vendor.id&&lifecycle(s)!=='history').sort((a,b)=>a.weekday-b.weekday||a.shift.localeCompare(b.shift)||a.effective_from.localeCompare(b.effective_from)));
    }).catch(e=>{if(live)setError(e.message||'Weekly meals could not be loaded.');}).finally(()=>{if(live)setLoading(false);});
    return ()=>{live=false;};
  },[client,vendor.id,attempt]);
  const owner=vendor.owner;
  const access=owner?.status==='active'?'Active owner':owner?.status==='pending'?'Pending acceptance':owner?'Owner access inactive':'No owner assigned';
  const invitation=owner?.status==='active'||owner?.invitation_status==='accepted'?'Accepted':owner?.invitation_status==='sent'?'Invitation sent':owner?.invitation_status==='delivery_failed'?'Delivery failed':'Not accepted';
  return <WeeklyDialog title="Vendor details" details onClose={onClose}>
    <div className="v2-business-detail-title"><h4>{vendor.name}</h4><span className="vp-badge vp-capitalize">{vendor.status}</span></div>
    <section className="v2-business-details-section" aria-label="Vendor owner"><h4>Owner</h4><p><strong>{owner?.owner_name||'No owner assigned'}</strong>{owner?.email&&<span>{owner.email}</span>}</p></section>
    <dl className="v2-business-access"><div><dt>Owner access</dt><dd>{access}</dd></div><div><dt>Invitation</dt><dd>{invitation}</dd></div></dl>
    <section className="v2-business-details-section" aria-label="Vendor weekly meals"><h4>Weekly meals</h4>
      {loading?<p role="status">Loading weekly meals…</p>:error?<div><p role="alert" className="vp-error">{error}</p><button type="button" className="vp-quiet" onClick={()=>setAttempt(n=>n+1)}>Retry weekly meals</button></div>:schedules.length?<ul className="v2-business-meals">{schedules.map(s=><li key={s.id}><div><strong>{weekdays[s.weekday]} · {s.shift==='night'?'Dinner':'Lunch'}</strong><span>{lifecycle(s)==='upcoming'?'Upcoming':'Current'}</span></div><p>{dateLabel(s.effective_from)}{s.effective_to?' – '+dateLabel(s.effective_to):' · No end date'}</p></li>)}</ul>:<p>No current or upcoming weekly meals. Set up the weekdays and meals this vendor will supply.</p>}
      <p className="vp-help">Pricing and operational times are available in Weekly setup. Published services keep their saved settings.</p>
    </section>
    {vendor.status!=='active'&&<p className="vp-help">This business is inactive. Meal setup is available only for active businesses.</p>}
    <footer className="v2-weekly-dialog-actions"><button type="button" className="vp-quiet" onClick={onClose}>Close</button>{vendor.status==='active'&&<Link className="vp-primary" to={mealSetupHref(vendor.id)}>Set up meals</Link>}</footer>
  </WeeklyDialog>;
}
