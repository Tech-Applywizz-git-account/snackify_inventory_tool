import {Link,Navigate,useNavigate,useParams} from 'react-router-dom';
import {useAuth} from '../../../hooks/useAuth.js';
import {useVendorIdentity} from '../VendorNavigation.jsx';
import {vendorClient,vendorSignOut} from '../client.js';
import {staffAdmission} from './policy.js';
import {StaffWork} from './StaffWork.jsx';
import {StaffScanner} from './StaffScanner.jsx';
import {Frame} from './Frame.jsx';
export default function StaffWorkspacePage({scanner=false}) {
  const {session,loading}=useAuth(),identity=useVendorIdentity(),navigate=useNavigate(),{serviceId}=useParams();
  async function logout(){await vendorSignOut();navigate('/vendor/login',{replace:true});}
  if(loading)return <p role="status">Restoring Vendor access…</p>;
  if(!session)return <Navigate to="/vendor/login" replace/>;
  const admission=staffAdmission(identity);
  if(admission==='loading'||admission==='signin')return <div className="vendor-v2"><p role={identity?.access_error?'alert':'status'}>{identity?.access_error||'Checking vendor membership…'}</p>{identity?.access_error&&<Link to="/vendor/login">Return to sign in</Link>}</div>;
  if(admission==='password')return <Navigate to="/vendor/change-password" replace/>;
  if(admission!=='allowed'||(scanner&&!identity.meal_scanning_feature_enabled))return <Frame title={admission==='unsupported'?'Vendor staff access required':'Staff work is not enabled'} onLogout={logout}><p>This workspace is for assigned vendor staff.</p></Frame>;
  return <>{scanner?<StaffScanner key={session.access_token+':'+serviceId} client={vendorClient} serviceId={serviceId} onLogout={logout}/>:<StaffWork key={session.access_token} client={vendorClient} onLogout={logout}/>}</>;
}
