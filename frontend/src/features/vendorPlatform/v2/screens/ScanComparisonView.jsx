import {uuid} from '../routes.js';
import {workspaceFilters} from '../../workspaceFilters.js';
import { useEffect, useRef, useState } from 'react';
import { Link } from '../Links.jsx';
import { VendorFrame } from './Views.jsx';
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const meal = (s) => s.meal_date + ' · ' + (s.shift === 'night' ? 'Dinner' : 'Lunch');
const buckets = {
  matched: 'Scanned by both',
  office_only: 'Office only',
  vendor_only: 'Vendor only',
};
function Totals({ totals }) {
  return (
    <dl className="vp-comparison-totals">
      {[
        ['published', 'Published meals'],
        ['office', 'Office scans'],
        ['vendor', 'Vendor scans'],
        ['difference', 'Difference: office − vendor'],
      ].map(([key, label]) => (
        <div key={key}>
          <dt>{label}</dt>
          <dd>{totals[key]}</dd>
        </div>
      ))}
    </dl>
  );
}
export function Warnings({ value }) {
  const descriptions = {
    revision_excluded: 'active booking/choice records excluded from the latest published roster',
    booking_unavailable:
      'active booking/choice records whose current booking is unavailable or changed',
    reversal_events: 'audited reversal events (not active confirmations)',
    legacy_unclassified:
      'historical scans with unclassified provenance, excluded from new office totals',
  };
  const warnings = Object.entries(descriptions).filter(([k]) => value?.[k] > 0);
  return warnings.length ? (
    <aside className="vp-report-warning" aria-label="Report notes">
      <strong>Records needing context</strong>
      <ul>
        {warnings.map(([key, text]) => (
          <li key={key}>
            {value[key]} {text}.
          </li>
        ))}
      </ul>
      <p>A record can appear in more than one note. These notes do not change billing.</p>
    </aside>
  ) : null;
}
export function ScanComparisonView({ client, side = 'vendor', onLogout }) {
  const [draft, setDraft] = useState(() => ({
      from: workspaceFilters(0).from,
      to: workspaceFilters(0).to,
      shift: '',
      choice: '',
      service_id: uuid(new URLSearchParams(globalThis.location?.search).get('service_id'))?new URLSearchParams(globalThis.location.search).get('service_id'):'',
    })),
    [query, setQuery] = useState(() => ({from:workspaceFilters(0).from,to:workspaceFilters(0).to,...(uuid(new URLSearchParams(globalThis.location?.search).get('service_id'))?{service_id:new URLSearchParams(globalThis.location.search).get('service_id')}: {})})),
    [report, setReport] = useState(null),
    [options, setOptions] = useState([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [selection, setSelection] = useState(null),
    [detail, setDetail] = useState(null),
    [detailBusy, setDetailBusy] = useState(false),
    [detailError, setDetailError] = useState('');
  const reportEpoch = useRef(0),
    detailEpoch = useRef(0),
    mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      reportEpoch.current++;
      detailEpoch.current++;
    };
  }, []);
  function clearDetail() {
    detailEpoch.current++;
    setSelection(null);
    setDetail(null);
    setDetailError('');
    setDetailBusy(false);
  }
  function change(name, value) {
    reportEpoch.current++;
    setDraft((d) => ({
      ...d,
      [name]: value,
      ...(['from', 'to'].includes(name) ? { service_id: '' } : {}),
    }));
    setReport(null);
    setError('');
    clearDetail();
    setBusy(false);
  }
  useEffect(() => {
    let live = true;
    setOptions([]);
    if (!draft.from || !draft.to || draft.to < draft.from) return;
    client
      .scanServices({ from: draft.from, to: draft.to }, side)
      .then((r) => {
        if (live) setOptions(r);
      })
      .catch(() => {
        if (live) setOptions([]);
      });
    return () => {
      live = false;
    };
  }, [client, draft.from, draft.to, side]);
  useEffect(() => {
    const g = ++reportEpoch.current;
    setBusy(true);
    setError('');
    setReport(null);
    clearDetail();
    client
      .scanReport(query, side)
      .then((r) => {
        if (mounted.current && g === reportEpoch.current) setReport(r);
      })
      .catch((e) => {
        if (mounted.current && g === reportEpoch.current) {
          setReport(null);
          setOptions([]);
          setError(e.message);
        }
      })
      .finally(() => {
        if (mounted.current && g === reportEpoch.current) setBusy(false);
      });
    return () => {
      reportEpoch.current++;
    };
  }, [client, query, side]);
  function apply(e) {
    e?.preventDefault();
    const clean = Object.fromEntries(Object.entries(draft).filter(([, v]) => v !== ''));
    setQuery({ ...clean });
  }
  async function moreServices() {
    if (busy || !report?.next_cursor) return;
    const g = ++reportEpoch.current;
    setBusy(true);
    setError('');
    try {
      const r = await client.scanReport({ ...query, cursor: report.next_cursor }, side);
      if (!mounted.current || g !== reportEpoch.current) return;
      if (r.snapshot_id !== report.snapshot_id) {
        setQuery({ ...query });
        return;
      }
      setReport((previous) => ({ ...r, services: [...previous.services, ...r.services] }));
      clearDetail();
    } catch (e) {
      if (mounted.current && g === reportEpoch.current) {
        if (e.code === 'INVALID_INPUT' && /restart pagination/i.test(e.message)) {
          setQuery({ ...query });
          return;
        }
        setReport(null);
        setOptions([]);
        clearDetail();
        setError(e.message);
      }
    } finally {
      if (mounted.current && g === reportEpoch.current) setBusy(false);
    }
  }
  useEffect(() => {
    if (!selection) return;
    const g = ++detailEpoch.current;
    setDetail(null);
    setDetailBusy(true);
    setDetailError('');
    client
      .scanUnmatched(
        selection.service.id,
        { side: selection.bucket, ...(query.choice ? { choice: query.choice } : {}) },
        side
      )
      .then((r) => {
        if (mounted.current && g === detailEpoch.current) setDetail(r);
      })
      .catch((e) => {
        if (mounted.current && g === detailEpoch.current) {
          setDetail(null);
          setDetailError(e.message);
          if ([401, 403, 404].includes(e.status)) {
            reportEpoch.current++;
            setReport(null);
            setOptions([]);
            setError(e.message);
          }
        }
      })
      .finally(() => {
        if (mounted.current && g === detailEpoch.current) setDetailBusy(false);
      });
    return () => {
      detailEpoch.current++;
    };
  }, [client, selection, query, side]);
  async function moreDetails() {
    if (detailBusy || !detail?.next_cursor) return;
    const g = ++detailEpoch.current;
    setDetailBusy(true);
    setDetailError('');
    try {
      const r = await client.scanUnmatched(
        selection.service.id,
        {
          side: selection.bucket,
          cursor: detail.next_cursor,
          ...(query.choice ? { choice: query.choice } : {}),
        },
        side
      );
      if (mounted.current && g === detailEpoch.current) {
        if (r.snapshot_id !== detail.snapshot_id) {
          setSelection({ ...selection });
          return;
        }
        setDetail((previous) => ({ ...r, rows: [...previous.rows, ...r.rows] }));
      }
    } catch (e) {
      if (mounted.current && g === detailEpoch.current) {
        if (e.code === 'INVALID_INPUT' && /restart pagination/i.test(e.message)) {
          setSelection({ ...selection });
          return;
        }
        setDetail(null);
        setDetailError(e.message);
        if ([401, 403, 404].includes(e.status)) {
          reportEpoch.current++;
          setReport(null);
          setOptions([]);
          setError(e.message);
        }
      }
    } finally {
      if (mounted.current && g === detailEpoch.current) setDetailBusy(false);
    }
  }
  return (
    <VendorFrame title="Scan comparison" onLogout={onLogout}>
      <p>
        Compare office and vendor confirmations for published services. Difference means office
        scans minus vendor scans. Billing continues to use published counts. Refresh to include new
        scans and corrections.
      </p>
      <form onSubmit={apply} className="vp-card">
        <div className="vp-field-pair">
          <label>
            From date
            <input
              type="date"
              required
              value={draft.from}
              onChange={(e) => change('from', e.target.value)}
            />
          </label>
          <label>
            Through date
            <input
              type="date"
              required
              value={draft.to}
              onChange={(e) => change('to', e.target.value)}
            />
          </label>
        </div>
        <div className="vp-field-pair">
          <label>
            Meal shift
            <select
              aria-label="Meal shift"
              value={draft.shift}
              onChange={(e) => change('shift', e.target.value)}
            >
              <option value="">All shifts</option>
              <option value="day">Lunch</option>
              <option value="night">Dinner</option>
            </select>
          </label>
          <label>
            Meal choice
            <select
              aria-label="Meal choice"
              value={draft.choice}
              onChange={(e) => change('choice', e.target.value)}
            >
              <option value="">All choices</option>
              <option value="veg">Vegetarian</option>
              <option value="non_veg">Non-vegetarian</option>
              <option value="egg">Egg</option>
            </select>
          </label>
        </div>
        <label>
          Service
          <select
            aria-label="Service"
            value={draft.service_id}
            onChange={(e) => change('service_id', e.target.value)}
          >
            <option value="">All available services</option>
            {options.map((s) => (
              <option key={s.id} value={s.id}>
                {meal(s)} · {s.vendor.name}
                {s.scan_ready ? '' : ' · awaiting review'}
              </option>
            ))}
          </select>
        </label>
        <button className="vp-primary" disabled={busy}>
          {busy ? 'Loading report…' : 'Apply filters / refresh'}
        </button>
      </form>
      {error && (
        <p role="alert" className="vp-error vp-top-gap">
          {error}
        </p>
      )}
      {busy && <p role="status">Loading comparison…</p>}
      {report && (
        <>
          <section className="vp-card vp-top-gap" aria-label="Comparison totals">
            <h2>Totals for the full filtered range</h2>
            <Totals totals={report.totals} />
            <p>
              {report.totals.published_booked} booked meals + {report.totals.extras} published
              extras. Extras do not create booking tokens.
            </p>
            <p>
              Matched: {report.totals.matched} · Office only: {report.totals.office_only} · Vendor
              only: {report.totals.vendor_only}
            </p>
            <Warnings value={report.provenance_warnings} />
          </section>
          <section className="vp-top-gap" aria-label="Service comparisons">
            <h2>Services</h2>
            {report.services.map((s) => (
              <section className="vp-card vp-top-gap" key={s.id}>
                <h3>{meal(s)}</h3>
                <p>
                  {s.vendor.name} · published revision {s.revision_no}
                </p>
                <Totals totals={s.totals} />
                <div className="vp-comparison-actions">
                  {Object.entries(buckets).map(([bucket, label]) => (
                    <button
                      type="button"
                      className="vp-quiet"
                      key={bucket}
                      disabled={busy}
                      onClick={() => setSelection({ service: s, bucket })}
                    >
                      {label}: {s.totals[bucket]}
                    </button>
                  ))}
                  <Link
                    className="vp-quiet"
                    to={
                      (side === 'office' ? '/vendor-office' : '/vendor') +
                      '/services/' +
                      s.id +
                      '/scan'
                    }
                  >
                    Open scanner
                  </Link>
                </div>
              </section>
            ))}
            {!report.services.length && (
              <p>No published services match your filters and current permissions.</p>
            )}
            {report.next_cursor && (
              <button className="vp-quiet" disabled={busy} onClick={moreServices}>
                Load more services
              </button>
            )}
          </section>
        </>
      )}
      {selection && (
        <section className="vp-card vp-top-gap" aria-label="Selected meal records">
          <h2>
            {buckets[selection.bucket]} · {meal(selection.service)}
          </h2>
          <button className="vp-quiet" onClick={clearDetail}>
            Close meal list
          </button>
          {detailBusy && <p role="status">Loading meal records…</p>}
          {detailError && (
            <p role="alert" className="vp-error">
              {detailError}
            </p>
          )}
          {detail && (
            <>
              <p>
                {detail.total} meal {detail.total === 1 ? 'record' : 'records'} in this group.
              </p>
              <Warnings value={detail.provenance_warnings} />
              {detail.rows.map((r) => (
                <article key={r.booking_id + ':' + r.choice} className="vp-assignment-card">
                  <h3>{r.name}</h3>
                  {r.employee_code && <p>Employee code: {r.employee_code}</p>}
                  <p>
                    {r.choice.replaceAll('_', ' ')} · Booking {r.booking_id}
                  </p>
                  {r.revision_excluded && (
                    <p>Excluded from the latest published roster; retained as scan evidence.</p>
                  )}
                  {r.booking_unavailable && <p>The current booking is unavailable or changed.</p>}
                </article>
              ))}
              {!detail.rows.length && <p>No active meal records in this group.</p>}
              {detail.next_cursor && (
                <button className="vp-quiet" disabled={detailBusy} onClick={moreDetails}>
                  Load more meal records
                </button>
              )}
            </>
          )}
        </section>
      )}
    </VendorFrame>
  );
}
