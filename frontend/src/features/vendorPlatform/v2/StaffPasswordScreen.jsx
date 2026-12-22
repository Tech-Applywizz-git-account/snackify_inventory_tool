import {useEffect,useRef,useState} from 'react';
import {Navigate} from 'react-router-dom';
import {Eye,EyeOff,KeyRound,Check,ShieldCheck} from 'lucide-react';
import {Frame} from './Frame.jsx';
import {Link} from './Links.jsx';
export function StaffPasswordScreen({client,onLogout}){
 const [context,setContext]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[busy,setBusy]=useState(false),[done,setDone]=useState(false),[retry,setRetry]=useState(0);
 const [values,setValues]=useState({current:'',password:'',confirm:''}),[shown,setShown]=useState({});
 const [confirmTouched,setConfirmTouched]=useState(false),[currentError,setCurrentError]=useState('');
 const mismatch=confirmTouched&&!!values.confirm&&values.password!==values.confirm;
 const key=useRef(crypto.randomUUID()),pending=useRef(false),live=useRef(true);
 useEffect(()=>{live.current=true;setLoading(true);setError('');let active=true;client.me().then(c=>{if(active)setContext(c);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;live.current=false;};},[client,retry]);
 const minimum=context?.password_policy?.min_length||12,required=context?.access_scope!=='full';
 const rules=[[values.password.length>=minimum,`At least ${minimum} characters`],[/[A-Z]/.test(values.password)&&/[a-z]/.test(values.password),'Uppercase and lowercase letters'],[/[0-9]/.test(values.password),'At least one number'],[!!values.password&&values.password!==values.current,'Different from your current password']];
 async function submit(e){e.preventDefault();if(pending.current||done)return;setError('');setCurrentError('');if(values.password!==values.confirm){setConfirmTouched(true);return;}if(!rules.every(([ok])=>ok)){setError('Choose a password that meets all requirements.');return;}pending.current=true;setBusy(true);
  try{await client.changeStaffPassword({current_password:values.current,new_password:values.password},key.current);if(!live.current)return;setDone(true);setValues({current:'',password:'',confirm:''});setShown({});await onLogout();}
  catch(e){if(live.current){if(e.message==='Current password could not be verified.'){setCurrentError('Current password could not be verified. Check it and try again.');requestAnimationFrame(()=>document.getElementById('staff-password-current')?.focus());}else setError(e.message);}}
  finally{pending.current=false;if(live.current){setValues({current:'',password:'',confirm:''});setShown({});setBusy(false);}}
 }
 function field(name,label,autocomplete){return <label htmlFor={'staff-password-'+name}>{label}<span className="v2-password-input"><input id={'staff-password-'+name} type={shown[name]?'text':'password'} autoComplete={autocomplete} required minLength={name==='current'?1:minimum} maxLength={128} disabled={busy} aria-invalid={(name==='confirm'&&mismatch)||(name==='current'&&!!currentError)?true:undefined} aria-describedby={name==='current'&&currentError?'staff-password-current-error':name==='password'?'staff-password-rules':name==='confirm'&&mismatch?'staff-password-mismatch':undefined} onBlur={()=>{if(name==='confirm')setConfirmTouched(true);}} value={values[name]} onChange={e=>{setValues(v=>({...v,[name]:e.target.value}));if(name==='current')setCurrentError('');}}/><button type="button" className="v2-password-reveal" disabled={busy} aria-label={(shown[name]?'Hide ':'Show ')+label.toLowerCase()} aria-pressed={!!shown[name]} onClick={()=>setShown(v=>({...v,[name]:!v[name]}))}>{shown[name]?<EyeOff size={18} aria-hidden="true"/>:<Eye size={18} aria-hidden="true"/>}</button></span></label>;}
 if(context&&context.membership_role!=='staff')return <Navigate to="/vendor" replace/>;
 return <Frame title="Change password" onLogout={onLogout}>
  <div className="v2-password-layout"><section className="v2-card v2-password-card" aria-label="Staff password change"><div className="v2-password-icon"><KeyRound size={24} aria-hidden="true"/></div><h2>{done?'Password changed':required?'Set your new password':'Update your password'}</h2><p className="v2-password-intro">{done?'Sign in again using your new password.':required?'Replace your temporary password before you start work.':'Choose a secure password for your staff account.'}</p>
   {loading&&<p role="status">Loading password requirements…</p>}{error&&<p role="alert" className="vp-error">{error}</p>}
   {!loading&&!context&&<button className="vp-quiet" onClick={()=>setRetry(n=>n+1)}>Retry password requirements</button>}
   {done?<div className="v2-password-success"><ShieldCheck size={26} aria-hidden="true"/><p>Your previous application sessions are no longer approved.</p><Link className="v2-primary" to="/vendor/login">Return to sign in</Link></div>:context&&<form onSubmit={submit}>
    {field('current','Current password','current-password')}{currentError&&<p id="staff-password-current-error" role="alert" className="v2-password-field-error">{currentError}</p>}{required&&<p className="v2-password-temporary">Enter the temporary password shared by your owner.</p>}
    {field('password','New password','new-password')}<ul id="staff-password-rules" className="v2-password-rules" aria-label="Password requirements">{rules.map(([ok,label])=><li key={label} className={ok?'is-met':''}>{ok?<Check size={14} aria-hidden="true"/>:<span className="v2-password-rule-dot" aria-hidden="true"/>}<span className="v2-password-rule-status">{ok?'Met: ':'Not yet met: '}</span>{label}</li>)}</ul>
    {field('confirm','Confirm new password','new-password')}{mismatch&&<p id="staff-password-mismatch" role="alert" className="v2-password-field-error">Passwords do not match.</p>}<div className="v2-password-session-note"><ShieldCheck size={17} aria-hidden="true"/><p>Changing your password signs you out. You’ll need to sign in again with the new password.</p></div>
    <div className="v2-password-actions">{!required&&<Link className="vp-quiet" to="/vendor/staff-home" tabIndex={busy?-1:0} aria-disabled={busy} onClick={e=>{if(busy)e.preventDefault();}}>Cancel</Link>}<button className="vp-primary" disabled={busy}>{busy?'Changing password…':'Change password and sign out'}</button></div>
   </form>}
  </section></div>
 </Frame>;
}
