import { X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useAuth } from '../hooks/useAuth.js';
import { api } from '../lib/api.js';
import { canViewAsUser, startImpersonation } from '../lib/impersonation.js';
import { supabase } from '../lib/supabase.js';

// DB value : display label
const ROLE_OPTIONS = [
  { value: 'leadership', label: 'Admin' },
  { value: 'facility_manager', label: 'Facility Manager' },
  { value: 'office_boy', label: 'Office Boy' },
  { value: 'finance', label: 'Accounts' },
  { value: 'staff', label: 'Applywizzian' },
  { value: 'vendor', label: 'Vendor' },
];
const ROLE_LABEL = Object.fromEntries(ROLE_OPTIONS.map((r) => [r.value, r.label]));

function RolePill({ role }) {
  const cls =
    {
      leadership: 'bg-violet-100 text-violet-800',
      facility_manager: 'bg-emerald-100 text-emerald-800',
      office_boy: 'bg-amber-100 text-amber-800',
      finance: 'bg-blue-100 text-blue-800',
      staff: 'bg-slate-100 text-slate-700',
      vendor: 'bg-cyan-100 text-cyan-800',
    }[role] || 'bg-slate-100 text-slate-700';
  return <span className={`pill ${cls}`}>{ROLE_LABEL[role] || role}</span>;
}

function ShiftPill({ shift }) {
  const isNight = shift === 'night';
  return (
    <span className={`pill ${isNight ? 'bg-indigo-100 text-indigo-800' : 'bg-orange-100 text-orange-800'}`}>
      {isNight ? 'Night shift' : 'Day shift'}
    </span>
  );
}

function fuzzyMatch(value, query) {
  let queryIndex = 0;
  for (const character of value.toLowerCase()) {
    if (character === query[queryIndex]) queryIndex += 1;
    if (queryIndex === query.length) return true;
  }
  return query.length === 0;
}

function getISTDateString(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function addDays(date, days) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function startOfWeek(date) {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((weekday + 6) % 7));
}

function endOfMonth(month) {
  const [year, monthNumber] = month.split('-').map(Number);
  return new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10);
}

const MEAL_CHART_CATEGORIES = [
  { key: 'veg', label: 'Veg', color: '#27816f', tint: '#eef7f4' },
  { key: 'non_veg', label: 'Non-veg', color: '#d45b55', tint: '#fdf2f1' },
  { key: 'egg', label: 'Egg', color: '#d6a52d', tint: '#fbf7e9' },
  { key: 'other', label: 'Other', color: '#64748b', tint: '#f1f4f7' },
  { key: 'skipped', label: 'Skipped', color: '#aab4bf', tint: '#f5f6f7' },
];

function MealChartTooltip({ active, payload, label, shiftName }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  if (!row) return null;
  const total = MEAL_CHART_CATEGORIES.reduce((sum, category) => {
    const key = category.key === 'skipped' ? `${shiftName}_skipped` : `${shiftName}_${category.key}`;
    return sum + (row[key] || 0);
  }, 0);

  return (
    <div className="min-w-40 rounded-md border border-slate-200 bg-white p-3 shadow-lg">
      <div className="mb-2 flex items-center justify-between gap-4 border-b border-slate-100 pb-2">
        <strong className="text-xs text-slate-900">{label}</strong>
        <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
          {shiftName} shift
        </span>
      </div>
      <div className="space-y-1.5">
        {MEAL_CHART_CATEGORIES.map((category) => {
          const key = category.key === 'skipped' ? `${shiftName}_skipped` : `${shiftName}_${category.key}`;
          return (
            <div key={category.key} className="flex items-center justify-between gap-5 text-xs">
              <span className="inline-flex items-center gap-2 text-slate-600">
                <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: category.color }} />
                {category.label}
              </span>
              <strong className="tabular-nums text-slate-900">{row[key] || 0}</strong>
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex justify-between border-t border-slate-100 pt-2 text-xs">
        <span className="font-medium text-slate-600">Total</span>
        <strong className="tabular-nums text-slate-900">{total}</strong>
      </div>
    </div>
  );
}

const DEFAULT_RECEIPT_DESIGN = {
  paper_width: '80mm',
  header: 'APPLYWIZZ',
  subheader: 'OFFICE PANTRY',
  meal_header: 'APPLYWIZZ',
  meal_subheader: 'MEAL TOKEN',
  footer: 'DELIVER ASAP!',
  custom_label: { enabled: false, text: '', position: 'after_header', bold: true },
  context: {
    order_number: true,
    date: true,
    employee: true,
    location: true,
    item: true,
    note: true,
    tokens: true,
    guest_marker: true,
  },
  feed_lines: 3,
  cut_mode: 'partial',
};

function ReceiptDesignPanel({ design, setDesign, onSave, onReset, saving }) {
  const update = (path, value) => {
    setDesign((current) => {
      const next = structuredClone(current);
      let target = next;
      for (let index = 0; index < path.length - 1; index += 1) target = target[path[index]];
      target[path[path.length - 1]] = value;
      return next;
    });
  };

  const contextLabels = {
    order_number: 'Order number',
    date: 'Date and time',
    employee: 'Employee',
    location: 'Location',
    item: 'Items',
    note: 'Instruction/note',
    tokens: 'Tokens charged',
  };
  const previewLines = [
    design.header,
    design.subheader,
    design.custom_label.enabled && design.custom_label.position === 'after_header' ? design.custom_label.text : null,
    design.context.order_number ? 'Order  #A001' : null,
    design.context.date ? 'Date   16 Sep 2026, 01:00 PM' : null,
    design.context.guest_marker ? 'Type   GUEST BOOKED' : null,
    design.context.employee ? 'Employee  Guest Name' : null,
    design.context.location ? 'Location  Balaji Cabin' : null,
    design.context.item ? '1x Cafeteria Meal' : null,
    design.context.note ? 'Note: Less spicy' : null,
    design.context.tokens ? 'Tokens  20' : null,
    design.custom_label.enabled && design.custom_label.position === 'before_footer' ? design.custom_label.text : null,
    design.footer,
  ].filter(Boolean);

  return (
    <div className="card">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-1">
        <div>
          <h2 className="font-semibold">Receipt design</h2>
          <p className="text-xs text-slate-500 mt-1 max-w-2xl">
            Configure receipt context and labels. Printer connection settings stay on the office gateway.
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn-secondary" onClick={onReset} disabled={saving}>Reset</button>
          <button type="button" className="btn-primary" onClick={onSave} disabled={saving}>{saving ? 'Saving...' : 'Save design'}</button>
        </div>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mt-4">
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm font-medium text-slate-700">Receipt width
              <select className="input mt-1" value={design.paper_width} onChange={(e) => update(['paper_width'], e.target.value)}>
                <option value="58mm">58mm</option>
                <option value="80mm">80mm</option>
              </select>
            </label>
            <label className="text-sm font-medium text-slate-700">Cut mode
              <select className="input mt-1" value={design.cut_mode} onChange={(e) => update(['cut_mode'], e.target.value)}>
                <option value="partial">Partial cut</option>
                <option value="full">Full cut</option>
                <option value="none">No cut</option>
              </select>
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              ['header', 'Office pantry header'],
              ['subheader', 'Office pantry subheader'],
              ['meal_header', 'Meal token header'],
              ['meal_subheader', 'Meal token subheader'],
              ['footer', 'Footer'],
            ].map(([field, label]) => (
              <label key={field} className="text-sm font-medium text-slate-700">{label}
                <input className="input mt-1" maxLength={field === 'footer' ? 80 : 40} value={design[field]} onChange={(e) => update([field], e.target.value)} />
              </label>
            ))}
          </div>
          <div className="rounded-md border border-slate-200 p-3 space-y-3">
            <label className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700">
              <input type="checkbox" className="h-4 w-4 accent-brand" checked={design.custom_label.enabled} onChange={(e) => update(['custom_label', 'enabled'], e.target.checked)} />
              Enable custom label
            </label>
            <input className="input" maxLength={40} placeholder="Example: PAID - THANK YOU" value={design.custom_label.text} onChange={(e) => update(['custom_label', 'text'], e.target.value)} disabled={!design.custom_label.enabled} />
            <div className="grid grid-cols-2 gap-3">
              <select className="input" value={design.custom_label.position} onChange={(e) => update(['custom_label', 'position'], e.target.value)} disabled={!design.custom_label.enabled}>
                <option value="before_header">Before header</option>
                <option value="after_header">After header</option>
                <option value="before_footer">Before footer</option>
              </select>
              <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" className="h-4 w-4 accent-brand" checked={design.custom_label.bold} onChange={(e) => update(['custom_label', 'bold'], e.target.checked)} disabled={!design.custom_label.enabled} />
                Bold label
              </label>
            </div>
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-700 mb-2">Show context</p>
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(contextLabels).map(([key, label]) => (
                <label key={key} className="inline-flex items-center gap-2 text-sm text-slate-700">
                  <input type="checkbox" className="h-4 w-4 accent-brand" checked={design.context[key]} onChange={(e) => update(['context', key], e.target.checked)} />
                  {label}
                </label>
              ))}
              <span className="text-sm text-slate-500">Guest marker is always printed.</span>
            </div>
          </div>
        </div>
        <div>
          <p className="text-sm font-semibold text-slate-700 mb-2">Preview</p>
          <pre className="min-h-[300px] whitespace-pre-wrap rounded-md bg-slate-950 p-4 text-sm leading-6 text-emerald-300" style={{ maxWidth: design.paper_width === '58mm' ? 260 : 340 }}>
            {previewLines.join('\n')}
          </pre>
          <label className="mt-3 flex items-center gap-2 text-sm text-slate-700">Feed lines after receipt
            <input type="number" min="0" max="8" className="input w-20" value={design.feed_lines} onChange={(e) => update(['feed_lines'], Math.max(0, Math.min(8, Number(e.target.value) || 0)))} />
          </label>
        </div>
      </div>
    </div>
  );
}

