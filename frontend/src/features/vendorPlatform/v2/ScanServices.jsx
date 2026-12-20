import {useVendorIdentity} from '../VendorNavigation.jsx';
import {OfficeScanServices} from './OfficeScanServices.jsx';
import {useEffect,useState} from 'react';
import {useSearchParams} from 'react-router-dom';
import {Link} from './Links.jsx';
import {Frame} from './Frame.jsx';
import {todayIST,validDate} from './policy.js';
import {DateToolbar} from './TaskTools.jsx';
export function ScanServices(props){return props.side==='office'?<OfficeScanServices {...props}/>:<VendorScanServices {...props}/>;}
function VendorScanServices({client,side='vendor',onLogout}){
 const identity=useVendorIdentity();
 const [params,setParams]=useSearchParams(),date=validDate(params.get('from'))?params.get('from'):validDate(params.get('date'))?params.get('date'):todayIST();
 const [services,setServices]=useState(null),[error,setError]=useState(''),[refresh,setRefresh]=useState(0);
 useEffect(()=>{let live=true;setServices(null);setError('');client.scanServices({from:date,to:date},side).then(r=>{if(live)setServices(r);}).catch(e=>{if(live)setError(e.message);});const focus=()=>setRefresh(n=>n+1);window.addEventListener('focus',focus);return()=>{live=false;window.removeEventListener('focus',focus);};},[client,date,side,refresh]);
 return <Frame title={side==='office'?'Office meal check-in':'Scan vendor meals'} onLogout={onLogout}><p className="v2-intro">Choose your meal service. Each booking has one independent confirmation per side.</p><DateToolbar date={date} onDate={date=>setParams({date,from:date,to:date})} onRefresh={()=>setRefresh(n=>n+1)}/>{error&&<p role="alert" className="vp-error">{error}</p>}{!services&&!error&&<p role="status">Loading available services…</p>}{services?.length===0&&<section className="v2-card"><h2>No available meal services</h2><p>Check the date. A service must be published and available to your role before it appears.</p></section>}<div className="v2-service-grid">{services?.map(s=><section key={s.id} className="v2-card"><span className="v2-badge">{side==='office'?'Office record':'Vendor record'}</span><h2>{s.shift==='night'?'Dinner':'Lunch'} · {s.meal_date}</h2><p>{s.vendor.name} · revision {s.revision_no}</p>{s.scan_ready?<Link className="v2-primary" to={(side==='office'?'/vendor-office':'/vendor')+'/services/'+s.id+'/scan?date='+date+'&from='+date+'&to='+date}>Open scanner →</Link>:<p>Scanning needs administrator review and an approved time window.</p>}{identity?.membership_role!=='staff'&&<Link to={(side==='office'?'/vendor-office':'/vendor')+'/scan-comparison?from='+date+'&to='+date+'&service_id='+s.id}>Compare office and vendor scans</Link>}</section>)}</div></Frame>;
}
