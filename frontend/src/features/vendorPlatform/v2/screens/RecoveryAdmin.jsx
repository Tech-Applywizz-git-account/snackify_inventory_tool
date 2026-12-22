import {useState} from 'react';
const statusLabel={
 ready:'No recovery issue detected.',
 pending:'Password reset is incomplete. The owner may need help.',
 needs_recovery:'The owner needs a new password recovery link.',
};
export function RecoveryAdmin({client,vendor}){
 const[data,setData]=useState(null),[error,setError]=useState(''),[reason,setReason]=useState(''),[verified,setVerified]=useState(false),[busy,setBusy]=useState(false);
 async function load(){setBusy(true);setError('');try{setData(await client.recoveryStatus(vendor.id));}catch(e){setError(e.message);}finally{setBusy(false);}}
 async function restart(e){e.preventDefault();setBusy(true);setError('');try{await client.restartRecovery(vendor.id,{reason,identity_verified:verified});setData(await client.recoveryStatus(vendor.id));setReason('');setVerified(false);}catch(e){setError(e.message);}finally{setBusy(false);}}
 return <details className="v2-owner-help"><summary onClick={()=>{if(!data&&!busy)load();}}>Sign-in help</summary>
  <div className="v2-owner-help-panel">
   {busy&&<p role="status">Checking owner access…</p>}
   {error&&<p role="alert">{error}</p>}
   {data?.enabled===false?<p>Account recovery support is not enabled.</p>:data&&<>
    <p>{statusLabel[data.phase]||'Recovery status is unavailable. Check again before taking action.'}</p>
    {data.can_restart&&(data.phase==='pending'||data.phase==='needs_recovery')&&<form onSubmit={restart}>
     <p>Verify the owner’s identity and review the interrupted reset before restarting. The owner must then request a new recovery link; restarting does not restore access.</p>
     <label>Recovery restart reason<input required minLength={3} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>
     <label className="vp-checkbox"><input type="checkbox" required checked={verified} onChange={e=>setVerified(e.target.checked)}/>Identity verified and interrupted operation reviewed</label>
     <button disabled={busy}>Restart interrupted recovery</button>
    </form>}
   </>}
   <button className="vp-quiet" disabled={busy} onClick={load}>Check status again</button>
  </div>
 </details>;
}