// ── Predictive ordering (Feature #9) ─────────────────────────────────────────
// Shows the latest weekly forecast per product (from v_latest_forecasts).
// "history" basis = predicted from real transaction history; "daily_usage_fallback"
// = estimated from the static daily_usage because there isn't enough history yet.
function BasisBadge({ basis }) {
  const isHistory = basis === 'history';
  const cls = isHistory ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800';
  const label = isHistory ? 'history' : 'estimate';
  return <span className={`pill ${cls}`}>{label}</span>;
}

function ForecastPanel() {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [running, setRunning] = useState(false);
  const [okMsg, setOkMsg] = useState('');

  const load = useCallback(async () => {
    setErr('');
    try {
      setRows(await api.forecasts());
    } catch (e) {
      setErr(e.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function onRun() {
    setRunning(true);
    setErr('');
    setOkMsg('');
    try {
      const { upserted } = await api.runForecast();
      setOkMsg(`✅ Forecast refreshed — ${upserted} product(s) updated.`);
      await load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="card">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
        <h2 className="font-semibold">🔮 Predictive ordering</h2>
        <button className="btn-primary" disabled={running} onClick={onRun}>
          {running ? 'Running…' : 'Run forecast now'}
        </button>
      </div>
      <p className="text-xs text-slate-500 mb-3">
        Next week's predicted need per item, from recent transaction history. Suggested order =
        predicted need − current stock. Advisory only.
      </p>

      {okMsg && (
        <div className="text-sm text-emerald-700 bg-emerald-50 p-3 rounded-md mb-3">{okMsg}</div>
      )}
      {err && <div className="text-sm text-rose-700 bg-rose-50 p-3 rounded-md mb-3">{err}</div>}

      {!rows ? (
        <div className="text-slate-500 text-sm">Loading forecasts…</div>
      ) : rows.length === 0 ? (
        <div className="text-slate-500 text-sm">
          No forecasts yet. Click “Run forecast now”, or wait for the Monday job.
        </div>
      ) : (
        <div className="overflow-x-auto -mx-2 sm:mx-0">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500 border-b">
                <th className="py-2 pr-3">Product</th>
                <th className="py-2 pr-3 text-right">Avg/week</th>
                <th className="py-2 pr-3 text-right">Predicted next</th>
                <th className="py-2 pr-3 text-right">In stock</th>
                <th className="py-2 pr-3 text-right">Suggested order</th>
                <th className="py-2 pr-3">Based on</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.product_id} className="border-b last:border-0">
                  <td className="py-2 pr-3 font-medium text-slate-900">{r.product_name}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    {r.avg_weekly} {r.unit || ''}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    {r.predicted_next} {r.unit || ''}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums text-slate-500">
                    {r.current_stock ?? '-'}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums font-semibold">
                    {Number(r.suggested_order) > 0 ? (
                      <span className="text-brand">
                        {r.suggested_order} {r.unit || ''}
                      </span>
                    ) : (
                      <span className="text-slate-400">0</span>
                    )}
                  </td>
                  <td className="py-2 pr-3">
                    <BasisBadge basis={r.basis} />
                    <span className="ml-2 text-xs text-slate-400">{r.weeks_of_data}w data</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function MealBookingAnalytics() {
  const today = getISTDateString();
  const [periodMode, setPeriodMode] = useState('day');
  const [selectedDate, setSelectedDate] = useState(today);
  const [selectedMonth, setSelectedMonth] = useState(today.slice(0, 7));
  const [customFrom, setCustomFrom] = useState(() => addDays(today, -29));
  const [customTo, setCustomTo] = useState(today);
  const [customGroup, setCustomGroup] = useState('day');
  const [shift, setShift] = useState('all');
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const mealCategories = MEAL_CHART_CATEGORIES;
  let from = selectedDate;
  let to = selectedDate;
  let group = 'day';
  if (periodMode === 'week') {
    from = selectedDate ? startOfWeek(selectedDate) : '';
    to = from ? addDays(from, 6) : '';
  } else if (periodMode === 'month') {
    from = selectedMonth ? `${selectedMonth}-01` : '';
    to = selectedMonth ? endOfMonth(selectedMonth) : '';
    group = 'week';
  } else if (periodMode === 'custom') {
    from = customFrom;
    to = customTo;
    group = customGroup;
  }
  const dateRangeValid = Boolean(from && to && from <= to);

  useEffect(() => {
    if (!dateRangeValid) {
      setLoading(false);
      setError('Choose a valid date range.');
      return undefined;
    }
    let active = true;
    setLoading(true);
    setError('');
    setAnalytics(null);
    api.mealBookingAnalytics({ from, to, group })
      .then((result) => {
        if (active) setAnalytics(result);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [from, to, group, dateRangeValid]);

  const chartRows = analytics?.periods || [];
  const totals = chartRows.reduce((result, row) => {
    for (const shiftName of ['day', 'night']) {
      for (const category of mealCategories) {
        const key = category.key === 'skipped' ? `${shiftName}_skipped` : `${shiftName}_${category.key}`;
        result[shiftName][category.key] += row[key] || 0;
      }
    }
    return result;
  }, {
    day: Object.fromEntries(mealCategories.map(({ key }) => [key, 0])),
    night: Object.fromEntries(mealCategories.map(({ key }) => [key, 0])),
  });
  const visibleShifts = shift === 'all' ? ['day', 'night'] : [shift];
  const hasBookings = Object.values(totals).some((shiftTotals) => Object.values(shiftTotals).some(Boolean));
  const chartMinWidth = Math.max(420, chartRows.length * (group === 'day' ? 72 : 128));
  const periodOptions = [
    ['day', 'Day'],
    ['week', 'Week'],
    ['month', 'Month'],
    ['custom', 'Custom range'],
  ];

  return (
    <section className="card" aria-labelledby="meal-analytics-title">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
        <div>
          <h2 id="meal-analytics-title" className="font-semibold">Meal booking analytics</h2>
          <p className="mt-1 text-xs text-slate-500">Meal choices and skipped bookings by shift</p>
        </div>
        <fieldset className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-1">
          <legend className="sr-only">Meal shift</legend>
          {[['all', 'All shifts'], ['day', 'Day'], ['night', 'Night']].map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={shift === value}
              onClick={() => setShift(value)}
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${shift === value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
            >
              {label}
            </button>
          ))}
        </fieldset>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-x-5 gap-y-3 border-b border-slate-100 py-3">
        <fieldset className="min-w-0">
          <legend className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">View period</legend>
          <div className="inline-flex max-w-full flex-wrap rounded-md border border-slate-200 bg-slate-50 p-1">
            {periodOptions.map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={periodMode === value}
                onClick={() => setPeriodMode(value)}
                className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${periodMode === value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="grid min-w-0 flex-1 grid-cols-1 gap-2 sm:grid-cols-2 lg:max-w-3xl">
          {periodMode === 'day' && (
            <label className="text-xs font-medium text-slate-600">
              Meal date
              <input type="date" className="input mt-1 w-full py-1.5" value={selectedDate} onChange={(event) => setSelectedDate(event.target.value)} />
            </label>
          )}
          {periodMode === 'week' && (
            <label className="text-xs font-medium text-slate-600">
              Week containing
              <input type="date" className="input mt-1 w-full py-1.5" value={selectedDate} onChange={(event) => setSelectedDate(event.target.value)} />
            </label>
          )}
          {periodMode === 'month' && (
            <label className="text-xs font-medium text-slate-600">
              Month
              <input type="month" className="input mt-1 w-full py-1.5" value={selectedMonth} onChange={(event) => setSelectedMonth(event.target.value)} />
            </label>
          )}
          {periodMode === 'custom' && (
            <>
              <label className="text-xs font-medium text-slate-600">
                From
                <input type="date" className="input mt-1 w-full py-1.5" value={customFrom} max={customTo || undefined} onChange={(event) => setCustomFrom(event.target.value)} />
              </label>
              <label className="text-xs font-medium text-slate-600">
                To
                <input type="date" className="input mt-1 w-full py-1.5" value={customTo} min={customFrom || undefined} onChange={(event) => setCustomTo(event.target.value)} />
              </label>
              <label className="text-xs font-medium text-slate-600 sm:col-span-2">
                Group custom range by
                <select className="input mt-1 w-full py-1.5" value={customGroup} onChange={(event) => setCustomGroup(event.target.value)}>
                  <option value="day">Day</option>
                  <option value="week">Week</option>
                  <option value="month">Month</option>
                </select>
              </label>
            </>
          )}
        </div>
      </div>

      <div className="py-4" aria-live="polite">
        {loading ? (
          <div className="flex h-56 items-center justify-center text-sm text-slate-500">Loading meal bookings...</div>
        ) : error ? (
          <div className="flex h-56 items-center justify-center text-sm text-rose-600">{error}</div>
        ) : (
          <>
            {!hasBookings && (
              <div className="mb-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                No bookings recorded for this period. The charts below show zero counts.
              </div>
            )}
            <div className={visibleShifts.length === 2 ? 'grid grid-cols-1 gap-x-5 gap-y-5 xl:grid-cols-2' : 'grid grid-cols-1'}>
            {visibleShifts.map((shiftName) => (
              <section key={shiftName} className="min-w-0 rounded-md border border-slate-200 bg-white p-3" aria-labelledby={`meal-${shiftName}-title`}>
                <div className="mb-2 flex items-baseline justify-between gap-3">
                  <h3 id={`meal-${shiftName}-title`} className="text-sm font-semibold text-slate-800">
                    {shiftName === 'day' ? 'Day shift' : 'Night shift'}
                  </h3>
                  <span className="text-xs text-slate-500">
                    {analytics?.from} to {analytics?.to}
                  </span>
                </div>
                <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {mealCategories.map(({ key, label, color }) => (
                    <div key={key} className="min-w-0 rounded-md border border-slate-100 px-2 py-1.5" style={{ backgroundColor: mealCategories.find((category) => category.key === key)?.tint }}>
                      <span className="block truncate text-[11px] font-medium text-slate-500">{label}</span>
                      <strong className="mt-0.5 block text-lg leading-none tabular-nums text-slate-900">{totals[shiftName][key]}</strong>
                    </div>
                  ))}
                </div>
                <div className="overflow-x-auto pb-2">
                  <div className="rounded-md bg-slate-50/70 px-2 pt-2" style={{ minWidth: chartMinWidth, height: 310 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartRows} margin={{ top: 6, right: 14, bottom: 54, left: -8 }} barCategoryGap="28%">
                        <CartesianGrid vertical={false} stroke="#dfe6eb" strokeDasharray="3 5" />
                        <XAxis
                          dataKey="label"
                          interval={0}
                          angle={-45}
                          textAnchor="end"
                          height={76}
                          tickLine={false}
                          axisLine={false}
                          tick={{ fill: '#64748b', fontSize: 10, fontWeight: 500 }}
                        />
                        <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: '#64748b', fontSize: 11 }} />
                        <Tooltip
                          cursor={{ fill: '#e9eff2', opacity: 0.55 }}
                          content={<MealChartTooltip shiftName={shiftName} />}
                        />
                        {mealCategories.map(({ key, label, color }) => (
                          <Bar
                            key={key}
                            dataKey={key === 'skipped' ? `${shiftName}_skipped` : `${shiftName}_${key}`}
                            name={label}
                            stackId={shiftName}
                            fill={color}
                            radius={[4, 4, 0, 0]}
                            maxBarSize={48}
                            animationDuration={450}
                          />
                        ))}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className="mb-2 mt-3 flex items-baseline justify-between gap-3 border-t border-slate-100 pt-3">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-600">Booking trend</h4>
                  <span className="text-[11px] text-slate-400">Meal choices per period</span>
                </div>
                <div className="overflow-x-auto pb-2">
                  <div className="rounded-md bg-slate-50/70 px-2 pt-2" style={{ minWidth: chartMinWidth, height: 250 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartRows} margin={{ top: 8, right: 14, bottom: 54, left: -8 }}>
                        <CartesianGrid vertical={false} stroke="#dfe6eb" strokeDasharray="3 5" />
                        <XAxis
                          dataKey="label"
                          interval={0}
                          angle={-45}
                          textAnchor="end"
                          height={76}
                          tickLine={false}
                          axisLine={false}
                          tick={{ fill: '#64748b', fontSize: 10, fontWeight: 500 }}
                        />
                        <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: '#64748b', fontSize: 11 }} />
                        <Tooltip content={<MealChartTooltip shiftName={shiftName} />} />
                        {mealCategories.map(({ key, label, color }) => (
                          <Line
                            key={key}
                            type="monotone"
                            dataKey={key === 'skipped' ? `${shiftName}_skipped` : `${shiftName}_${key}`}
                            name={label}
                            stroke={color}
                            strokeWidth={2.5}
                            dot={{ r: 3, strokeWidth: 1.5, fill: '#fff' }}
                            activeDot={{ r: 5, strokeWidth: 0 }}
                          />
                        ))}
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className="flex flex-wrap justify-center gap-x-4 gap-y-2 pt-2 text-xs text-slate-600" aria-label={`${shiftName} chart legend`}>
                  {mealCategories.map(({ key, label, color }) => (
                    <span key={key} className="inline-flex items-center gap-1.5 rounded-full border border-slate-100 bg-white px-2.5 py-1">
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
                      <span>{label}</span>
                    </span>
                  ))}
                </div>
              </section>
            ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

export default function Admin() {
  const { profile, session, isImpersonating } = useAuth();
  const navigate = useNavigate();
  const [users, setUsers] = useState(null);
  const [err, setErr] = useState('');
  const [okMsg, setOkMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [resetTarget, setResetTarget] = useState(null);
  const [viewAsTarget, setViewAsTarget] = useState(null);
  const [vendorPasswordTarget, setVendorPasswordTarget] = useState(null);
  const [vendorPassword, setVendorPassword] = useState('');

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('staff');
  const [inviteName, setInviteName] = useState('');
  const [inviteVendorPassword, setInviteVendorPassword] = useState('vendor@123');
  const [reportEmail, setReportEmail] = useState('');
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [unbookedUsers, setUnbookedUsers] = useState(null);
  const [unbookedUsersOpen, setUnbookedUsersOpen] = useState(false);
  const [unbookedUsersLoading, setUnbookedUsersLoading] = useState(false);
  const [bookedUsers, setBookedUsers] = useState(null);
  const [bookedUsersOpen, setBookedUsersOpen] = useState(false);
  const [bookedUsersLoading, setBookedUsersLoading] = useState(false);
  const [requireReviewToBookMeals, setRequireReviewToBookMeals] = useState(false);
  const [mealSettingLoading, setMealSettingLoading] = useState(true);
  const [mealSettingSaving, setMealSettingSaving] = useState(false);
  const [okMsgVisible, setOkMsgVisible] = useState(false);
  const [lateMealSearch, setLateMealSearch] = useState('');
  const [lateMealSearchQuery, setLateMealSearchQuery] = useState('');
  const [lateMealMatches, setLateMealMatches] = useState([]);
  const [lateMealSelectedUser, setLateMealSelectedUser] = useState(null);
  const [lateMealUserId, setLateMealUserId] = useState('');
  const [lateMealChoice, setLateMealChoice] = useState('veg');
  const [adminMealDate, setAdminMealDate] = useState(() => getISTDateString());
  const [mealOverview, setMealOverview] = useState(null);
  const [receiptDesign, setReceiptDesign] = useState(DEFAULT_RECEIPT_DESIGN);
  const [receiptDesignSaving, setReceiptDesignSaving] = useState(false);
  const [reportSendDate, setReportSendDate] = useState('tomorrow');
  const [reportSendShift, setReportSendShift] = useState('day');
  const [reportSending, setReportSending] = useState(false);
  const [mailRecipients, setMailRecipients] = useState([]);
  const [mailTypeLabels, setMailTypeLabels] = useState({});
  const [mailTypes, setMailTypes] = useState([]);
  const [mailFilterType, setMailFilterType] = useState('meal_report');
  const [mailForm, setMailForm] = useState({
    email: '',
    mail_type: 'meal_report',
    recipient_kind: 'to',
    display_name: '',
  });
  const [mailBusy, setMailBusy] = useState(false);

  const load = useCallback(async () => {
    setErr('');
    try {
      setUsers(await api.listUsers());
    } catch (e) {
      setErr(e.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!okMsg) {
      setOkMsgVisible(false);
      return undefined;
    }

    setOkMsgVisible(true);
    const fadeTimer = setTimeout(() => setOkMsgVisible(false), 2500);
    const clearTimer = setTimeout(() => setOkMsg(''), 3000);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(clearTimer);
    };
  }, [okMsg]);

  useEffect(() => {
    api
      .mealReviewBookingSetting()
      .then((settings) => setRequireReviewToBookMeals(Boolean(settings?.require_review_to_book_meals)))
      .catch((e) => setErr(e.message))
      .finally(() => setMealSettingLoading(false));
  }, []);

  useEffect(() => {
    api.getReceiptDesign()
      .then((result) => setReceiptDesign(result?.config || DEFAULT_RECEIPT_DESIGN))
      .catch((e) => setErr(e.message));
  }, []);

  async function onSaveReceiptDesign() {
    setReceiptDesignSaving(true);
    setErr('');
    setOkMsg('');
    try {
      const result = await api.updateReceiptDesign(receiptDesign);
      setReceiptDesign(result.config);
      setOkMsg('Receipt design saved. New print jobs will use it.');
    } catch (e) {
      setErr(e.message);
    } finally {
      setReceiptDesignSaving(false);
    }
  }

  async function onResetReceiptDesign() {
    setReceiptDesignSaving(true);
    setErr('');
    try {
      const result = await api.resetReceiptDesign();
      setReceiptDesign(result.config);
      setOkMsg('Receipt design reset to defaults.');
    } catch (e) {
      setErr(e.message);
    } finally {
      setReceiptDesignSaving(false);
    }
  }

  const loadMealOverview = useCallback(async () => {
    try {
      setMealOverview(await api.mealOverview());
    } catch (e) {
      setErr(e.message);
    }
  }, []);

  useEffect(() => {
    loadMealOverview();
  }, [loadMealOverview]);

  const loadMailRecipients = useCallback(async () => {
    try {
      const data = await api.listMailRecipients();
      setMailRecipients(data.recipients || []);
      setMailTypes(data.mail_types || []);
      setMailTypeLabels(data.labels || {});
    } catch (e) {
      console.warn(e.message);
    }
  }, []);

  useEffect(() => {
    loadMailRecipients();
  }, [loadMailRecipients]);

  useEffect(() => {
    const timeoutId = setTimeout(() => {
      const query = lateMealSearch.trim().toLowerCase();
      setLateMealSearchQuery(query);
      if (!query) {
        setLateMealMatches([]);
        return;
      }

      setLateMealMatches(
        (users || [])
          .filter((user) => {
            const name = user.full_name || '';
            const email = user.email || '';
            return (
              name.toLowerCase().includes(query) ||
              email.toLowerCase().includes(query) ||
              fuzzyMatch(name, query) ||
              fuzzyMatch(email, query)
            );
          })
          .slice(0, 8)
      );
    }, 300);

    return () => clearTimeout(timeoutId);
  }, [lateMealSearch, users]);

  async function onChangeRole(userId, role) {
    setBusy(true);
    setErr('');
    setOkMsg('');
    try {
      await api.setUserRole(userId, role);
      setOkMsg('Role updated.');
      await load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function onToggleUserActive(user) {
    const nextActive = !user.active;
    const userLabel = user.full_name || user.email || 'this user';
    if (
      !nextActive &&
      !window.confirm(`Deactivate ${userLabel}? They will lose access immediately. You can reactivate the account later.`)
    ) {
      return;
    }

    setBusy(true);
    setErr('');
    setOkMsg('');
    try {
      await api.setUserActive(user.id, nextActive);
      setOkMsg(`${userLabel} ${nextActive ? 'reactivated' : 'deactivated'}.`);
      await load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function onToggleUserMealsBlocked(user) {
    const nextBlocked = !user.meals_blocked;
    const userLabel = user.full_name || user.email || 'this user';
    if (
      nextBlocked &&
      !window.confirm(
        `Block meals for ${userLabel}? They will not be able to book or skip meals until you unblock them.`,
      )
    ) {
      return;
    }

    setBusy(true);
    setErr('');
    setOkMsg('');
    try {
      await api.setUserMealsBlocked(user.id, nextBlocked);
      setOkMsg(`Meals ${nextBlocked ? 'blocked' : 'unblocked'} for ${userLabel}.`);
      await load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function onConfirmViewAs() {
    if (!viewAsTarget) return;
    const gate = canViewAsUser(profile, viewAsTarget, { alreadyImpersonating: isImpersonating });
    if (!gate.ok) {
      setErr(gate.reason);
      setViewAsTarget(null);
      return;
    }

    setBusy(true);
    setErr('');
    setOkMsg('');
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const liveSession = sessionData?.session || session;
      await startImpersonation({
        adminSession: liveSession,
        adminProfile: profile,
        targetUserId: viewAsTarget.id,
      });
      setViewAsTarget(null);
      navigate('/', { replace: true });
    } catch (e) {
      setErr(e.message || 'Could not start user view.');
      setBusy(false);
    }
  }

  async function onChangeCafeteriaCard(user, value) {
    const next = String(value || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 24);
    const current = String(user.cafeteria_card_number || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (next === current) return;
    setBusy(true);
    setErr('');
    setOkMsg('');
    try {
      await api.setUserCafeteriaCard(user.id, next || null, { source: 'manual' });
      setOkMsg(`Digital cafeteria card updated for ${user.full_name || user.email || 'user'}.`);
      await load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function onFillCardFromHrms(user) {
    setBusy(true);
    setErr('');
    setOkMsg('');
    try {
      await api.setUserCafeteriaCard(user.id, null, { source: 'hrms' });
      setOkMsg(`Card number filled from HRMS for ${user.full_name || user.email || 'user'}.`);
      await load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function onChangePreferredName(user, value) {
    const preferredName = value.trim();
    if (preferredName === (user.preferred_name || '')) return;

    setBusy(true);
    setErr('');
    setOkMsg('');
    try {
      await api.setUserPreferredName(user.id, preferredName || null);
      setOkMsg(`Preferred name updated for ${user.full_name || user.email || 'user'}.`);
      await load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function onInvite(e) {
    e.preventDefault();
    if (!inviteName.trim()) {
      setErr('Full name is required.');
      return;
    }
    setBusy(true);
    setErr('');
    setOkMsg('');
    try {
      if (inviteRole === 'vendor') {
        await api.createVendor({
          email: inviteEmail.trim(),
          full_name: inviteName.trim(),
          password: inviteVendorPassword,
        });
        setOkMsg(`✅ Vendor ${inviteName} was added with access pending confirmation. A confirmation email was sent to ${inviteEmail.trim()}.`);
      } else {
        await api.createUser({
          email: inviteEmail.trim(),
          role: inviteRole,
          full_name: inviteName.trim(),
        });
        setOkMsg(
          `✅ ${inviteName} added! They can log in with "${inviteEmail}" + Microsoft Authenticator.`
        );
      }
      setInviteEmail('');
      setInviteName('');
      setInviteRole('staff');
      setInviteVendorPassword('vendor@123');
      await load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function onAddReportSubscriber(e) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    setOkMsg('');
    try {
      await api.addConsumerReportSubscriber(reportEmail.trim());
      setOkMsg(`Daily consumption reports will be sent to ${reportEmail.trim()}.`);
      setReportEmail('');
      await load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function onSendMealReport() {
    setReportSending(true);
    setErr('');
    setOkMsg('');
    try {
      const result = await api.sendMealReport({
        date: reportSendDate,
        shift: reportSendShift,
      });
      setOkMsg(
        `${reportSendShift === 'night' ? 'Night' : 'Day'} shift report sent for ${result.dateLabel || result.mealDate} (email TO: ${result.emailsTo}, CC: ${result.emailsCc}, Telegram: ${result.telegram?.succeeded || 0}).`
      );
    } catch (e) {
      setErr(e.message);
    } finally {
      setReportSending(false);
    }
  }

  async function onAddMailRecipient(e) {
    e.preventDefault();
    setMailBusy(true);
    setErr('');
    setOkMsg('');
    try {
      await api.addMailRecipient({
        email: mailForm.email.trim(),
        mail_type: mailForm.mail_type,
        recipient_kind: mailForm.recipient_kind,
        display_name: mailForm.display_name.trim() || null,
      });
      setOkMsg(
        `Added ${mailForm.email.trim()} as ${mailForm.recipient_kind.toUpperCase()} for ${mailTypeLabels[mailForm.mail_type] || mailForm.mail_type}.`
      );
      setMailForm((prev) => ({ ...prev, email: '', display_name: '' }));
      await loadMailRecipients();
    } catch (e) {
      setErr(e.message);
    } finally {
      setMailBusy(false);
    }
  }

  async function onToggleMailRecipientKind(row) {
    setMailBusy(true);
    setErr('');
    try {
      await api.updateMailRecipient(row.id, {
        recipient_kind: row.recipient_kind === 'to' ? 'cc' : 'to',
      });
      await loadMailRecipients();
    } catch (e) {
      setErr(e.message);
    } finally {
      setMailBusy(false);
    }
  }

  async function onToggleMailRecipientActive(row) {
    setMailBusy(true);
    setErr('');
    try {
      await api.updateMailRecipient(row.id, { active: !row.active });
      await loadMailRecipients();
    } catch (e) {
      setErr(e.message);
    } finally {
      setMailBusy(false);
    }
  }

  async function onDeleteMailRecipient(row) {
    if (!window.confirm(`Remove ${row.email} from ${mailTypeLabels[row.mail_type] || row.mail_type}?`)) return;
    setMailBusy(true);
    setErr('');
    try {
      await api.deleteMailRecipient(row.id);
      setOkMsg(`Removed ${row.email}.`);
      await loadMailRecipients();
    } catch (e) {
      setErr(e.message);
    } finally {
      setMailBusy(false);
    }
  }

  async function onLateMealBooking(e) {
    e.preventDefault();
    if (!lateMealUserId) {
      setErr('Select a user for the late meal booking.');
      return;
    }
    const selected = users.find((u) => u.id === lateMealUserId);
    if (selected?.meals_blocked) {
      setErr('Meal booking is blocked for this user. Unblock meals first.');
      return;
    }
    setBusy(true);
    setErr('');
    setOkMsg('');
    try {
      const result = await api.lateMealBooking({ user_id: lateMealUserId, choice: lateMealChoice, meal_date: adminMealDate });
      setOkMsg(`Meal booked for ${selected?.full_name || selected?.email || 'user'} for ${result.meal_date}. Token: ${result.booking.token_number}.`);
      await loadMealOverview();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function onPrintAdminToken() {
    if (!lateMealUserId) {
      setErr('Select a user before printing the receipt token.');
      return;
    }
    setBusy(true);
    setErr('');
    setOkMsg('');
    try {
      const result = await api.reprintToken({ user_id: lateMealUserId, date: adminMealDate });
      setOkMsg(`Receipt token ${result.booking.token_number} queued for printing.`);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function onToggleReviewRequirement(e) {
    const enabled = e.target.checked;
    setRequireReviewToBookMeals(enabled);
    setMealSettingSaving(true);
    setErr('');
    setOkMsg('');
    try {
      await api.updateMealReviewBookingSetting(enabled);
      setOkMsg(`Require Review to Book Meals is now ${enabled ? 'enabled' : 'disabled'}.`);
    } catch (error) {
      setRequireReviewToBookMeals(!enabled);
      setErr(error.message);
    } finally {
      setMealSettingSaving(false);
    }
  }

  function onLateMealSearchChange(value) {
    setLateMealSearch(value);
    if (lateMealSelectedUser) {
      setLateMealSelectedUser(null);
      setLateMealUserId('');
    }
  }

  function onSelectLateMealUser(user) {
    if (user.meals_blocked) {
      setErr('Meal booking is blocked for this user. Unblock meals first.');
      return;
    }
    setLateMealSelectedUser(user);
    setLateMealUserId(user.id);
    setLateMealSearch(user.full_name || user.email || '');
    setLateMealSearchQuery('');
    setLateMealMatches([]);
  }

  async function onShowUnbookedUsers() {
    setUnbookedUsersLoading(true);
    setErr('');
    try {
      setUnbookedUsers(await api.listUnbookedUsers(adminMealDate));
      setUnbookedUsersOpen(true);
    } catch (e) {
      setErr(e.message);
    } finally {
      setUnbookedUsersLoading(false);
    }
  }

  async function onShowBookedUsers() {
    setBookedUsersLoading(true);
    setErr('');
    try {
      setBookedUsers(await api.listBookedUsers(adminMealDate));
      setBookedUsersOpen(true);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBookedUsersLoading(false);
    }
  }

  function downloadUnbookedUsers() {
    if (!unbookedUsers?.users?.length) return;

    const escapeCsv = (value) => `"${String(value || '').replaceAll('"', '""')}"`;
    const rows = [
      ['S.No.', 'Name', 'Email', 'Date'],
      ...unbookedUsers.users.map((user, index) => [
        index + 1,
        user.preferred_name || user.full_name || '',
        user.email || '',
        unbookedUsers.meal_date,
      ]),
    ];
    const csv = rows.map((row) => row.map(escapeCsv).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `users-not-booked-${unbookedUsers.meal_date}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function onResetAuthenticator() {
    if (!resetTarget) return;

    setBusy(true);
    setErr('');
    setOkMsg('');
    try {
      const result = await api.resetAuthenticator(resetTarget.id);
      setOkMsg(
        `Authenticator reset for ${result.email || resetTarget.email || resetTarget.full_name || 'user'}. They will verify email OTP and scan a new QR on next login.`
      );
      setResetTarget(null);
      await load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function onResetVendorPassword(e) {
    e.preventDefault();
    if (!vendorPasswordTarget) return;
    setBusy(true);
    setErr('');
    setOkMsg('');
    try {
      await api.resetVendorPassword(vendorPasswordTarget.id, vendorPassword);
      setOkMsg(`Vendor password updated and emailed to ${vendorPasswordTarget.email}.`);
      setVendorPasswordTarget(null);
      setVendorPassword('');
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (err && !users) return <div className="text-rose-600">{err}</div>;
  if (!users) return <div className="text-slate-500">Loading users...</div>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Admin · Users</h1>
        <p className="text-sm text-slate-500">
          Invite colleagues, assign access, and set each person&apos;s cafeteria card number
          (letters and digits, or fill from HRMS by email).
        </p>
      </div>

      {okMsg && (
        <div
          className={`text-sm text-emerald-700 bg-emerald-50 p-3 rounded-md transition-opacity duration-500 ${okMsgVisible ? 'opacity-100' : 'opacity-0'}`}
          role="status"
          aria-live="polite"
        >
          {okMsg}
        </div>
      )}
      {err && <div className="text-sm text-rose-700 bg-rose-50 p-3 rounded-md">{err}</div>}

      <div className="card">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-semibold">Meal booking rules</h2>
            <p className="text-xs text-slate-500 mt-1 max-w-xl">
              Require each user to review their previous meal before booking the next working day.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 shrink-0 text-sm font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={requireReviewToBookMeals}
              disabled={mealSettingLoading || mealSettingSaving}
              onChange={onToggleReviewRequirement}
              className="h-4 w-4 accent-brand"
            />
            Require Review to Book Meals
          </label>
        </div>
      </div>

      {profile?.role === 'leadership' && <MealBookingAnalytics />}

      {profile?.role === 'leadership' && (
        <ReceiptDesignPanel
          design={receiptDesign}
          setDesign={setReceiptDesign}
          onSave={onSaveReceiptDesign}
          onReset={onResetReceiptDesign}
          saving={receiptDesignSaving}
        />
      )}

      <div className="card">
        <h2 className="font-semibold mb-1">Add a team member or vendor</h2>
        <p className="text-xs text-slate-500 mb-4">
          Team members use Microsoft Authenticator. Vendors receive a confirmation link and initial password by email.
        </p>
        <form onSubmit={onInvite} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <input
            type="text"
            required
            placeholder="Full name"
            className="input sm:col-span-3"
            value={inviteName}
            onChange={(e) => setInviteName(e.target.value)}
          />
          <input
            type="email"
            required
            placeholder="their@email.com"
            className="input sm:col-span-4"
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
          />
          <select
            className="input sm:col-span-3"
            value={inviteRole}
            onChange={(e) => {
              setInviteRole(e.target.value);
              setErr('');
            }}
          >
            {ROLE_OPTIONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
          {inviteRole === 'vendor' && (
            <input
              type="text"
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              placeholder="Initial vendor password"
              aria-label="Initial vendor password"
              className="input sm:col-span-5"
              value={inviteVendorPassword}
              onChange={(e) => setInviteVendorPassword(e.target.value)}
            />
          )}
          <button className={`btn-primary ${inviteRole === 'vendor' ? 'sm:col-span-2' : 'sm:col-span-2'}`} disabled={busy}>
            {busy ? 'Adding…' : '+ Add'}
          </button>
        </form>
      </div>

      {profile?.role === 'leadership' && (
        <div className="card">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-1">
            <h2 className="font-semibold">Add User / Book Meal</h2>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-secondary text-sm"
                onClick={onShowUnbookedUsers}
                disabled={unbookedUsersLoading}
              >
                {unbookedUsersLoading ? 'Loading…' : `View not booked (${adminMealDate})`}
              </button>
              <button
                type="button"
                className="btn-secondary text-sm"
                onClick={onShowBookedUsers}
                disabled={bookedUsersLoading}
              >
                {bookedUsersLoading ? 'Loading…' : `View booked (${adminMealDate})`}
              </button>
            </div>
          </div>
          <p className="text-xs text-slate-500 mb-4">
            Day-shift users only. Admin booking is available for the selected date until 11:00 AM IST on that date. Printing remains separate from booking. Attendance PDFs live on the Attendance PDFs dashboard.
          </p>
          {mealOverview && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
              {[['today', 'Today'], ['tomorrow', 'Next Day']].map(([key, label]) => (
                <div key={key} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="flex justify-between text-sm font-semibold">
                    <span>{label}</span>
                    <span className="text-xs font-normal text-slate-500">{mealOverview[key].meal_date}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 mt-2 text-center">
                    <div className="rounded-md bg-emerald-50 py-2 text-emerald-700"><strong className="block text-lg">{mealOverview[key].booked}</strong><span className="text-xs">Booked</span></div>
                    <div className="rounded-md bg-amber-50 py-2 text-amber-700"><strong className="block text-lg">{mealOverview[key].not_booked}</strong><span className="text-xs">Not booked</span></div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="rounded-lg border border-slate-200 bg-white p-3 mb-4">
            <h3 className="text-sm font-semibold text-slate-800 mb-2">Send meal bookings report</h3>
            <p className="text-xs text-slate-500 mb-3">
              Sends the same email + Telegram report as the nightly cron, for the date and shift you pick.
            </p>
            <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
              <label className="text-xs text-slate-600 flex-1">
                Date
                <select
                  className="input mt-1 w-full"
                  value={reportSendDate}
                  onChange={(e) => setReportSendDate(e.target.value)}
                  disabled={reportSending}
                >
                  <option value="today">
                    Today{mealOverview?.today?.meal_date ? ` (${mealOverview.today.meal_date})` : ''}
                  </option>
                  <option value="tomorrow">
                    Tomorrow{mealOverview?.tomorrow?.meal_date ? ` (${mealOverview.tomorrow.meal_date})` : ''}
                  </option>
                </select>
              </label>
              <label className="text-xs text-slate-600 flex-1">
                Shift
                <select
                  className="input mt-1 w-full"
                  value={reportSendShift}
                  onChange={(e) => setReportSendShift(e.target.value)}
                  disabled={reportSending}
                >
                  <option value="day">Day shift</option>
                  <option value="night">Night shift</option>
                </select>
              </label>
              <button
                type="button"
                className="btn-primary whitespace-nowrap"
                disabled={reportSending}
                onClick={onSendMealReport}
              >
                {reportSending ? 'Sending…' : 'Send report'}
              </button>
            </div>
          </div>

          <form onSubmit={onLateMealBooking} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <input
              type="search"
              placeholder="Search by name or email"
              className="input sm:col-span-4"
              value={lateMealSearch}
              onChange={(e) => onLateMealSearchChange(e.target.value)}
            />
            <div className="relative sm:col-span-4">
              <div
                className={`input min-h-[42px] flex items-center ${lateMealSelectedUser ? 'text-slate-900' : 'text-slate-400'}`}
                aria-live="polite"
              >
                {lateMealSelectedUser ? (
                  <span className="truncate">
                    {lateMealSelectedUser.full_name || lateMealSelectedUser.email}
                    {lateMealSelectedUser.email && lateMealSelectedUser.full_name ? ` (${lateMealSelectedUser.email})` : ''}
                  </span>
                ) : (
                  'Select user'
                )}
              </div>
              {lateMealSearchQuery && !lateMealSelectedUser && (
                <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-md border border-slate-200 bg-white shadow-lg">
                  {lateMealMatches.length > 0 ? (
                    lateMealMatches.map((user) => (
                      <button
                        key={user.id}
                        type="button"
                        className={`block w-full border-b border-slate-100 px-3 py-2 text-left last:border-0 ${
                          user.meals_blocked
                            ? 'cursor-not-allowed bg-rose-50/60 opacity-80'
                            : 'hover:bg-slate-50'
                        }`}
                        disabled={Boolean(user.meals_blocked)}
                        title={
                          user.meals_blocked
                            ? 'Meals are blocked for this user. Unblock meals first.'
                            : undefined
                        }
                        onClick={() => {
                          if (user.meals_blocked) return;
                          onSelectLateMealUser(user);
                        }}
                      >
                        <span className="block font-medium text-slate-900">{user.full_name || user.email}</span>
                        {user.email && <span className="block text-xs text-slate-500">{user.email}</span>}
                        {user.meals_blocked && (
                          <span className="mt-0.5 block text-xs font-medium text-rose-600">Meals blocked</span>
                        )}
                      </button>
                    ))
                  ) : (
                    <div className="px-3 py-3 text-sm text-slate-500">No matching users found.</div>
                  )}
                </div>
              )}
            </div>
            <select
              className="input sm:col-span-2"
              value={lateMealChoice}
              onChange={(e) => setLateMealChoice(e.target.value)}
            >
              <option value="veg">Vegetarian</option>
              <option value="egg">Egg</option>
              <option value="non_veg">Non-vegetarian</option>
            </select>
            <input
              type="date"
              className="input sm:col-span-2"
              min={getISTDateString()}
              max={addDays(getISTDateString(), 1)}
              value={adminMealDate}
              onChange={(e) => setAdminMealDate(e.target.value)}
            />
            <button type="submit" className="btn-primary sm:col-span-2" disabled={busy}>
              {busy ? 'Booking…' : 'Book Meal'}
            </button>
            <button
              type="button"
              className="btn-secondary sm:col-span-2"
              disabled={busy || !lateMealUserId}
              onClick={onPrintAdminToken}
            >
              {busy ? 'Working…' : 'Print Receipt Token'}
            </button>
          </form>
        </div>
      )}

      <div className="card">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-1">
          <h2 className="font-semibold">Users added for daily reports</h2>
          <button type="button" className="btn-secondary text-sm" onClick={() => setReportModalOpen(true)}>
            View Added Users
          </button>
        </div>
        <p className="text-xs text-slate-500 mb-4">
          Add an existing user or create a new user account that should receive the daily cafeteria report.
        </p>
        <form onSubmit={onAddReportSubscriber} className="flex flex-col sm:flex-row gap-3">
          <input
            type="email"
            required
            placeholder="admin@example.com"
            className="input flex-1"
            value={reportEmail}
            onChange={(e) => setReportEmail(e.target.value)}
          />
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? 'Adding…' : 'Add recipient'}
          </button>
        </form>
      </div>

      <div className="card">
        <h2 className="font-semibold mb-1">Ops email TO / CC recipients</h2>
        <p className="text-xs text-slate-500 mb-4">
          Manage who receives meal reports, daily consumption, low-stock, guest-meal, and support-ticket emails.
          If TO is empty for a type, the old role-based fallback is used.
        </p>
        <form onSubmit={onAddMailRecipient} className="grid grid-cols-1 sm:grid-cols-12 gap-3 mb-4">
          <input
            type="email"
            required
            placeholder="name@applywizz.ai"
            className="input sm:col-span-3"
            value={mailForm.email}
            onChange={(e) => setMailForm((prev) => ({ ...prev, email: e.target.value }))}
          />
          <input
            type="text"
            placeholder="Display name (optional)"
            className="input sm:col-span-2"
            value={mailForm.display_name}
            onChange={(e) => setMailForm((prev) => ({ ...prev, display_name: e.target.value }))}
          />
          <select
            className="input sm:col-span-3"
            value={mailForm.mail_type}
            onChange={(e) => setMailForm((prev) => ({ ...prev, mail_type: e.target.value }))}
          >
            {(mailTypes.length
              ? mailTypes
              : ['meal_report', 'daily_consumption', 'low_stock', 'guest_meal', 'support_ticket']
            ).map((type) => (
              <option key={type} value={type}>
                {mailTypeLabels[type] || type}
              </option>
            ))}
          </select>
          <select
            className="input sm:col-span-2"
            value={mailForm.recipient_kind}
            onChange={(e) => setMailForm((prev) => ({ ...prev, recipient_kind: e.target.value }))}
          >
            <option value="to">TO</option>
            <option value="cc">CC</option>
          </select>
          <button type="submit" className="btn-primary sm:col-span-2" disabled={mailBusy}>
            {mailBusy ? 'Saving…' : 'Add / update'}
          </button>
        </form>

        <div className="flex flex-wrap gap-2 mb-3">
          <button
            type="button"
            className={`text-xs px-3 py-1.5 rounded-lg border ${mailFilterType === 'all' ? 'border-slate-800 bg-slate-900 text-white' : 'border-slate-200'}`}
            onClick={() => setMailFilterType('all')}
          >
            All
          </button>
          {(mailTypes.length
            ? mailTypes
            : ['meal_report', 'daily_consumption', 'low_stock', 'guest_meal', 'support_ticket']
          ).map((type) => (
            <button
              key={type}
              type="button"
              className={`text-xs px-3 py-1.5 rounded-lg border ${mailFilterType === type ? 'border-slate-800 bg-slate-900 text-white' : 'border-slate-200'}`}
              onClick={() => setMailFilterType(type)}
            >
              {mailTypeLabels[type] || type}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto -mx-2 sm:mx-0">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500 border-b">
                <th className="py-2 pr-3">Email</th>
                <th className="py-2 pr-3">Mail type</th>
                <th className="py-2 pr-3">Kind</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {mailRecipients
                .filter((row) => mailFilterType === 'all' || row.mail_type === mailFilterType)
                .map((row) => (
                  <tr key={row.id} className="border-b last:border-0">
                    <td className="py-2 pr-3">
                      <div className="font-medium text-slate-900">{row.email}</div>
                      {row.display_name && <div className="text-xs text-slate-500">{row.display_name}</div>}
                    </td>
                    <td className="py-2 pr-3">{mailTypeLabels[row.mail_type] || row.mail_type}</td>
                    <td className="py-2 pr-3 uppercase font-semibold text-xs">{row.recipient_kind}</td>
                    <td className="py-2 pr-3">
                      {row.active ? (
                        <span className="text-emerald-700 text-xs font-semibold">Active</span>
                      ) : (
                        <span className="text-slate-400 text-xs font-semibold">Inactive</span>
                      )}
                    </td>
                    <td className="py-2 pr-3">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          className="btn-secondary text-[11px] px-2 py-1"
                          disabled={mailBusy}
                          onClick={() => onToggleMailRecipientKind(row)}
                        >
                          Make {row.recipient_kind === 'to' ? 'CC' : 'TO'}
                        </button>
                        <button
                          type="button"
                          className="btn-secondary text-[11px] px-2 py-1"
                          disabled={mailBusy}
                          onClick={() => onToggleMailRecipientActive(row)}
                        >
                          {row.active ? 'Disable' : 'Enable'}
                        </button>
                        <button
                          type="button"
                          className="text-[11px] px-2 py-1 rounded-lg border border-rose-200 bg-rose-50 text-rose-800"
                          disabled={mailBusy}
                          onClick={() => onDeleteMailRecipient(row)}
                        >
                          Remove
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              {mailRecipients.filter((row) => mailFilterType === 'all' || row.mail_type === mailFilterType)
                .length === 0 && (
                <tr>
                  <td colSpan={5} className="py-4 text-sm text-slate-500">
                    No recipients configured yet for this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h2 className="font-semibold mb-3">Existing users ({users.length})</h2>
        <div className="overflow-x-auto -mx-2 sm:mx-0">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500 border-b">
                <th className="py-2 pr-3">Name</th>
                <th className="py-2 pr-3">Preferred Name</th>
                <th className="py-2 pr-3">Cafeteria card</th>
                <th className="py-2 pr-3">Email</th>
                <th className="py-2 pr-3">Shift</th>
                <th className="py-2 pr-3">Assigned cabin</th>
                <th className="py-2 pr-3">Role</th>
                <th className="py-2 pr-3">Account status</th>
                <th className="py-2 pr-3">Meal status</th>
                <th className="py-2 pr-3">Change to</th>
                <th className="py-2 pr-3">Actions</th>
                <th className="py-2 pr-3">Joined</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const isMe = u.id === profile?.id;
                const vendorPendingConfirmation =
                  u.role === 'vendor' && u.vendor_invitation_pending;
                return (
                  <tr key={u.id} className="border-b last:border-0">
                    <td className="py-2 pr-3 font-medium text-slate-900">
                      {u.full_name || '-'}
                      {isMe && <span className="ml-2 text-xs text-slate-400">(you)</span>}
                    </td>
                    <td className="py-2 pr-3">
                      <input
                        type="text"
                        className="input py-1 px-2 text-xs w-28"
                        defaultValue={u.preferred_name || ''}
                        disabled={busy}
                        onBlur={(e) => onChangePreferredName(u, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.currentTarget.blur();
                        }}
                      />
                    </td>
                    <td className="py-2 pr-3">
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          maxLength={24}
                          placeholder="letters + digits"
                          className="input py-1 px-2 text-xs w-40 font-mono tracking-wide"
                          defaultValue={u.cafeteria_card_number || ''}
                          key={`${u.id}-${u.cafeteria_card_number || 'none'}`}
                          disabled={busy}
                          onBlur={(e) => onChangeCafeteriaCard(u, e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') e.currentTarget.blur();
                          }}
                        />
                        <button
                          type="button"
                          className="btn-secondary text-[10px] px-2 py-1 disabled:opacity-50"
                          disabled={busy}
                          onClick={() => onFillCardFromHrms(u)}
                        >
                          HRMS
                        </button>
                      </div>
                    </td>
                    <td className="py-2 pr-3 text-slate-700">{u.email || '-'}</td>
                    <td className="py-2 pr-3">
                      <ShiftPill shift={u.shift} />
                    </td>
                    <td className="py-2 pr-3 font-medium text-slate-700">
                      {u.cabin || 'Unassigned'}
                    </td>
                    <td className="py-2 pr-3">
                      <RolePill role={u.role} />
                    </td>
                    <td className="py-2 pr-3">
                      <span
                        className={`inline-flex rounded-full px-2 py-1 text-xs font-medium ${
                          vendorPendingConfirmation
                            ? 'bg-amber-100 text-amber-700'
                            : u.active
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {vendorPendingConfirmation
                          ? 'Pending confirmation'
                          : u.active
                            ? 'Active'
                            : 'Deactivated'}
                      </span>
                    </td>
                    <td className="py-2 pr-3">
                      <span
                        className={`inline-flex rounded-full px-2 py-1 text-xs font-medium ${
                          u.meals_blocked
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-emerald-100 text-emerald-700'
                        }`}
                      >
                        {u.meals_blocked ? 'Meals blocked' : 'Meals allowed'}
                      </span>
                    </td>
                    <td className="py-2 pr-3">
                      <select
                        className="input min-w-[140px] py-1 text-xs"
                        value={u.role}
                        disabled={busy || (isMe && u.role === 'leadership')}
                        onChange={(e) => onChangeRole(u.id, e.target.value)}
                      >
                        {ROLE_OPTIONS.map((r) => (
                          <option key={r.value} value={r.value}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 pr-3">
                      <div className="flex flex-col gap-1.5">
                        {(() => {
                          const viewAsGate = canViewAsUser(profile, u, {
                            alreadyImpersonating: isImpersonating,
                          });
                          return (
                            <button
                              type="button"
                              className="btn-secondary text-xs px-3 py-1.5 disabled:opacity-50"
                              disabled={busy || !viewAsGate.ok}
                              title={viewAsGate.ok ? 'Open the real app as this user' : viewAsGate.reason}
                              onClick={() => {
                                setErr('');
                                setOkMsg('');
                                setViewAsTarget(u);
                              }}
                            >
                              View as user
                            </button>
                          );
                        })()}
                        <button
                          type="button"
                          className="btn-secondary text-xs px-3 py-1.5 disabled:opacity-50"
                          disabled={busy}
                          onClick={() => {
                            setErr('');
                            setOkMsg('');
                            setResetTarget(u);
                          }}
                        >
                          Reset Authenticator
                        </button>
                        {vendorPendingConfirmation ? (
                          <span className="px-3 py-1.5 text-xs text-amber-700">
                            Awaiting confirmation
                          </span>
                        ) : (
                          <button
                            type="button"
                            className={`btn-secondary text-xs px-3 py-1.5 disabled:opacity-50 ${
                              u.active ? 'text-rose-700' : 'text-emerald-700'
                            }`}
                            disabled={busy || (isMe && u.active)}
                            title={isMe && u.active ? 'You cannot deactivate your own account.' : undefined}
                            onClick={() => onToggleUserActive(u)}
                          >
                            {u.active ? 'Deactivate account' : 'Reactivate account'}
                          </button>
                        )}
                        {u.role !== 'vendor' && (
                          <button
                            type="button"
                            className={`btn-secondary text-xs px-3 py-1.5 disabled:opacity-50 ${
                              u.meals_blocked ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                            disabled={busy}
                            title={
                              u.meals_blocked
                                ? 'Allow this person to book meals again'
                                : 'Stop this person from booking meals'
                            }
                            onClick={() => onToggleUserMealsBlocked(u)}
                          >
                            {u.meals_blocked ? 'Unblock meals' : 'Block meals'}
                          </button>
                        )}
                        {u.role === 'vendor' && (
                          <button
                            type="button"
                            className="btn-secondary text-xs px-3 py-1.5 disabled:opacity-50"
                            disabled={busy}
                            onClick={() => {
                              setErr('');
                              setOkMsg('');
                              setVendorPassword('');
                              setVendorPasswordTarget(u);
                            }}
                          >
                            Reset Vendor Password
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="py-2 pr-3 text-slate-500 text-xs">
                      {u.created_at ? new Date(u.created_at).toLocaleDateString() : '-'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {viewAsTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          onClick={() => !busy && setViewAsTarget(null)}
        >
          <div
            className="bg-white rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-2">
              <h3 className="text-lg font-semibold text-slate-900">View as this user?</h3>
              <p className="text-sm text-slate-600">
                You will see the real dashboard with{' '}
                <strong>
                  {viewAsTarget.preferred_name || viewAsTarget.full_name || viewAsTarget.email}
                </strong>
                &apos;s roles and data. An amber bar lets you exit anytime.
              </p>
              <p className="text-sm text-slate-500">
                Their password, authenticator, and other devices stay untouched — only this
                browser switches sessions.
              </p>
              <p className="text-xs text-slate-400">
                Target: {viewAsTarget.email || 'Unknown email'}
              </p>
            </div>
            <div className="flex gap-3">
              <button
                type="button"
                className="btn-secondary flex-1"
                disabled={busy}
                onClick={() => setViewAsTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary flex-1"
                disabled={busy}
                onClick={onConfirmViewAs}
              >
                {busy ? 'Switching…' : 'View as user'}
              </button>
            </div>
          </div>
        </div>
      )}

      {resetTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          onClick={() => !busy && setResetTarget(null)}
        >
          <div
            className="bg-white rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-2">
              <h3 className="text-lg font-semibold text-slate-900">Reset authenticator?</h3>
              <p className="text-sm text-slate-500">
                {resetTarget.full_name || resetTarget.email || 'This user'} will need to verify
                email OTP and scan a new Microsoft Authenticator QR code on next login.
              </p>
              <p className="text-xs text-slate-400">
                Current user: {resetTarget.email || 'Unknown email'}
              </p>
            </div>
            <div className="flex gap-3">
              <button
                type="button"
                className="btn-secondary flex-1"
                disabled={busy}
                onClick={() => setResetTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary flex-1 disabled:opacity-50"
                disabled={busy}
                onClick={onResetAuthenticator}
              >
                {busy ? 'Resetting…' : 'Confirm Reset'}
              </button>
            </div>
          </div>
        </div>
      )}

      {vendorPasswordTarget && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            className="bg-white rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4"
            onSubmit={onResetVendorPassword}
          >
            <div className="space-y-2">
              <h3 className="text-lg font-semibold text-slate-900">Reset vendor password</h3>
              <p className="text-sm text-slate-500">
                Set a new password for {vendorPasswordTarget.full_name || vendorPasswordTarget.email}.
                It will be emailed to the registered address.
              </p>
            </div>
            <input
              type="text"
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              className="input w-full"
              placeholder="New password (at least 8 characters)"
              value={vendorPassword}
              onChange={(e) => setVendorPassword(e.target.value)}
            />
            <div className="flex gap-3">
              <button
                type="button"
                className="btn-secondary flex-1"
                disabled={busy}
                onClick={() => setVendorPasswordTarget(null)}
              >
                Cancel
              </button>
              <button type="submit" className="btn-primary flex-1 disabled:opacity-50" disabled={busy}>
                {busy ? 'Updating…' : 'Update and email'}
              </button>
            </div>
          </form>
        </div>
      )}

      {reportModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setReportModalOpen(false)}>
          <div className="bg-white rounded-2xl p-6 max-w-2xl w-full shadow-2xl space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">Added Report Users</h3>
                <p className="text-sm text-slate-500 mt-1">Users currently subscribed to receive the daily report.</p>
              </div>
              <button type="button" aria-label="Close added report users" className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100" onClick={() => setReportModalOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wider text-slate-500">
                  <tr><th className="px-4 py-3">Name</th><th className="px-4 py-3">Email</th><th className="px-4 py-3">Employee code</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.filter((user) => user.consumer_report).map((user) => (
                    <tr key={user.id}>
                      <td className="px-4 py-3 font-semibold text-slate-900">{user.preferred_name || user.full_name || '—'}</td>
                      <td className="px-4 py-3 text-slate-600">{user.email || '—'}</td>
                      <td className="px-4 py-3 font-mono text-slate-600">{user.employee_code || '—'}</td>
                    </tr>
                  ))}

                </tbody>
              </table>
              {users.filter((user) => user.consumer_report).length === 0 && (
                <div className="p-5 text-center text-sm text-slate-500">No report recipients have been added yet.</div>
              )}
            </div>
          </div>
        </div>
      )}

      {unbookedUsersOpen && unbookedUsers && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setUnbookedUsersOpen(false)}
        >
          <div
            className="bg-white w-full sm:max-w-2xl max-h-[85vh] rounded-t-xl sm:rounded-xl shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 p-4 border-b">
              <div>
                <h2 className="font-semibold">Users who have not booked</h2>
                <p className="text-xs text-slate-500 mt-1">
                  {unbookedUsers.meal_date} · {unbookedUsers.users.length} active user{unbookedUsers.users.length === 1 ? '' : 's'}
                </p>
              </div>
              <button
                type="button"
                className="p-2 text-slate-500 hover:text-slate-900"
                aria-label="Close users who have not booked"
                onClick={() => setUnbookedUsersOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="overflow-y-auto max-h-[65vh] p-4">
              {unbookedUsers.users.length === 0 ? (
                <p className="text-sm text-slate-500">Everyone has booked a meal for today.</p>
              ) : (
                <div className="divide-y border rounded-md">
                  {unbookedUsers.users.map((user, index) => (
                    <div key={user.id} className="flex items-center gap-3 p-3">
                      <div className="w-8 shrink-0 text-sm font-semibold text-slate-500">{index + 1}</div>
                      <div>
                        <div className="font-medium text-slate-900">
                          {user.preferred_name || user.full_name || user.email || user.id}
                        </div>
                        {user.preferred_name && user.full_name && (
                          <div className="text-xs text-slate-500">{user.full_name}</div>
                        )}
                      </div>
                      {user.email && <div className="text-sm text-slate-500">{user.email}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 p-4 border-t">
              <button type="button" className="btn-secondary" onClick={() => setUnbookedUsersOpen(false)}>
                Close
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={downloadUnbookedUsers}
                disabled={unbookedUsers.users.length === 0}
              >
                Download CSV
              </button>
            </div>
          </div>
        </div>
      )}

      {bookedUsersOpen && bookedUsers && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setBookedUsersOpen(false)}
        >
          <div
            className="bg-white w-full sm:max-w-2xl max-h-[85vh] rounded-t-xl sm:rounded-xl shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 p-4 border-b">
              <div>
                <h2 className="font-semibold">Users who have booked</h2>
                <p className="text-xs text-slate-500 mt-1">
                  {bookedUsers.meal_date} · {bookedUsers.users.length} booking{bookedUsers.users.length === 1 ? '' : 's'}
                </p>
              </div>
              <button
                type="button"
                className="p-2 text-slate-500 hover:text-slate-900"
                aria-label="Close users who have booked"
                onClick={() => setBookedUsersOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="overflow-y-auto max-h-[65vh] p-4">
              {bookedUsers.users.length === 0 ? (
                <p className="text-sm text-slate-500">No users have booked a meal for today.</p>
              ) : (
                <div className="divide-y border rounded-md">
                  {bookedUsers.users.map((user, index) => (
                    <div key={user.id} className="flex items-center gap-3 p-3">
                      <div className="w-8 shrink-0 text-sm font-semibold text-slate-500">{index + 1}</div>
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-slate-900">
                          {user.preferred_name || user.full_name || user.email || user.id}
                        </div>
                        {user.preferred_name && user.full_name && (
                          <div className="text-xs text-slate-500">{user.full_name}</div>
                        )}
                        {user.email && <div className="text-xs text-slate-500">{user.email}</div>}
                      </div>
                      <div className="shrink-0 text-sm font-medium capitalize text-slate-700">
                        {user.choice === 'non_veg' ? 'Non-veg' : user.choice || 'Booked'}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="flex justify-end p-4 border-t">
              <button type="button" className="btn-secondary" onClick={() => setBookedUsersOpen(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <ForecastPanel />
    </div>
  );
}
