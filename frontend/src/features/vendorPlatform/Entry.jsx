import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth.js';
import { vendorSignOut } from './client.js';
import { VendorFrame } from './Views.jsx';

export function AccessChooser() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function enter(path) {
    setBusy(true); setError('');
    try { await vendorSignOut(); navigate(path, {replace:true}); }
    catch (e) { setError(e.message); setBusy(false); }
  }
  return <VendorFrame title="Welcome to Snackify" entry>
    <p>Choose how you access Snackify.</p>
    {error && <p role="alert">{error}</p>}
    <div className="vp-dashboard-grid">
      <section className="vp-card"><h2>Employee access</h2><p>Use your existing employee account.</p><button className="vp-primary" disabled={busy} onClick={()=>enter('/login')}>Continue as employee</button></section>
      <section className="vp-card"><h2>Vendor access</h2><p>Manage your invited business with your vendor account.</p><button className="vp-primary" disabled={busy} onClick={()=>enter('/vendor/login')}>Continue as vendor</button></section>
    </div>
    {busy && <p role="status">Signing out of the current session…</p>}
  </VendorFrame>;
}
export function AppEntry({employeeHome}) {
  const {session,loading}=useAuth();
  if(loading) return <p role="status">Restoring your session…</p>;
  if(!session) return <AccessChooser/>;
  if(session.user.app_metadata?.vendor_platform===true) return <Navigate to="/vendor" replace/>;
  return employeeHome;
}

export function VendorRecovery({client,reset=false}) {
  const [token]=useState(()=>{
    const proof=new URLSearchParams(window.location.hash.slice(1)).get('token_hash');
    if(reset && window.location.hash) window.history.replaceState(null,'',window.location.pathname+window.location.search);
    return proof;
  });
  const [email,setEmail]=useState(''); const [password,setPassword]=useState('');
  const [confirmation,setConfirmation]=useState(''); const [busy,setBusy]=useState(false);
  const [done,setDone]=useState(false); const [error,setError]=useState('');
  async function submit(e){e.preventDefault();if(busy)return;setError('');
    if(reset && password!==confirmation){setError('Passwords do not match.');return;}
    setBusy(true);
    try{if(reset)await client.resetPassword(token,password);else await client.forgotPassword(email);setDone(true);}
    catch(e){setError(e.message);}finally{setBusy(false);setPassword('');setConfirmation('');}
  }
  return <VendorFrame title={reset?'Reset owner password':'Recover owner access'}>
    <Link to="/vendor/login" className="vp-back">Back to Vendor sign in</Link>
    <section className="vp-card">
      {error && <p role="alert">{error}</p>}
      {done?<p role="status">{reset?'Your password has been changed. Sign in again with your new password.':'If this email belongs to an active owner, a recovery link will be sent. Contact your administrator if you need help.'}</p>:
       reset&&!token?<p role="alert">This recovery link is missing or expired. Request a new link.</p>:
       <form onSubmit={submit}>
        {reset?<><label>New password<input required type="password" minLength={12} maxLength={128} autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)}/></label><label>Confirm password<input required type="password" minLength={12} maxLength={128} autoComplete="new-password" value={confirmation} onChange={e=>setConfirmation(e.target.value)}/></label><p>Use at least 12 characters. All existing sessions will be signed out.</p></>:
        <label>Email<input required type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)}/></label>}
        <button className="vp-primary" disabled={busy}>{busy?'Please wait…':reset?'Change password':'Send recovery link'}</button>
       </form>}
    </section>
  </VendorFrame>;
}

export function EmployeeEntry({children}) {
 const {session,loading}=useAuth(); const [error,setError]=useState('');
 const external=session?.user?.app_metadata?.vendor_platform===true;
 useEffect(()=>{if(!loading && external)vendorSignOut().catch(e=>setError(e.message));},[loading,external]);
 if(error) return <VendorFrame title="Switch to Employee access"><p role="alert">{error}</p></VendorFrame>;
 if(loading||external)return <p role="status">Opening Employee access…</p>;
 return children;
}
