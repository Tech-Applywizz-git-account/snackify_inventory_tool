import { RefreshCw, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api.js';

const CHOICES = { veg: 'Veg', non_veg: 'Non-veg', egg: 'Egg', skip: 'Skipped' };
const REASONS = {
  DATE_NOT_ELIGIBLE: 'View only. Admin Skip is available for the next working day only.',
  CUTOFF_PASSED: 'The admin Skip deadline has passed.',
  ADMIN_SKIP_CLOSED: 'Admin changes are closed for both shifts.',
  REPORT_SCHEDULE_CONFLICT:
    'The report email schedule needs review. Admin changes are disabled for this shift.',
  ALREADY_SERVED: 'Already served; this booking cannot be changed.',
  ALREADY_SKIPPED: 'Already marked as Skip.',
};
const labelDate = (date) =>
  new Date(`${date}T00:00:00+05:30`).toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
const labelTime = (time) =>
  new Date(time).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });

export default function AdminMealBookings({ date, onChanged }) {
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [shift, setShift] = useState('all');
  const [view, setView] = useState('booked');
  const [refresh, setRefresh] = useState(0);
  const [pending, setPending] = useState(null);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [now, setNow] = useState(Date.now());
  const dialog = useRef(null);
  const list = useRef(null);
  const mounted = useRef(true);
  const operation = useRef(null);
  const clockOffset = useRef(0);
  const data = result?.date === date ? result : null;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Refresh deliberately reloads this date's bookings.
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    setResult(null);
    api
      .adminMealBookings(date, { signal: controller.signal })
      .then((payload) => {
        if (controller.signal.aborted) return;
        clockOffset.current = new Date(payload.server_now).getTime() - Date.now();
        setNow(Date.now());
        setResult(payload);
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setLoadError(error.message || 'Could not load meal bookings.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [date, refresh]);
  useEffect(() => {
    if (pending) dialog.current?.showModal();
  }, [pending]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: A new filter should start at the top of the scroll area.
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [query, shift, view]);

  const filtered = useMemo(() => {
    const search = query.trim().toLocaleLowerCase();
    return (data?.items || []).filter(
      (item) =>
        (view === 'skipped' ? item.choice === 'skip' : item.choice !== 'skip') &&
        (shift === 'all' || item.shift === shift) &&
        (!search ||
          `${item.name} ${item.email || ''} ${item.employee_code || ''}`
            .toLocaleLowerCase()
            .includes(search))
    );
  }, [data, query, shift, view]);
  const canSkip = (item) =>
    item.can_mark_skip && now + clockOffset.current < new Date(item.skip_cutoff_at).getTime();
  const closeDialog = () => {
    if (saving) return;
    setPending(null);
    setActionError('');
    operation.current = null;
  };
  async function confirmSkip(event) {
    event.preventDefault();
    if (!pending || saving || reason.trim().length < 3) return;
    if (!canSkip(pending)) {
      setActionError('The admin Skip deadline has passed. Refresh the list.');
      return;
    }
    const person = pending;
    operation.current ||= {
      key: crypto.randomUUID(),
      body: { reason: reason.trim(), expected: person.expected },
    };
    setSaving(true);
    setActionError('');
    try {
      const response = await api.adminSkipMealBooking(
        person.booking_id,
        operation.current.body,
        operation.current.key
      );
      if (!mounted.current) return;
      setPending(null);
      operation.current = null;
      setNotice(
        `${person.name} marked as Skip.${response.tokens_refunded ? ` ${response.tokens_refunded} tokens refunded.` : ''}`
      );
      setRefresh((value) => value + 1);
      onChanged?.();
    } catch (error) {
      if (!mounted.current) return;
      setActionError(error.message || 'Could not confirm this change. Try again.');
      if (error.status === 409 || error.status === 404) {
        setPending(null);
        operation.current = null;
        setRefresh((value) => value + 1);
      }
    } finally {
      if (mounted.current) setSaving(false);
    }
  }

  return (
    <section
      aria-label="Manage meal bookings"
      className="mt-5 overflow-hidden rounded-2xl border border-slate-200 bg-white"
    >
      <div className="space-y-4 border-b border-slate-200 p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
              Admin only
            </p>
            <h3 className="mt-1 text-lg font-bold text-slate-900">Manage meal bookings</h3>
            <p className="mt-1 text-sm text-slate-600">
              {labelDate(date)} · Search a person and mark an upcoming meal as Skip.
            </p>
          </div>
          <button
            type="button"
            aria-label="Refresh meal bookings"
            disabled={loading || saving}
            onClick={() => setRefresh((value) => value + 1)}
            className="grid min-h-11 min-w-11 shrink-0 place-items-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw size={17} />
          </button>
        </div>
        {data && (
          <div className="space-y-2 text-xs leading-relaxed text-slate-600">
            <p>
              Admin Skip closes 30 minutes before each scheduled report email. Normal user rules are
              unchanged.
            </p>
            <p>
              <strong>Day:</strong> {labelTime(data.shifts.day.skip_cutoff_at)} IST ·{' '}
              <strong>Night:</strong> {labelTime(data.shifts.night.skip_cutoff_at)} IST
            </p>
            {data.read_only_reason && (
              <p className="rounded-md bg-amber-50 p-2 text-amber-900">
                {REASONS[data.read_only_reason] || 'This date is view only.'} Next working day:{' '}
                {labelDate(data.next_working_date)}.
              </p>
            )}
            {Object.entries(data.shifts)
              .filter(([, policy]) => policy.reason === 'REPORT_SCHEDULE_CONFLICT')
              .map(([key]) => (
                <p key={key} className="rounded-md bg-amber-50 p-2 text-amber-900">
                  {key === 'day' ? 'Day' : 'Night'}: {REASONS.REPORT_SCHEDULE_CONFLICT}
                </p>
              ))}
          </div>
        )}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="block flex-1 text-xs font-semibold text-slate-600">
            Search by email, name or employee code
            <span className="relative mt-1 block">
              <Search
                size={16}
                className="pointer-events-none absolute left-3 top-3 text-slate-400"
              />
              <input
                aria-label="Search bookings"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search a person…"
                className="min-h-11 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm font-normal text-slate-900"
              />
            </span>
          </label>
          <label className="block text-xs font-semibold text-slate-600">
            Shift
            <select
              aria-label="Booking shift"
              value={shift}
              onChange={(event) => setShift(event.target.value)}
              className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-900 sm:w-36"
            >
              <option value="all">All shifts</option>
              <option value="day">Day shift</option>
              <option value="night">Night shift</option>
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <fieldset aria-label="Booking status" className="flex gap-1 rounded-lg bg-slate-100 p-1">
            {['booked', 'skipped'].map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={view === key}
                onClick={() => setView(key)}
                className={`min-h-10 rounded-md px-3 text-sm font-semibold ${view === key ? 'bg-white text-emerald-900 shadow-sm' : 'text-slate-600'}`}
              >
                {key === 'booked' ? 'Booked' : 'Skipped'} ({data?.counts[key] ?? '—'})
              </button>
            ))}
          </fieldset>
          <p className="text-xs text-slate-500">
            {filtered.length} {query || shift !== 'all' ? 'matches' : 'people'} · Scroll to view all
          </p>
        </div>
        {notice && (
          <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
            {notice}
          </p>
        )}
        {(loadError || (actionError && !pending)) && (
          <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
            {loadError || actionError}
          </p>
        )}
      </div>
      <section
        ref={list}
        aria-label="Bookings list"
        className="h-[min(28rem,55dvh)] min-h-48 overflow-y-auto overscroll-contain"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: The bounded list must be keyboard-scrollable.
        tabIndex={0}
      >
        {loading ? (
          <p role="status" className="p-5 text-sm text-slate-500">
            Loading bookings…
          </p>
        ) : loadError ? (
          <p className="p-5 text-sm text-slate-500">
            Bookings could not be loaded. Use Refresh to try again.
          </p>
        ) : filtered.length ? (
          <ul className="divide-y divide-slate-100">
            {filtered.map((item) => (
              <li
                key={item.booking_id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-5"
              >
                <div className="min-w-0 flex-1 basis-48">
                  <p className="break-words text-sm font-semibold text-slate-900">
                    <span>{item.name}</span>{' '}
                    {item.employee_code && (
                      <span className="font-normal text-slate-500">· {item.employee_code}</span>
                    )}
                  </p>
                  <p className="mt-0.5 break-all text-xs text-slate-500">
                    {item.email || 'No employee email'}
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
                    {item.shift === 'night' ? 'Night' : 'Day'} shift ·{' '}
                    <strong>{CHOICES[item.choice] || item.choice}</strong>
                  </p>
                </div>
                {item.choice === 'skip' ? (
                  <span className="rounded-md bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-600">
                    Skipped
                  </span>
                ) : (
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <button
                      type="button"
                      disabled={!canSkip(item) || saving}
                      onClick={() => {
                        setPending(item);
                        setReason('');
                        setActionError('');
                        operation.current = null;
                      }}
                      className="min-h-11 rounded-lg border border-amber-300 bg-amber-50 px-3 text-sm font-semibold text-amber-900 hover:bg-amber-100 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400"
                    >
                      Mark as Skip
                    </button>
                    {!canSkip(item) && (
                      <span className="max-w-40 text-right text-xs text-slate-500">
                        {item.disabled_reason === 'ALREADY_SERVED'
                          ? 'Already served'
                          : item.disabled_reason === 'REPORT_SCHEDULE_CONFLICT'
                            ? 'Schedule needs review'
                            : item.disabled_reason === 'TOKEN_CHARGE_PENDING'
                              ? 'Charge pending; refresh'
                              : item.disabled_reason === 'DATE_NOT_ELIGIBLE'
                                ? 'View only'
                                : 'Deadline passed'}
                      </span>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="p-5 text-sm text-slate-500">
            {query || shift !== 'all'
              ? 'No people match these filters.'
              : `No ${view} meals for this date.`}
          </p>
        )}
      </section>
      {pending && (
        <dialog
          ref={dialog}
          aria-labelledby="admin-skip-title"
          onCancel={(event) => {
            if (saving) event.preventDefault();
            else closeDialog();
          }}
          className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-900/40"
        >
          <form onSubmit={confirmSkip} className="space-y-4">
            <h4 id="admin-skip-title" className="text-lg font-bold">
              Mark meal as Skip?
            </h4>
            <div className="space-y-1 rounded-lg bg-slate-50 p-3 text-sm">
              <p className="font-semibold">{pending.name}</p>
              <p className="break-all text-slate-600">{pending.email}</p>
              <p>
                {labelDate(date)} · {pending.shift === 'night' ? 'Night' : 'Day'} ·{' '}
                {CHOICES[pending.choice]}
              </p>
            </div>
            <p className="text-sm text-slate-600">
              This removes the meal from booked totals. Any applicable original token charge will be
              refunded.
            </p>
            <label className="block text-sm font-semibold">
              Reason
              <textarea
                aria-label="Reason"
                value={reason}
                minLength={3}
                maxLength={500}
                required
                disabled={saving || !!operation.current}
                onChange={(event) => setReason(event.target.value)}
                rows={3}
                className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm font-normal disabled:bg-slate-50"
              />
            </label>
            {actionError && (
              <p role="alert" className="text-sm text-rose-700">
                {actionError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={closeDialog}
                className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || reason.trim().length < 3 || !canSkip(pending)}
                className="min-h-11 rounded-lg bg-emerald-900 px-4 text-sm font-semibold text-white disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Confirm Skip'}
              </button>
            </div>
          </form>
        </dialog>
      )}
    </section>
  );
}
