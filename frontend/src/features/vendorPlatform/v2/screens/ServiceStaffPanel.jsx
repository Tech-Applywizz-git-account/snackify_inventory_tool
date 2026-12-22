import {RefreshCw,Users} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from '../Links.jsx';
import { staffSetupHref } from './serviceStaffLinks.js';
import '../../serviceStaff.css';
export function ServiceStaffPanel({ client, service, onServiceUnavailable }) {
  const scope = service.id + ':' + service.current_revision.id;
  const current = useRef(scope);
  current.current = scope;
  const mounted = useRef(false),
    generation = useRef(0),
    savingRef = useRef(false),
    keys = useRef(new Map());
  const [list, setList] = useState('assigned'),
    [data, setData] = useState(null),
    [loading, setLoading] = useState(false),
    [saving, setSaving] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [action, setAction] = useState(null),
    [reason, setReason] = useState('');
  const actionRef = useRef(null);
  actionRef.current = action;
  const busy = loading || saving,
    valid = () => mounted.current && current.current === scope;
  const load = useCallback(
    async ({ cursor = null, append = false } = {}) => {
      const g = ++generation.current;
      setLoading(true);
      setError('');
      if (!append) setData(null);
      try {
        const result = await client.serviceStaff(service.id, {
          list,
          limit: 25,
          ...(cursor ? { cursor } : {}),
        });
        if (!mounted.current || current.current !== scope || g !== generation.current) return;
        if (
          result.service.id !== service.id ||
          result.service.revision_id !== service.current_revision.id
        ) {
          setData(null);
          setAction(null);
          setReason('');
          setError('This service changed. Refresh the selected service.');
          onServiceUnavailable?.({ status: 409 });
          return;
        }
        const pending = actionRef.current;
        if (!append && pending) {
          const fresh = result.rows.find((r) => r.staff_id === pending.staff_id);
          if (
            !fresh ||
            fresh.assignment.version !== pending.assignment.version ||
            fresh.assignment.active !== pending.assignment.active ||
            (!pending.assignment.active && !fresh.eligible_to_assign)
          ) {
            setAction(null);
            setReason('');
            setNotice('Staff availability changed. Review the list before confirming.');
          }
        }
        setData((old) =>
          append && old
            ? {
                ...result,
                rows: [
                  ...new Map([...old.rows, ...result.rows].map((r) => [r.staff_id, r])).values(),
                ],
              }
            : result
        );
      } catch (e) {
        if (mounted.current && current.current === scope && g === generation.current) {
          setData(null);
          setError(e.message);
          if ([401, 403, 404].includes(e.status)) {
            setAction(null);
            setReason('');
            keys.current.clear();
            onServiceUnavailable?.(e);
          }
        }
      } finally {
        if (mounted.current && current.current === scope && g === generation.current)
          setLoading(false);
      }
    },
    [client, scope, list]
  );
  useEffect(() => {
    mounted.current = true;
    setAction(null);
    setReason('');
    setNotice('');
    setSaving(false);
    savingRef.current = false;
    keys.current.clear();
    load();
    const focus = () => {
      if (!savingRef.current) load();
    };
    window.addEventListener('focus', focus);
    return () => {
      mounted.current = false;
      generation.current++;
      window.removeEventListener('focus', focus);
    };
  }, [load]);
  function choose(row) {
    setAction(row);
    setReason('');
    setError('');
    setNotice('');
  }
  async function submit(e) {
    e.preventDefault();
    if (busy || !action || reason.trim().length < 3) return;
    const selected = action,
      body = {
        expected_version: selected.assignment.version,
        active: !selected.assignment.active,
        reason: reason.trim(),
      };
    const fingerprint = JSON.stringify([service.id, selected.staff_id, body]);
    if (!keys.current.has(fingerprint)) keys.current.set(fingerprint, crypto.randomUUID());
    savingRef.current = true;
    setSaving(true);
    setError('');
    setNotice('');
    generation.current++;
    setLoading(false);
    try {
      await client.assignStaffService(
        selected.staff_id,
        service.id,
        body,
        keys.current.get(fingerprint)
      );
      if (!valid()) return;
      setAction(null);
      setReason('');
      await load();
      if (valid()) setNotice('Service assignment updated. Each staff change is saved separately.');
    } catch (e) {
      if (valid()) {
        setError(e.message);
        if (e.status === 409) {
          setAction(null);
          setReason('');
          await load();
          if (valid())
            setError('Staff access changed. Review the refreshed list and confirm again.');
        } else if ([401, 403, 404].includes(e.status)) {
          setData(null);
          setAction(null);
          setReason('');
          keys.current.clear();
          onServiceUnavailable?.(e);
        }
      }
    } finally {
      if (valid()) {
        savingRef.current = false;
        setSaving(false);
      }
    }
  }
  const dispatched = service.current_revision.fulfilment?.status === 'dispatched';
  return (
    <section className="vp-service-staff" aria-label="Serving staff">
      <div className="vp-service-staff-heading">
        <div>
          <h3>Serving staff</h3>
          <p>Assign the staff who will serve and scan meals. You can also scan as the owner.</p>
        </div>
        <div className="v2-staff-heading-actions"><button
          type="button"
          className="vp-quiet"
          disabled={busy}
          onClick={() => {
            setAction(null);
            setReason('');
            setList('available');
          }}
        >
          {dispatched ? 'Change staff' : 'Assign staff'}
        </button>        <button
          type="button"
          className="vp-quiet"
          disabled={busy}
          aria-label="Refresh serving staff" title="Refresh serving staff"
          onClick={() => {
            setAction(null);
            setReason('');
            setNotice('');
            load();
          }}
        >
          <RefreshCw size={18} aria-hidden="true"/>
        </button>
</div>
      </div>
      <div className="v2-staff-list-tabs" role="group" aria-label="Staff lists"><button type="button" aria-pressed={list==='assigned'} disabled={busy} onClick={()=>{setAction(null);setReason('');setList('assigned');}}>Assigned{data?' ('+data.counts.assigned+')':''}</button><button type="button" aria-pressed={list==='available'} disabled={busy} onClick={()=>{setAction(null);setReason('');setList('available');}}>Available{list==='available'&&data&&!data.next_cursor?' ('+data.rows.length+')':''}</button></div>
      {loading && <p role="status">Loading serving staff…</p>}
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
      {data && (
        <>
          <div className="v2-serving-summary"><span><Users size={17} aria-hidden="true"/><strong>{data.counts.assigned}</strong> assigned</span><span><strong>{data.counts.eligible_assigned}</strong> with scan access</span></div><p className="v2-serving-explanation">Scan access is separate from attendance. When photo attendance is required, staff must check in during service hours.</p>
          {data.counts.assigned === 0 && (
            <p>No staff assigned. You can scan meals for this service yourself.</p>
          )}
          <ul className="vp-service-staff-list">
            {data.rows.map((row) => (
              <li key={row.staff_id}>
                <div>
                  <strong>{row.name}</strong>
                  <p>
                    {row.eligible_to_assign
                      ? row.assignment.active
                        ? 'Scan access enabled'
                        : 'Ready to assign'
                      : 'Access unavailable · ' + row.unavailable_reason}
                  </p>
                </div>
                <div className="vp-actions">
                  {(row.assignment.active || row.eligible_to_assign) && (
                    <button
                      type="button"
                      className="vp-quiet"
                      disabled={busy}
                      aria-label={(row.assignment.active?'Remove ':'Assign ')+row.name}
                      onClick={() => choose(row)}
                    >
                      {row.assignment.active ? 'Remove' : 'Assign'}
                    </button>
                  )}
                  {!row.eligible_to_assign && (
                    <Link className="vp-text-link" to={staffSetupHref(row.staff_id, service)}>
                      Set up {row.name}
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {!data.rows.length && data.counts.assigned > 0 && list === 'assigned' && (
            <p>No staff on this page. Refresh to review the current list.</p>
          )}
          {!data.rows.length && list === 'available' && (
            <div className="v2-staff-available-empty"><p>No unassigned staff available.</p><Link className="vp-text-link" to="/vendor/staff">Manage staff →</Link></div>
          )}
          {data.next_cursor && (
            <button
              type="button"
              className="vp-quiet"
              disabled={busy}
              onClick={() => load({ cursor: data.next_cursor, append: true })}
            >
              Load more staff
            </button>
          )}
          {action && (
            <form onSubmit={submit}>
              <fieldset disabled={busy}>
                <legend>
                  {action.assignment.active ? 'Remove' : 'Assign'} {action.name}
                </legend>
                {dispatched && (
                  <p>
                    This service is dispatched. The staff change will be recorded; previous scans
                    remain in history.
                  </p>
                )}
                <label>
                  Assignment reason
                  <textarea
                    required
                    minLength={3}
                    maxLength={500}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </label>
                <div className="vp-actions">
                  <button className="vp-primary" disabled={busy || reason.trim().length < 3}>
                    Confirm assignment change
                  </button>
                  <button
                    type="button"
                    className="vp-quiet"
                    onClick={() => {
                      setAction(null);
                      setReason('');
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </fieldset>
            </form>
          )}
        </>
      )}
    </section>
  );
}
