import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';

const inputClass = 'rounded-lg border border-slate-300 bg-white px-3 py-2';
const buttonClass = 'rounded-lg border border-slate-300 px-3 py-2 font-medium disabled:opacity-50';
const normalize = (value) => (value || '').trim().toUpperCase();

function todayInIndia() {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts();
  const value = (type) => parts.find((part) => part.type === type).value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}

function targetSummary(row) {
  if (row.status === 'ambiguous') return 'Token matches multiple bookings';
  if (row.status === 'applied') return 'Skip already applied';
  if (row.status === 'restricted') return 'Already restricted';
  if (row.status === 'printing') return 'Print cutoff reached';
  if (row.targetChoice === 'skip') return 'Lock existing Skip';
  if (!row.targetChoice) return 'Create a locked Skip';
  return row.tokensCharged ? `Skip and refund ${row.tokensCharged} tokens` : 'Change booking to Skip';
}

const emailLabels = {
  accepted: 'Email accepted for delivery',
  failed: 'Email failed',
  sending: 'Email submission in progress',
  uncertain: 'Email delivery uncertain — check Sent Items',
  not_sent: 'Email not sent',
  no_email: 'No valid employee email',
  unavailable: 'Email status unavailable — refresh before retrying',
};
const retryableEmail = (status) => ['failed', 'not_sent'].includes(status);

