import {useRef,useState} from 'react';
import {Link,useLocation} from 'react-router-dom';
import {useVendorIdentity} from '../VendorNavigation.jsx';
import {selectedDate,workHref} from './policy.js';
import {roleHome} from './routes.js';
import {Header} from './Header.jsx';
import '../vendor.css';
import './v2.css';
export function Frame({children,title,onLogout,backHref,backLabel='Back'}) {
 const identity=useVendorIdentity(),location=useLocation();
 const [busy,setBusy]=useState(false),[error,setError]=useState('');const pending=useRef(false);
 const staff=identity?.external&&identity.membership_role==='staff';
 const home=staff?workHref(selectedDate(location.search)):roleHome(identity);
 async function logout(){if(pending.current)return;pending.current=true;setBusy(true);setError('');try{await onLogout();}catch(e){setError(e.message);}finally{pending.current=false;setBusy(false);}}
 return <div className="vp vendor-v2"><Header identity={identity} home={home} onLogout={onLogout?logout:undefined} busy={busy}/><main className="v2-main">{backHref&&!['/','/dashboard','/vendor','/vendors'].includes(backHref)&&backHref!==location.pathname&&<Link className="vp-back" to={backHref}>{backLabel}</Link>}<h1>{title}</h1>{error&&<p className="vp-error" role="alert">{error}</p>}{children}</main></div>;
}
