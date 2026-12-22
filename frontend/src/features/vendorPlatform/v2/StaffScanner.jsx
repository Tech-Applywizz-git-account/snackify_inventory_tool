import {OfficeScannerScreen} from './OfficeScannerScreen.jsx';
import {dateLabel} from './dailyOperationsPresentation.js';
import {RefreshCw,ScanLine,Camera,ArrowLeft} from 'lucide-react';
import {StaffCheckinPanel} from '../StaffCheckinPanel.jsx';

import { createMealCameraSession } from '../mealCameraSession.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { Link, useLocation } from 'react-router-dom';
import { selectedDate, workHref } from './policy.js';
import { Frame as VendorFrame } from './Frame.jsx';
import { useVendorIdentity } from '../VendorNavigation.jsx';
const instant = (value) =>
  new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit' }) + ' IST';
export function StaffScanner({ client, serviceId, side = 'vendor', onLogout }) {
  const location=useLocation();
  const identity=useVendorIdentity();
  const backTarget=side==='office'?'/vendor-office/scan':identity?.membership_role==='owner'?'/vendor/services':workHref(selectedDate(location.search));
  const workDate=selectedDate(location.search);
  const [data, setData] = useState(null),
    [token, setToken] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [camera, setCamera] = useState(false),
    [correction, setCorrection] = useState(null),
    [reason, setReason] = useState('');
  const [historyPage,setHistoryPage]=useState(0);
  const [checkin,setCheckin]=useState(null),[checkinRefresh,setCheckinRefresh]=useState(0);
  const checkinStatus=useCallback(value=>setCheckin(value),[]);
  const bookingSummary=data?.booking_summary;
  const scanAllowed=side==='office'||(checkin && (checkin.required===false||checkin.can_scan===true));
  const epoch = useRef(0),
    readEpoch = useRef(0),
    video = useRef(null),
    cameraSession = useRef(null),
    pending = useRef(false),
    request = useRef(null),
    reversalRequest = useRef(null),
    lastDecode = useRef('');
  if (!cameraSession.current) cameraSession.current = createMealCameraSession();
  const stop = useCallback(() => {
    cameraSession.current.stop();
    const stream = video.current?.srcObject;
    stream?.getTracks?.().forEach((t) => t.stop());
    if (video.current) video.current.srcObject = null;
    setCamera(false);
  }, []);
  const clear = useCallback(() => {
    setData(null);
    setCheckin(null);setCheckinRefresh(n=>n+1);
    setToken('');
    setCorrection(null);
    setReason('');
    request.current = null;
    reversalRequest.current = null;
    stop();
  }, [stop]);
  const load = useCallback(async () => {
    const g = epoch.current,
      read = ++readEpoch.current;
    try {
      const r = await client.readScans(serviceId, side);
      if (g === epoch.current && read === readEpoch.current) {setData(r);setHistoryPage(p=>Math.min(p,Math.max(0,Math.ceil(r.scans.length/10)-1)));}
    } catch (e) {
      if (g === epoch.current && read === readEpoch.current) {
        clear();
        setError(e.message);
      }
    }
  }, [client, serviceId, side, clear]);
  useEffect(() => {
    epoch.current++;
    pending.current = false;
    setBusy(false);
    setError('');
    setNotice('');
    clear();
    load();
    const focus = () => {
      epoch.current++;
      pending.current = false;
      setBusy(false);
      clear();
      load();
    };
    window.addEventListener('focus', focus);
    return () => {
      epoch.current++;
      window.removeEventListener('focus', focus);
      cameraSession.current.stop();
      video.current?.srcObject?.getTracks?.().forEach((t) => t.stop());
    };
  }, [load, clear]);
  useEffect(()=>{if(!scanAllowed)stop();},[scanAllowed,stop]);
  async function submit(value) {
    if (pending.current || !data || !scanAllowed) return;
    pending.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    const g = epoch.current;
    const body = { token: value.trim(), expected_revision_id: data.service.revision_id };
    const signature = JSON.stringify(body);
    if (request.current?.signature !== signature)
      request.current = { signature, key: crypto.randomUUID() };
    try {
      const result = await client.scanMeal(serviceId, body, request.current.key, side);
      if (g !== epoch.current) return;
      setNotice(
        result.status === 'recorded'
          ? 'Meal confirmed on the ' + side + ' side.'
          : result.status === 'reversed'
            ? 'That earlier scan was reversed. Refresh before scanning again.'
            : 'Already confirmed on the ' + side + ' side.'
      );
      setToken('');
      request.current = null;
      await load();
    } catch (e) {
      if (g === epoch.current) {
        setError(e.message);
        if ([401, 403, 404, 409].includes(e.status)) clear();
      }
    } finally {
      if (g === epoch.current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  async function start() {
    if(!scanAllowed)return;
    lastDecode.current = '';
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera access needs HTTPS or localhost. You can paste a meal token below.');
      return;
    }
    setCamera(true);
    setError('');
    const g = epoch.current;
    try {
      const reader = new BrowserMultiFormatReader();
      await cameraSession.current.start({
        openStream: () =>
          navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' } },
            audio: false,
          }),
        decode: (stream, callback) =>
          reader.decodeFromStream(stream, video.current, (result) => {
            if (result) callback(result.getText());
          }),
        onResult: (value) => {
          if (g !== epoch.current || pending.current || value === lastDecode.current) return;
          lastDecode.current = value;
          submit(value);
        },
      });
    } catch {
      if (g === epoch.current) {
        stop();
        setError('Camera could not start. Allow camera permission or paste the meal token below.');
      }
    }
  }
  async function reverse(e) {
    e.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    const g = epoch.current;
    try {
      const body={expected_state_version:correction.state_version,reason:reason.trim()};
      const signature=JSON.stringify([serviceId,side,correction.scan_id,body]);
      if(reversalRequest.current?.signature!==signature)reversalRequest.current={signature,key:crypto.randomUUID()};
      await client.reverseMealScan(correction.scan_id,body,reversalRequest.current.key,side);
      if (g === epoch.current) {
        reversalRequest.current=null;
        setCorrection(null);
        setReason('');
        setNotice('Confirmation reversed. The original remains in the audit history.');
        await load();
      }
    } catch (e) {
      if (g === epoch.current) {
        setError(e.message);
        if ([401, 403, 404].includes(e.status)) clear();
      }
    } finally {
      if (g === epoch.current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  if(side==='office')return <OfficeScannerScreen {...{client,serviceId,onLogout,data,error,notice,busy,camera,video,token,setToken,start,stop,submit,correction,setCorrection,reason,setReason,reverse}} backHref={backTarget+'?from='+workDate+'&to='+workDate+'&date='+workDate} refresh={()=>{setError('');setNotice('');clear();load();}}/>;
  return (
    <VendorFrame
      title={side==='office'?'Office meal check-in':identity?.membership_role==='owner'?'Scan vendor meals':'Check in and scan'}
     
      onLogout={onLogout}
    >
      <Link className="vp-back v2-scanner-back" to={backTarget.split('?')[0]+'?from='+workDate+'&to='+workDate+'&date='+workDate+(identity?.membership_role==='owner'?'&service_id='+serviceId:'')}>
        <ArrowLeft size={18} aria-hidden="true"/> {identity?.membership_role==='staff'?'Back to My work':'Back to my services'}
      </Link>
      <p>
        {side==='office'?'Record office-side meal confirmations. Vendor confirmations remain separate.':identity?.membership_role==='owner'?'Scan meals for your business. Owner scanning does not require staff photo attendance.':'Check in once for this service, then confirm each meal. Your scans are recorded on the vendor side, separately from office scans.'}
      </p>
      {error && (
        <p role="alert" className="vp-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="vp-success">
          {notice}
        </p>
      )}
      <div className="v2-staff-scanner-toolbar">{data&&<div><h2>{dateLabel(data.service.meal_date)} · {data.service.shift==='night'?'Dinner':'Lunch'}</h2><p className="v2-muted">{data.service.vendor.name} · Scan window: {instant(data.window.opens_at)} – {instant(data.window.closes_at)}</p></div>}<button
        className="vp-quiet"
        aria-label="Refresh scanner" title="Refresh scanner"
        disabled={busy}
        onClick={() => {
          setError('');
          setNotice('');
          clear();
          setHistoryPage(0);
          load();
        }}
      >
        <RefreshCw size={20} aria-hidden="true"/>
      </button></div>
      <div className="v2-staff-scan-workspace">{side==='vendor'&&<StaffCheckinPanel stepLabel={identity?.membership_role==='staff'?'Step 1 · Take and confirm your attendance photo once for this service.':undefined} client={client} serviceId={serviceId} onStatus={checkinStatus} refreshKey={checkinRefresh} scannerError={error}/>}
      {data && !scanAllowed && <p className="v2-blocker">{checkin?.status === 'checked_in' ? 'The service or approved scan window is closed. Check-in is already recorded.' : !checkin ? 'Checking your attendance and scan access…' : checkin.status === 'unavailable' ? 'Attendance access is unavailable. Refresh access or contact your owner.' : 'Complete the photo check-in above during service time before scanning.'}</p>}
      {data && (
        <>
          <section className="vp-card vp-top-gap v2-scan-card">
            <h2><ScanLine size={22} aria-hidden="true"/> Scan employee meals</h2><p className="v2-muted">{identity?.membership_role==='staff'?'Step 2 · After your photo check-in, scan each employee’s meal QR code.':'Scan each employee’s meal QR code to confirm a vendor meal.'}</p>
            <p>
              {data.service.vendor.name} · revision {data.service.revision_no}
            </p>
            <section className="v2-staff-booking-summary" aria-label="Published employee booking counts">
              <div className="v2-staff-scan-counts"><div><span>Employee bookings</span><strong>{bookingSummary?.booked??'—'}</strong></div><div><span>Vendor check-ins</span><strong>{bookingSummary?.checked_in??'—'}</strong></div><div><span>Not yet checked in</span><strong>{bookingSummary?.not_checked_in??'—'}</strong></div></div>
              {bookingSummary?<><div className="v2-staff-category-table"><table><caption>By meal category · Current published revision</caption><thead><tr><th scope="col">Category</th><th scope="col">Booked</th><th scope="col">Checked in</th><th scope="col">Left</th></tr></thead><tbody>{bookingSummary.by_choice.map(c=><tr key={c.choice}><th scope="row">{{veg:'Vegetarian',egg:'Egg',non_veg:'Non-vegetarian'}[c.choice]||c.choice}</th><td>{c.booked}</td><td>{c.checked_in}</td><td>{c.not_checked_in}</td></tr>)}</tbody></table></div><div className="v2-staff-extras-note"><strong>Published extras: {bookingSummary.extras}</strong><span>Additional meals—no employee tokens. Excluded from check-in progress.</span>{bookingSummary.by_choice.some(c=>c.extras>0)&&<span>{bookingSummary.by_choice.filter(c=>c.extras>0).map(c=>({veg:'Vegetarian',egg:'Egg',non_veg:'Non-vegetarian'}[c.choice]||c.choice)+': '+c.extras).join(' · ')}</span>}</div><p className="vp-help">Remaining means published employee bookings without a vendor check-in; it is not a no-show count.</p></>:<p className="vp-help">Booking breakdown is unavailable. Refresh after the scanner summary update is enabled.</p>}
            </section>
            <video
              ref={video}
              muted
              playsInline
              aria-label="Meal QR camera"
              style={{ display: camera ? 'block' : 'none', width: '100%', maxHeight: 320 }}
            />
            {!camera&&<div className="v2-staff-scanner-placeholder"><ScanLine size={38} aria-hidden="true"/><strong>{scanAllowed?'Ready to scan':'Scanner waiting'}</strong><p>{scanAllowed?'Start the camera and hold a meal QR code in view.':'Complete check-in during the approved service window to start scanning.'}</p></div>}
            {camera ? (
              <button className="vp-quiet" onClick={stop}>
                Stop camera
              </button>
            ) : (
              <button className="vp-primary" disabled={busy||!scanAllowed} onClick={start}>
                <Camera size={18} aria-hidden="true"/> Start camera
              </button>
            )}
            <details className="v2-manual"><summary>Enter a meal token instead</summary><form
              onSubmit={(e) => {
                e.preventDefault();
                submit(token);
              }}
            >
              <label>
                Meal token
                <textarea
                  autoComplete="off"
                  required
                  maxLength={1024}
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  disabled={busy||!scanAllowed}
                />
              </label>
              <button className="vp-primary" disabled={busy||!scanAllowed}>
                {busy ? 'Checking…' : 'Confirm ' + side + ' meal'}
              </button>
            </form></details>
            <p className="vp-help">
              No offline queue: a confirmation needs a server response. Meal QR camera images are not saved; staff check-in photos are stored privately.
            </p>
          </section>

        </>
      )}</div>
    </VendorFrame>
  );
}
