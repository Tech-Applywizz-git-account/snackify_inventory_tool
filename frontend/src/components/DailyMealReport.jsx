import { Download, FileText, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';

const MIN_DATE = '2026-10-10';
const CHOICES = { veg: 'Veg', non_veg: 'Non-veg', egg: 'Egg' };
const COLUMNS = [
  {
    key: 'booked',
    label: 'Total booked',
    hint: 'Food meals only · excludes Skip',
    tone: 'bg-emerald-50',
  },
  {
    key: 'booked_served',
    label: 'Booked & served',
    hint: 'Successful QR check-in',
    tone: 'bg-emerald-100/70',
  },
  {
    key: 'booked_not_served',
    label: 'Booked & not served',
    hint: 'No recorded QR check-in',
    tone: 'bg-amber-50',
  },
  {
    key: 'not_booked',
    label: 'Not booked',
    hint: 'No booking or Skip selection',
    tone: 'bg-slate-100',
  },
  { key: 'skipped', label: 'Skipped', hint: 'Explicitly selected Skip', tone: 'bg-violet-50' },
];

export default function DailyMealReport() {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const [date, setDate] = useState(today);
  const [shift, setShift] = useState('day');
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const [downloading, setDownloading] = useState(null);
  // Hide old results immediately on filter changes, before the next effect runs.
  const report = result?.date === date && result?.shift === shift ? result : null;

  // biome-ignore lint/correctness/useExhaustiveDependencies: Refresh deliberately reloads the selected date and shift.
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setDownloadError('');
    setResult(null);
    if (!date || date < MIN_DATE || date > today) {
      setError(`Choose one date from ${MIN_DATE} through today.`);
      setLoading(false);
      return () => controller.abort();
    }
    api
      .dailyMealReport(date, shift, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResult(data);
      })
      .catch((failure) => {
        if (!controller.signal.aborted)
          setError(failure.message || 'Could not load the daily report.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [date, shift, refresh, today]);

  async function downloadReport(format) {
    if (!report || loading || downloading) return;
    setDownloading(format);
    setDownloadError('');
    try {
      const blob =
        format === 'pdf'
          ? await api.dailyMealReportPdf(date, shift)
          : await api.dailyMealReportImage(date, shift);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `daily-meal-report-${date}-${shift}.${format}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) {
      setDownloadError(failure.message || 'Could not download the daily report.');
    } finally {
      setDownloading(null);
    }
  }

  const maxRows = report
    ? Math.max(1, ...COLUMNS.map((column) => report.lists[column.key].length))
    : 0;
  return (
    <section
      aria-label="Daily image report"
      className="mb-8 rounded-xl border border-emerald-200 bg-white shadow-sm"
    >
      <div className="flex flex-col gap-5 border-b border-slate-200 p-4 sm:p-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-emerald-800">
            One day · one shift
          </p>
          <h2 className="mt-1 text-xl font-bold text-slate-950">Daily image report</h2>
          <p className="mt-1 max-w-xl text-sm text-slate-600">
            Choose a day and shift. Download a readable PDF for phones and Teams, or a PNG image.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Your date and shift stay selected when you switch report tabs.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="block text-xs font-semibold text-slate-600">
            Date
            <input
              aria-label="Daily report date"
              type="date"
              value={date}
              min={MIN_DATE}
              max={today}
              disabled={!!downloading}
              onChange={(event) => setDate(event.target.value)}
              className="mt-1 block min-h-11 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 disabled:opacity-50"
            />
          </label>
          <fieldset
            aria-label="Daily report shift"
            className="flex min-h-11 gap-1 rounded-md border border-slate-300 bg-slate-50 p-1"
          >
            {['day', 'night'].map((value) => (
              <button
                key={value}
                type="button"
                disabled={!!downloading}
                aria-pressed={shift === value}
                onClick={() => setShift(value)}
                className={`rounded px-3 py-1.5 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-50 ${shift === value ? 'bg-emerald-900 text-white' : 'text-slate-600 hover:bg-white'}`}
              >
                {value === 'day' ? 'Day' : 'Night'} shift
              </button>
            ))}
          </fieldset>
          <button
            type="button"
            aria-label="Refresh daily report"
            disabled={loading || !!downloading}
            onClick={() => setRefresh((value) => value + 1)}
            className="grid min-h-11 min-w-11 place-items-center rounded-md border border-slate-300 text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw size={17} />
          </button>
          <button
            type="button"
            disabled={!report || loading || !!downloading}
            onClick={() => downloadReport('pdf')}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-emerald-900 px-4 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <FileText size={17} />
            {downloading === 'pdf' ? 'Creating PDF…' : 'Download daily PDF'}
          </button>
          <button
            type="button"
            disabled={!report || loading || !!downloading}
            onClick={() => downloadReport('png')}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download size={17} />
            {downloading === 'png' ? 'Creating image…' : 'Download PNG'}
          </button>
        </div>
      </div>
      {(error || downloadError) && (
        <p
          role="alert"
          className="m-4 rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
        >
          {error || downloadError}
        </p>
      )}
      {loading && (
        <p role="status" className="p-6 text-sm text-slate-500">
          Loading daily report…
        </p>
      )}
      {!loading && report && (
        <div>
          <div className="px-4 py-4 sm:px-5">
            <p className="text-sm font-bold text-slate-800">
              {new Date(`${report.date}T00:00:00+05:30`).toLocaleDateString('en-IN', {
                dateStyle: 'long',
                timeZone: 'Asia/Kolkata',
              })}{' '}
              · {report.shift === 'night' ? 'Night' : 'Day'} shift · {report.counts.total_active}{' '}
              eligible employees
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Generated{' '}
              {new Date(report.generated_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}{' '}
              IST. Download uses the latest records.
            </p>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-700">
              {COLUMNS.map((column) => (
                <span key={column.key}>
                  {column.label}:{' '}
                  <strong className="tabular-nums text-slate-950">
                    {report.counts[column.key]}
                  </strong>
                </span>
              ))}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-slate-600">
              Booked includes only Veg, Non-veg and Egg. Skip selections are excluded from all
              booked counts and meal totals.
            </p>
            {!report.has_checkins && (
              <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
                No successful employee check-ins recorded for this date and shift. Bookings are
                still included.
              </p>
            )}
            {report.counts.total_active === 0 && (
              <p className="mt-2 text-sm text-slate-500">No eligible employees on this shift.</p>
            )}
          </div>
          <section
            className="overflow-x-auto border-y border-slate-200"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll the wide people table.
            tabIndex={0}
            aria-label="Daily attendance people table"
          >
            <table className="w-full min-w-[1000px] table-fixed text-left text-sm">
              <thead>
                <tr>
                  {COLUMNS.map((column) => (
                    <th
                      key={column.key}
                      scope="col"
                      className={`border-r border-slate-200 px-4 py-3 align-top last:border-r-0 ${column.tone}`}
                    >
                      <span className="block font-bold text-slate-900">
                        {column.key === 'booked_not_served' && !report.service_closed
                          ? 'Booked & not served yet'
                          : column.label}{' '}
                        ({report.counts[column.key]})
                      </span>
                      <span className="mt-1 block text-xs font-normal leading-relaxed text-slate-600">
                        {column.hint}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: maxRows }, (_, index) => (
                  <tr
                    key={COLUMNS.map(
                      (column) => report.lists[column.key][index]?.user_id || ''
                    ).join('|')}
                    className="border-t border-slate-100 even:bg-slate-50/80"
                  >
                    {COLUMNS.map((column) => {
                      const person = report.lists[column.key][index];
                      return (
                        <td
                          key={column.key}
                          className="break-words border-r border-slate-100 px-4 py-3 align-top last:border-r-0"
                        >
                          {person ? (
                            <>
                              <p className="font-medium text-slate-900">{person.name}</p>
                              {person.employee_code && (
                                <p className="mt-0.5 text-xs text-slate-500">
                                  {person.employee_code}
                                </p>
                              )}
                              {person.choice && (
                                <span className="mt-1 inline-block rounded bg-emerald-50 px-1.5 py-0.5 text-xs font-semibold text-emerald-800">
                                  {CHOICES[person.choice]}
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="text-slate-400">
                              {index === 0 ? 'No people' : '—'}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  {COLUMNS.map((column) => {
                    const meals = report.meal_totals[column.key];
                    return (
                      <td
                        key={column.key}
                        className={`border-r border-t border-slate-200 px-4 py-3 align-top last:border-r-0 ${column.tone}`}
                      >
                        {meals && (
                          <div className="space-y-1 text-xs text-slate-700">
                            {Object.entries(CHOICES).map(([choice, label]) => (
                              <p key={choice}>
                                {label}: <strong>{meals[choice]}</strong>
                              </p>
                            ))}
                          </div>
                        )}
                        <p className="mt-2 font-bold text-slate-900">
                          Total: {report.counts[column.key]}
                        </p>
                      </td>
                    );
                  })}
                </tr>
              </tfoot>
            </table>
          </section>
          <div className="space-y-1.5 p-4 text-xs leading-relaxed text-slate-500 sm:px-5">
            {report.notes.map((note) => (
              <p key={note}>{note}</p>
            ))}
            <p>
              {report.service_closed
                ? 'Service closed. Not served means no successful QR check-in was recorded.'
                : 'Service ongoing. “Not served yet” can change as people collect meals.'}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
