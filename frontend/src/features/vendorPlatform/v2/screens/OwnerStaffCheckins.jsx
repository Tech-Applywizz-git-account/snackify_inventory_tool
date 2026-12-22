import {RefreshCw} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
export function OwnerStaffCheckins({ client, serviceId }) {
  const [data, setData] = useState(null),
    [error, setError] = useState(''),
    [photo, setPhoto] = useState(null),
    [url, setUrl] = useState(''),
    [busy, setBusy] = useState(false);
  const generation = useRef(0),
    read = useRef(0),
    photoRead = useRef(0);
  const load = useCallback(
    async (cursor) => {
      const g = generation.current,
        r = ++read.current;
      setError('');
      try {
        const d = await client.staffCheckins(serviceId, {
          limit: 25,
          ...(cursor ? { cursor } : {}),
        });
        if (g === generation.current && r === read.current)
          setData((old) => ({ ...d, rows: cursor ? [...(old?.rows || []), ...d.rows] : d.rows }));
      } catch (e) {
        if (g === generation.current && r === read.current) {
          setData(e.code === 'FEATURE_DISABLED' ? { disabled: true } : null);
          setPhoto(null);
          if (e.code !== 'FEATURE_DISABLED') setError(e.message);
        }
      }
    },
    [client, serviceId]
  );
  useEffect(() => {
    generation.current++;
    setData(null);
    setPhoto(null);
    setBusy(false);
    load();
    const blur = () => {
      generation.current++;
      photoRead.current++;
      setPhoto(null);
      setData(null);
      setBusy(false);
    };
    const focus = () => load();
    const visibility = () => (document.hidden ? blur() : focus());
    window.addEventListener('blur', blur);
    window.addEventListener('focus', focus);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      generation.current++;
      window.removeEventListener('blur', blur);
      window.removeEventListener('focus', focus);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [load]);
  useEffect(() => {
    if (!photo) {
      setUrl('');
      return;
    }
    const objectUrl = URL.createObjectURL(photo);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [photo]);
  async function view(id) {
    setPhoto(null);
    setError('');
    setBusy(true);
    const g = generation.current,
      r = ++photoRead.current;
    try {
      const blob = await client.staffCheckinPhoto(id);
      if (g === generation.current && r === photoRead.current) setPhoto(blob);
    } catch (e) {
      if (g === generation.current && r === photoRead.current) {
        setPhoto(null);
        setError(e.message);
        if ([401, 403, 404].includes(e.status)) setData(null);
      }
    } finally {
      if (g === generation.current && r === photoRead.current) setBusy(false);
    }
  }
  if (data?.disabled) return null;
  return (
    <section className="vp-card vp-top-gap v2-owner-attendance" aria-label="Staff check-ins">
      <div className="v2-attendance-toolbar"><p className="v2-attendance-explanation">Photo attendance for this meal service.</p>      <button
        className="vp-quiet"
        disabled={busy}
        aria-label="Refresh check-ins" title="Refresh check-ins"
        onClick={() => {
          photoRead.current++;
          setPhoto(null);
          load();
        }}
      >
        <RefreshCw size={18} aria-hidden="true"/>
      </button>
</div>
      {error && (
        <p role="alert" className="vp-error">
          {error}
        </p>
      )}
      {data?.rows?.map((row) => (
        <div className="vp-assignment-card" key={row.staff_id}>
          <header className="v2-attendance-person-heading"><h3>{row.name}</h3><span className={'v2-stage-badge '+(row.checked_in_at?'is-success':'')}>{row.checked_in_at?'Checked in':'Not checked in'}</span></header><p className="v2-attendance-membership">{row.is_assigned?'Assigned to this service':'No longer assigned'}</p>
          {row.checked_in_at&&<p className="v2-attendance-row-time">
            {row.checked_in_at
              ? new Date(row.checked_in_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) +
                ' IST'
              : ''}
          </p>}
          {row.photo_state === 'available' ? (
            <button className="vp-quiet" disabled={busy} onClick={() => view(row.checkin_id)}>
              View photo
            </button>
          ) : (
            <p>
              {row.status === 'not_checked_in'
                ? 'Photo check-in needed before scanning.'
                : 'Photo retention expired.'}
            </p>
          )}
        </div>
      ))}
      {data?.rows?.length === 0 && <p>No staff attendance records for this service.</p>}
      {data?.rows?.length>0&&<p className="v2-attendance-retention-note">Attendance records remain in history when staff are removed.</p>}
      {data?.next_cursor && (
        <button className="vp-quiet" disabled={busy} onClick={() => load(data.next_cursor)}>
          Load more check-ins
        </button>
      )}
      {url && (
        <div>
          <img
            src={url}
            alt="Staff service check-in"
            style={{ maxWidth: '100%', maxHeight: 400, objectFit: 'contain' }}
          />
          <button
            className="vp-quiet"
            onClick={() => {
              photoRead.current++;
              setPhoto(null);
            }}
          >
            Close photo
          </button>
        </div>
      )}
    </section>
  );
}