function ReconciliationBatch({ date, shift }) {
  const [snapshot, setSnapshot] = useState(null);
  const [cabin, setCabin] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState([]);
  const [results, setResults] = useState({});
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    api.mealTokenReconciliation(date, shift, { signal: controller.signal })
      .then(setSnapshot)
      .catch((failure) => { if (!controller.signal.aborted) setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [date, shift, reload]);

  const entries = snapshot?.entries;
  const cabins = useMemo(() => [...new Set((entries || []).map((row) => row.cabin))].sort(), [entries]);
  const term = normalize(search);
  const suffixOnly = /^\d+$/.test(term);
  const tokenPattern = /^[A-Z0-9]+(?:-[A-Z0-9]+)?-\d+$/.test(term);
  const matches = !term ? [] : (entries || []).filter((row) => {
    if (cabin && row.cabin !== cabin) return false;
    const token = normalize(row.token);
    if (suffixOnly) return normalize(row.employeeCode) === term ||
      (Boolean(cabin) && token.split('-').at(-1) === term.padStart(3, '0'));
    if (tokenPattern) return token === term || token.split('-').slice(1).join('-') === term;
    return normalize(row.employee).includes(term) || normalize(row.employeeCode).includes(term);
  });
  const quickMatch = matches.length === 1 && (tokenPattern || (suffixOnly && cabin &&
    normalize(matches[0].token).split('-').at(-1) === term.padStart(3, '0')));
  const selectable = (row) => row.status === 'ready' && !results[row.id]?.status && !selected.includes(row.id);
  const completed = (entries || []).filter((row) => row.status === 'applied' || results[row.id]?.status);
  const queued = selected.map((id) => (entries || []).find((row) => row.id === id)).filter(Boolean);

  function add(row) {
    if (selected.length >= 100) {
      setMessage('Apply this batch before adding more tokens.');
      return;
    }
    if (!selectable(row)) return;
    setSelected((ids) => [...ids, row.id]);
    setSearch('');
    setMessage(`Added ${row.token} · ${row.employee}`);
  }

  async function apply() {
    setBusy(true);
    setError('');
    try {
      for (const row of queued) {
        try {
          const response = await api.applyMealTokenReconciliation({
            date, shift, restrictionDate: snapshot.restrictionDate,
            entries: [{ id: row.id, token: row.token }],
          });
          const result = response.results[0];
          setResults((previous) => ({ ...previous, [row.id]: result }));
          if (result.status) setSelected((previous) => previous.filter((id) => id !== row.id));
        } catch (failure) {
          setError(`${failure.message} Refresh to check which restrictions were applied before retrying.`);
          break;
        }
      }
    } finally {
      setBusy(false);
    }
  }

  async function retryEmail(row) {
    setBusy(true);
    setError('');
    try {
      const response = await api.retryMealRestrictionEmail({
        date, shift, restrictionDate: snapshot.restrictionDate,
        entries: [{ id: row.id, token: row.token }],
      });
      const result = response.results[0];
      if (result.error) throw new Error(result.error);
      setResults((previous) => ({
        ...previous,
        [row.id]: { ...result, status: previous[row.id]?.status || result.status,
          tokens_refunded: previous[row.id]?.tokens_refunded ?? result.tokens_refunded },
      }));
    } catch (failure) {
      setError(`${failure.message} Refresh before retrying.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset disabled={busy || loading} className="space-y-5">
      {loading && <p role="status">Loading printed meal tokens…</p>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <button type="button" className={buttonClass} onClick={() => { setSelected([]); setResults({}); setReload((value) => value + 1); }}>
        Refresh tokens
      </button>
      {snapshot && (
        <>
          <p>Restricted meal date <strong>{snapshot.restrictionDate}</strong></p>
          {!entries.length && <p>No printed employee tokens found for this date and shift.</p>}
          <form className="flex flex-wrap gap-3 items-end" onSubmit={(event) => {
            event.preventDefault();
            if (quickMatch && selectable(matches[0])) add(matches[0]);
          }}>
            <label className="grid gap-1">Cabin
              <select className={inputClass} value={cabin} onChange={(event) => setCabin(event.target.value)}>
                <option value="">All cabins</option>
                {cabins.map((value) => <option key={value}>{value}</option>)}
              </select>
            </label>
            <label className="grid gap-1 flex-1 min-w-56">Find a leftover token
              <input className={inputClass} value={search} maxLength={100}
                onChange={(event) => { setSearch(event.target.value); setMessage(''); }}
                placeholder="Full token, cabin and number, or employee name" />
            </label>
            <button className={buttonClass} disabled={!quickMatch || !selectable(matches[0])}>
              Add token
            </button>
          </form>
          <p role="status" className="text-sm text-slate-600">
            {suffixOnly && !cabin && !matches.length ? 'Select a cabin to look up the last digits.' : message ||
              (term && !matches.length ? 'No matches. Check the date, shift, cabin, and printed token.' : '')}
          </p>
          {!!matches.length && (
            <ul className="max-h-64 divide-y overflow-auto rounded-lg border">
              {matches.map((row) => (
                <li className="flex flex-wrap items-center justify-between gap-2 p-3" key={row.id}>
                  <span><strong>{row.token}</strong> · {row.employee} {row.employeeCode && `(${row.employeeCode})`} · {row.cabin}</span>
                  <button type="button" className={buttonClass} disabled={!selectable(row)} onClick={() => add(row)}>
                    {selected.includes(row.id) ? 'Selected' : results[row.id]?.status ? 'Skip applied' : row.status === 'ready' ? 'Select' : targetSummary(row)}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {!!queued.length && (
            <section className="space-y-3 rounded-lg border p-4">
              <h2 className="font-semibold">Review {queued.length} leftover token(s)</h2>
              <ul className="divide-y">
                {queued.map((row) => (
                  <li className="flex flex-wrap items-center justify-between gap-2 py-2" key={row.id}>
                    <span><strong>{row.employee}</strong> · {row.token} · {targetSummary(row)}
                      {results[row.id]?.error && <span className="block text-red-700">{results[row.id].error}</span>}
                    </span>
                    <button type="button" className={buttonClass} onClick={() => setSelected((ids) => ids.filter((id) => id !== row.id))}>Remove</button>
                  </li>
                ))}
              </ul>
              <button type="button" className="rounded-lg bg-indigo-700 px-4 py-2 font-semibold text-white" onClick={apply}>
                {busy ? 'Applying restrictions…' : `Apply Skip for ${snapshot.restrictionDate} and email`}
              </button>
            </section>
          )}
          {!!completed.length && (
            <section aria-live="polite" className="space-y-3">
              <h2 className="font-semibold">Restrictions applied</h2>
              <ul className="divide-y rounded-lg border">
                {completed.map((row) => {
                  const result = results[row.id];
                  const emailStatus = result?.emailStatus || row.emailStatus;
                  return (
                    <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                      <span>
                        <strong>{row.employee}</strong> · {row.token}
                        <span className="block text-sm">Skip applied{result && ` · ${result.tokens_refunded} tokens refunded`}</span>
                        <span className="block text-sm text-slate-600">{emailLabels[emailStatus] || 'Email status unavailable'}</span>
                      </span>
                      {retryableEmail(emailStatus) && (
                        <button type="button" className={buttonClass} onClick={() => retryEmail(row)}>
                          {emailStatus === 'failed' ? 'Retry email' : 'Send email'}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      )}
    </fieldset>
  );
}

export default function MealTokenReconciliation() {
  const [date, setDate] = useState(todayInIndia);
  const [shift, setShift] = useState('day');
  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-8 text-slate-900">
      <Link to="/meal-attendance-report" className="text-sm font-medium text-indigo-700">← Attendance Reports</Link>
      <h1 className="text-2xl font-semibold">Leftover Meal Tokens</h1>
      <p className="text-slate-600">After distribution, verify the employees whose printed tokens are left over. Applying a Skip also sends an individual restriction email.</p>
      <div className="flex flex-wrap gap-3">
        <label className="grid gap-1">Distribution date
          <input className={inputClass} type="date" value={date} max={todayInIndia()} onChange={(event) => setDate(event.target.value)} />
        </label>
        <label className="grid gap-1">Shift
          <select className={inputClass} value={shift} onChange={(event) => setShift(event.target.value)}>
            <option value="day">Day</option>
            <option value="night">Night</option>
          </select>
        </label>
      </div>
      {date && <ReconciliationBatch key={`${date}-${shift}`} date={date} shift={shift} />}
    </main>
  );
}
