import {RefreshCw,Camera,CheckCircle2} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
const instant = (v) => new Date(v).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit' }) + ' IST';
export function StaffCheckinPanel({ client, serviceId, onStatus, refreshKey, scannerError, stepLabel }) {
  const [status, setStatus] = useState(null),
    [error, setError] = useState(''),
    [camera, setCamera] = useState(false),
    [cameraReady, setCameraReady] = useState(false),
    [photo, setPhoto] = useState(null),
    [preview, setPreview] = useState(''),
    [busy, setBusy] = useState(false);
  const generation = useRef(0),
    readGeneration = useRef(0),
    mediaGeneration = useRef(0),
    stream = useRef(null),
    video = useRef(null),
    key = useRef(null),
    sending = useRef(false);
  const stop = useCallback(() => {
    mediaGeneration.current++;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
    setCamera(false);
    setCameraReady(false);
  }, []);
  const clearPhoto = useCallback(() => {
    stop();
    setPhoto(null);
    key.current = null;
  }, [stop]);
  const load = useCallback(async () => {
    const g = generation.current,
      read = ++readGeneration.current;
    try {
      const next = await client.staffCheckinStatus(serviceId);
      if (g !== generation.current || read !== readGeneration.current) return;
      if (next.status === 'checked_in') setError('');
      setStatus(next);
      onStatus(next);
      if (
        next.required === false ||
        next.status === 'checked_in' ||
        (next.window && new Date(next.server_now) >= new Date(next.window.end_at))
      )
        clearPhoto();
      else if (next.can_check_in === false) stop();
    } catch (e) {
      if (g !== generation.current || read !== readGeneration.current) return;
      clearPhoto();
      const next =
        e.code === 'FEATURE_DISABLED'
          ? { required: false }
          : { required: true, status: 'unavailable', can_scan: false };
      setStatus(next);
      onStatus(next);
      if (e.code !== 'FEATURE_DISABLED') setError(e.message);
    }
  }, [client, serviceId, onStatus, clearPhoto, stop]);
  useEffect(() => {
    generation.current++;
    sending.current = false;
    setBusy(false);
    setError('');
    setStatus(null);
    onStatus(null);
    clearPhoto();
    load();
    const blur = () => {
      generation.current++;
      sending.current = false;
      setBusy(false);
      setStatus(null);
      onStatus(null);
      clearPhoto();
    };
    const focus = () => {
      generation.current++;
      load();
    };
    const visibility = () => {
      if (document.hidden) blur();
      else focus();
    };
    window.addEventListener('blur', blur);
    window.addEventListener('focus', focus);
    document.addEventListener('visibilitychange', visibility);
    const timer = setInterval(() => {
      if (!document.hidden && !sending.current) load();
    }, 30000);
    return () => {
      generation.current++;
      stop();
      clearInterval(timer);
      window.removeEventListener('blur', blur);
      window.removeEventListener('focus', focus);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [load, clearPhoto, stop, onStatus, refreshKey]);
  useEffect(() => {
    if (!photo) {
      setPreview('');
      return;
    }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);
  async function open() {
    setError('');
    clearPhoto();
    const g = ++generation.current,
      media = mediaGeneration.current;
    if (!navigator.mediaDevices?.getUserMedia) {
      setError(
        'A working camera on HTTPS or localhost is required. Use another camera-enabled device.'
      );
      return;
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'user' }, width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false,
      });
      if (g !== generation.current || media !== mediaGeneration.current) {
        s.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = s;
      video.current.srcObject = s;
      setCamera(true);
      await video.current.play();
    } catch {
      if (g === generation.current && media === mediaGeneration.current) {
        stop();
        setError(
          'Allow camera access or use another camera-enabled device. A newly captured photo is required.'
        );
      }
    }
  }
  async function capture() {
    const g = generation.current,
      media = mediaGeneration.current;
    const v = video.current;
    if (!v?.videoWidth || !v.videoHeight) {
      setError('Wait for the camera image, then try again.');
      return;
    }
    const c = document.createElement('canvas');
    const scale = Math.min(1, 1600 / Math.max(v.videoWidth, v.videoHeight));
    c.width = Math.round(v.videoWidth * scale);
    c.height = Math.round(v.videoHeight * scale);
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', 0.85));
    if (g !== generation.current || media !== mediaGeneration.current) return;
    stop();
    if (!blob) {
      setError('Camera capture failed. Take another photo.');
      return;
    }
    setPhoto(blob);
    key.current = crypto.randomUUID();
  }
  async function submit() {
    if (!photo || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError('');
    const g = generation.current;
    try {
      await client.checkInStaff(serviceId, photo, key.current);
      if (g === generation.current) {
        clearPhoto();
        await load();
      }
    } catch (e) {
      if (g === generation.current) {
        setError(e.message);
        if (
          [401, 403, 404].includes(e.status) ||
          ['CHECKIN_UPLOAD_EXPIRED', 'CHECKIN_SCOPE_CHANGED', 'CHECKIN_WINDOW_CLOSED'].includes(
            e.code
          )
        )
          clearPhoto();
        await load();
      }
    } finally {
      if (g === generation.current) {
        sending.current = false;
        setBusy(false);
      }
    }
  }
  if (status?.required === false) return null;
  return (
    <section className={"vp-card vp-top-gap"+(stepLabel?" v2-staff-checkin-card":"")} aria-label="Service check-in">
      <div className={stepLabel?'v2-checkin-heading':undefined}><div><h2>{stepLabel?'Your attendance':'Service check-in'}</h2>{stepLabel&&<p className="vp-help">{stepLabel}</p>}</div>{stepLabel&&<span className="v2-badge">{!status?'Checking access':status.status==='checked_in'?'Checked in':photo?'Photo ready':camera?'Camera open':status.status==='pending'?'Upload pending':status.status==='unavailable'?'Unavailable':status.can_check_in?'Ready to check in':'Outside service time'}</span>}</div>
      {(!stepLabel||(!camera&&!photo&&status?.status!=='checked_in'))&&<p className={stepLabel?'v2-checkin-description':undefined}>Take a new photo to record your attendance. Only your vendor owner can view it.</p>}
      {status?.window && (
        <p className={stepLabel?'v2-checkin-time':'vp-help'}>
          Service time: {instant(status.window.start_at)} – {instant(status.window.end_at)}
        </p>
      )}
      {error && error !== scannerError && (
        <p role="alert" className="vp-error">
          {error}
        </p>
      )}
      {status?.status === 'checked_in' ? (
        <>
          {stepLabel&&<div className="v2-attendance-confirmed"><CheckCircle2 size={30} aria-hidden="true"/><strong>Attendance confirmed</strong><span>You can scan meals during the approved scan window.</span></div>}
          <p className="vp-success">Checked in for this service.</p>
          <p>{instant(status.checked_in_at)}</p>
          {!status.can_scan && <p>Scanning is outside the service or approved scan window.</p>}      <button
        type="button"
        className="vp-quiet"
        aria-label="Refresh check-in" title="Refresh check-in"
        disabled={busy}
        onClick={() => {
          setError('');
          load();
        }}
      >
        {stepLabel?<RefreshCw size={18} aria-hidden="true"/>:'Refresh check-in'}
      </button>

        </>
      ) : (
        <>
          {(!stepLabel||(!camera&&!photo))&&<p>
            {!status
              ? 'Checking access…'
              : status.status === 'pending'
                ? 'Photo upload pending. Retry the same photo, or refresh after the upload expires.'
                : status.status === 'unavailable'
                  ? 'Check-in status is unavailable. Refresh before trying again.'
                  : status.can_check_in
                    ? 'Take and confirm your photo to record attendance.'
                    : 'Check-in is available during service time only.'}
          </p>}
          <div className={stepLabel?'v2-attendance-camera-block':undefined}>
          {stepLabel&&!camera&&!photo&&<div className="v2-attendance-placeholder"><Camera size={36} aria-hidden="true"/><strong>{status?.can_check_in?'Take your attendance photo':'Attendance camera'}</strong><p>{status?.can_check_in?'Open the camera, keep your face in view, then take and confirm your photo.':'Photo check-in becomes available during this service’s attendance window.'}</p></div>}
          {stepLabel&&camera&&<p className="v2-attendance-caption">Keep your face clearly in view, then select Take photo.</p>}
          {stepLabel&&photo&&<p className="v2-attendance-caption">Review your photo, then confirm your attendance.</p>}
          <video
            ref={video}
            muted
            playsInline
            aria-label="Staff check-in camera"
            onLoadedData={() => setCameraReady(true)}
            style={{ display: camera ? 'block' : 'none', width: '100%', maxHeight: 320 }}
          />
          {photo&&<img src={preview} alt="Your check-in photo preview" style={{maxWidth:'100%',maxHeight:320,objectFit:'contain'}}/>}
          </div>
          {camera ? (
            <div className={stepLabel?'v2-attendance-actions':undefined}>
              <button
                type="button"
                className="vp-primary"
                disabled={!cameraReady}
                onClick={capture}
              >
                Take photo
              </button>
              <button type="button" className="vp-quiet" onClick={clearPhoto}>
                Cancel camera
              </button>
            </div>
          ) : photo ? (
            <>
              <div className={"vp-actions"+(stepLabel?" v2-attendance-actions":"")}>
                <button type="button" className="vp-primary" disabled={busy} onClick={submit}>
                  {busy ? 'Confirming…' : 'Confirm photo check-in'}
                </button>
                <button type="button" className="vp-quiet" disabled={busy} onClick={open}>
                  Retake photo
                </button>
              </div>
            </>
          ) : (
            <div className={stepLabel?'v2-attendance-start-actions':undefined}><button
              type="button"
              className="vp-primary"
              disabled={busy || !status?.can_check_in}
              onClick={open}
            >
              Open check-in camera
            </button>      <button
        type="button"
        className="vp-quiet"
        aria-label="Refresh check-in" title="Refresh check-in"
        disabled={busy}
        onClick={() => {
          setError('');
          load();
        }}
      >
        {stepLabel?<RefreshCw size={18} aria-hidden="true"/>:'Refresh check-in'}
      </button>
</div>
          )}
        </>
      )}
      <p className="vp-help">
        {stepLabel?'Your photo is saved only after you confirm. An internet connection is required.':'No gallery upload or offline check-in. A photo preview alone does not confirm attendance.'}
      </p>
    </section>
  );
}
