import { useEffect, useRef, useState } from 'react';
import { CalendarDays, Plus, ArrowLeft } from 'lucide-react';
import { defaultTiming as candidateTiming, weeklyPayloads, saveWeeklyBatch } from '../weeklySetupModel.js';
import { WeeklyDialog } from '../WeeklyDialog.jsx';
import { WeeklyTimingFields } from '../WeeklyTimingFields.jsx';
const weekdays = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const labels = { veg: 'Vegetarian', non_veg: 'Non-vegetarian', egg: 'Egg' };
const shiftLabel = (shift) => (shift === 'night' ? 'Dinner' : 'Lunch');
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const displayDate = (value) =>
  new Date(value + 'T12:00:00Z').toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
const blank = () => ({
  weekday: 1,
  shift: 'day',
  vendor_id: '',
  effective_from: today(),
  effective_to: '',
  expected_version: 0,
  lines: {},
  timing: candidateTiming('day'),
  dinnerTiming: candidateTiming('night'),
  useDefaultTiming: true,
  useDefaultDinnerTiming: true,
});
const category = (s) =>
  s.lifecycle === 'cancelled' || s.lifecycle === 'ended'
    ? 'history'
    : s.lifecycle ||
      (s.effective_from > today()
        ? 'upcoming'
        : s.effective_to && s.effective_to < today()
          ? 'history'
          : 'current');
function matchingWeekday(form) {
  if (!form.effective_to) return true;
  const from = new Date(form.effective_from + 'T12:00:00Z');
  const first = new Date(
    from.getTime() + ((form.weekday - (from.getUTCDay() || 7) + 7) % 7) * 86400000
  );
  return first.toISOString().slice(0, 10) <= form.effective_to;
}
export function WeeklyDefaultsView({ client, onNotice, onChanged, initialVendorId, onEditorChange }) {
  const [data, setData] = useState({ schedules: [], choices_by_weekday: {} });
  const [vendors, setVendors] = useState([]);
  const [tab, setTab] = useState('current');
  const [form, setForm] = useState(blank);
  const [editor, setEditor] = useState(false);
  const [savedId,setSavedId]=useState(null);
  useEffect(()=>{onEditorChange?.(editor);},[editor,onEditorChange]);
  const [reviewConfirmed,setReviewConfirmed]=useState(false);
  const [uncertain,setUncertain]=useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [action, setAction] = useState(null);
  const [details, setDetails] = useState(null);
  const [changeReason, setChangeReason] = useState('');
  const [endDate, setEndDate] = useState(today);
  const command = useRef(null);
  const editorRef = useRef(null);
  const returnPoint = useRef(null);
  const generation = useRef(0);
  const setupRequest=useRef(null);
  async function refresh() {
    const g = ++generation.current;
    const [weekly, businesses] = await Promise.all([client.weekly(), client.list()]);
    if (g !== generation.current) return;
    setData(weekly);
    setVendors(businesses.filter((v) => v.status === 'active'));
    setDetails((d) => (d ? weekly.schedules.find((s) => s.id === d.id) || null : null));
  }
  useEffect(() => {
    refresh()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
    return () => {
      generation.current++;
    };
  }, [client]);
  useEffect(() => {
    if (editor) {
      editorRef.current?.focus({preventScroll:true});
      editorRef.current?.scrollIntoView({block:'start',behavior:'instant'});
    }
  }, [editor]);
  useEffect(()=>{
    if(loading||!initialVendorId||setupRequest.current===initialVendorId)return;
    setupRequest.current=initialVendorId;
    const selected=vendors.find(v=>v.id===initialVendorId);
    if(!selected){setError('The selected vendor is not available for meal setup. Choose an active vendor from the directory.');return;}
    returnPoint.current={y:window.scrollY};
    setForm({...blank(),vendor_id:selected.id});
    setReviewConfirmed(false);setUncertain(false);setError('');setEditor(true);
  },[loading,initialVendorId,vendors]);
  function rememberList(event, schedule) {
    returnPoint.current = {element:event.currentTarget, scheduleId:schedule?.id, y:window.scrollY};
  }
  function returnToList() {
    const point=returnPoint.current;
    requestAnimationFrame(()=>{
      const row=point?.scheduleId ? document.querySelector(`[data-weekly-id="${point.scheduleId}"]`) : null;
      const target=point?.element?.isConnected ? point.element : row?.querySelector('button') || document.getElementById('weekly-tab-'+tab);
      target?.focus({preventScroll:true});
      if(point) window.scrollTo({top:point.y,behavior:'instant'});
    });
  }
  function closeDetails() {setDetails(null);returnToList();}
  function closeAction() {if(!busy){setAction(null);setError('');returnToList();}}
  function closeEditor() {setEditor(false);setForm(blank());setReviewConfirmed(false);returnToList();}

  const choices = data.choices_by_weekday[form.weekday] || [];
  function update(field, value) {
    setReviewConfirmed(false);
    setForm((f) => ({ ...f, [field]: value }));
    onNotice('');
  }
  function line(choice, field, value) {
    setReviewConfirmed(false);
    setForm((f) => ({
      ...f,
      lines: { ...f.lines, [choice]: { ...f.lines[choice], [field]: value } },
    }));
  }
  function edit(s) {
    setReviewConfirmed(false);
    setError('');
    setAction(null);
    setDetails(null);
    setEditor(true);
    setUncertain(false);
    onNotice('');
    setForm({
      ...s,
      useDefaultTiming: false,
      useDefaultDinnerTiming: false,
      effective_to: s.effective_to || '',
      expected_version: s.version,
      lines: Object.fromEntries(
        s.lines.map((l) => [
          l.choice,
          { rate: (l.rate_paise / 100).toFixed(2), extra: String(l.extra_qty) },
        ])
      ),
    });
    requestAnimationFrame(() => {editorRef.current?.focus({preventScroll:true});editorRef.current?.scrollIntoView({block:'start',behavior:'instant'});});
  }
  async function save(e) {
    e.preventDefault();
    setError('');
    onNotice('');
    if(!reviewConfirmed){setError('Review the schedule summary before saving.');return;}
    if (!matchingWeekday(form)) {
      setError(
        `The date range contains no ${weekdays[form.weekday]}. Choose dates that include the selected weekday.`
      );
      return;
    }
    setBusy(true);
    try {
      const results = await saveWeeklyBatch(weeklyPayloads(form, choices), body => client.saveWeekly(body));
      const result = results[0];
      setForm(blank());
      setEditor(false);
      setTab(category(result));
      setSavedId(result.id);
      returnPoint.current={...returnPoint.current,scheduleId:result.id,element:null};
      onNotice(results.length === 2 ? 'Lunch and Dinner defaults saved separately. Published history is unchanged.' : 'Weekly default saved. Published services keep their original rates and extras.');
      try { await refresh(); await onChanged?.(); } catch { setError('Defaults were saved, but the list could not refresh. Reload to review them; do not submit again.'); }
      returnToList();
    } catch (e) {
      if (e.saved?.length) {
        setForm(f => ({...f,shift:'night',timing:f.dinnerTiming,useDefaultTiming:f.useDefaultDinnerTiming}));
        setReviewConfirmed(false);
        onNotice('Lunch saved. Dinner was not confirmed. The form now contains Dinner only; Lunch will not be saved twice.');
      }
      setUncertain(Boolean(e.uncertain));
      setError(e.uncertain ? 'The save result is unknown. Reload and review existing defaults before trying again; a record may already have been saved.' : e.message);
      if (e.saved?.length || e.status === 409) await refresh().catch(() => {});
    } finally {
      setBusy(false);
    }
  }
  function openAction(s, kind) {
    setError('');
    setEditor(false);
    setAction({ schedule: s, kind });
    setChangeReason('');
    setEndDate(today());
    command.current = null;
    onNotice('');
  }
  async function confirm(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    onNotice('');
    const input = {
      action: action.kind,
      expected_version: action.schedule.version,
      reason: changeReason.trim(),
      ...(action.kind === 'end' ? { effective_to: endDate } : {}),
    };
    const signature = JSON.stringify([action.schedule.id, input]);
    if (command.current?.signature !== signature)
      command.current = { signature, key: crypto.randomUUID() };
    try {
      const result = await client.scheduleLifecycle(action.schedule.id, input, command.current.key);
      await refresh();
      setAction(null);
      returnToList();
      command.current = null;
      onNotice(
        `${input.action === 'end' ? 'Weekly default ends on ' + displayDate(result.effective_to) + '.' : 'Weekly default cancelled.'} Published history is preserved.${result.affected_draft_count ? ' ' + result.affected_draft_count + (result.affected_draft_count === 1 ? ' draft needs review.' : ' drafts need review.') : ''}`
      );
      await onChanged?.();
    } catch (e) {
      setError(e.message);
      if (e.status === 409) {
        await refresh().catch(() => {});
        setAction(null);
        returnToList();
        command.current = null;
      }
    } finally {
      setBusy(false);
    }
  }
  const timesConfirmed = Boolean(form.timing?.confirmed && (form.shift !== 'both' || form.dinnerTiming?.confirmed));
  const rows = data.schedules.filter((s) => category(s) === tab);
  return (
    <section className="vp-weekly" aria-label="Weekly vendor defaults">
      <div hidden={editor}>
      <div className="vp-weekly-heading">
        <div>
          <h2>Weekly defaults</h2>
          <p>
            Set the vendor and meal rates for each weekday. Review and publish daily counts from Daily meals.
          </p>
        </div>
        <button
          className="vp-primary"
          disabled={busy || loading}
          onClick={(event) => {
            rememberList(event);
            setDetails(null);
            setForm(blank());
            setReviewConfirmed(false);
            setError('');
            setAction(null);
            setEditor(true);
    setUncertain(false);
            onNotice('');
          }}
        >
          <Plus size={16} aria-hidden="true" /> Create weekly default
        </button>
      </div>
      {error && !action && (
        <p role="alert" className="vp-error">
          {error}
        </p>
      )}
      <div className="vp-weekly-tabs" role="tablist" aria-label="Weekly default status">
        {['current', 'upcoming', 'history'].map((value, i) => (
          <button
            type="button"
            role="tab"
            id={'weekly-tab-' + value}
            aria-controls="weekly-panel"
            aria-selected={tab === value}
            tabIndex={tab === value ? 0 : -1}
            key={value}
            disabled={busy}
            onClick={() => setTab(value)}
            onKeyDown={(e) => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
              e.preventDefault();
              const next =
                e.key === 'Home'
                  ? 0
                  : e.key === 'End'
                    ? 2
                    : (i + (e.key === 'ArrowRight' ? 1 : 2)) % 3;
              const v = ['current', 'upcoming', 'history'][next];
              setTab(v);
              document.getElementById('weekly-tab-' + v)?.focus();
            }}
          >
            {value[0].toUpperCase() + value.slice(1)}{' '}
            <span>{data.schedules.filter((s) => category(s) === value).length}</span>
          </button>
        ))}
      </div>
      <div
        id="weekly-panel"
        role="tabpanel"
        aria-labelledby={'weekly-tab-' + tab}
        className="vp-card vp-weekly-list"
      >
        {loading ? (
          <p>Loading weekly defaults…</p>
        ) : rows.length ? (
          <div className="vp-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Day / meal</th>
                  <th>Vendor</th>
                  <th>Effective dates</th>
                  <th>
                    <span className="vp-sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.id} data-weekly-id={s.id} className={savedId===s.id?'v2-weekly-saved':''}>
                    <td>
                      <strong>{weekdays[s.weekday]}</strong>
                      <span className="vp-table-sub">{shiftLabel(s.shift)}</span>
                    </td>
                    <td>
                      {s.vendor_name}
                      {s.vendor_status === 'inactive' && (
                        <span className="vp-weekly-warning">Vendor inactive</span>
                      )}
                      {s.cancelled_at && <span className="vp-weekly-badge">Cancelled</span>}
                      {!s.cancelled_at && s.lifecycle === 'ended' && (
                        <span className="vp-weekly-badge">Ended</span>
                      )}
                      {s.affected_draft_count > 0 && (
                        <span className="vp-weekly-warning">
                          {s.affected_draft_count} draft{s.affected_draft_count === 1 ? '' : 's'}{' '}
                          need review
                        </span>
                      )}
                    </td>
                    <td>
                      {displayDate(s.effective_from)}
                      {s.first_service_date && s.first_service_date !== s.effective_from && (
                        <span className="vp-table-sub">
                          First service: {displayDate(s.first_service_date)}
                        </span>
                      )}
                      <span className="vp-table-sub">
                        {s.effective_to ? 'Through ' + displayDate(s.effective_to) : 'No end date'}
                      </span>
                    </td>
                    <td>
                      <div className="vp-weekly-row-actions">
                        <button
                          className="vp-quiet"
                          onClick={(event) => {rememberList(event,s);setDetails(s);}}
                        >
                          View details
                        </button>
                        {tab !== 'history' && (
                          <>
                            <button className="vp-quiet" disabled={busy} onClick={(event) => {rememberList(event,s);edit(s);}}>
                              Edit default
                            </button>
                            <button
                              className="vp-quiet"
                              disabled={busy}
                              onClick={(event) => {rememberList(event,s);openAction(s, tab === 'upcoming' ? 'cancel' : 'end');}}
                            >
                              {tab === 'upcoming' ? 'Cancel default' : 'End default'}
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="vp-weekly-empty">
            <CalendarDays size={26} aria-hidden="true" />
            <h3>
              {tab === 'current'
                ? 'No current weekly defaults'
                : tab === 'upcoming'
                  ? 'No upcoming weekly defaults'
                  : 'No historical weekly defaults'}
            </h3>
            <p>
              {tab === 'current'
                ? 'Add a default for your regular meal service, or review upcoming arrangements.'
                : tab === 'upcoming'
                  ? 'Future arrangements will appear here.'
                  : 'Ended and cancelled defaults stay here for reference.'}
            </p>
          </div>
        )}
      </div>
      </div>
      {details && (
        <WeeklyDialog title="Weekly default details" details onClose={closeDetails}>
          <p className="v2-weekly-dialog-context"><strong>{weekdays[details.weekday]} · {shiftLabel(details.shift)}</strong><span>{details.vendor_name}</span></p>
          <dl className="v2-review-facts">
            <div><dt>Effective dates</dt><dd>{displayDate(details.effective_from)}{details.effective_to ? ' – '+displayDate(details.effective_to) : ' · No end date'}</dd></div>
            <div><dt>Status</dt><dd>{details.lifecycle || category(details)} · Version {details.version}</dd></div>
          </dl>
          <h4>Pricing and billable extras</h4>
          <ul className="v2-review-prices">{details.lines.map(l=><li key={l.choice}><span>{labels[l.choice]}</span><strong>₹{(l.rate_paise/100).toFixed(2)} / meal</strong><span>{l.extra_qty} billable extras</span></li>)}</ul>
          {details.timing && <section className="v2-weekly-detail-times" aria-label="Saved operational times"><h4>Operational times · IST</h4><dl>
            <div><dt>Review opens</dt><dd>{details.timing.publish_time} · {details.timing.publish_day_offset===-1?'previous day':'meal date'}</dd></div>
            <div><dt>Owner response</dt><dd>{details.timing.response_time} · {details.timing.response_day_offset===-1?'previous day':'meal date'}</dd></div>
            <div><dt>Meal service</dt><dd>{details.timing.start_time}–{details.timing.end_time}</dd></div>
          </dl></section>}
          {details.cancellation_reason && <p>Cancellation reason: {details.cancellation_reason}</p>}
          <p className="vp-help">{details.vendor_status==='inactive'?'This vendor is inactive. Choose an active vendor before creating or publishing a new service.':'These are schedule settings. Published counts retain their own snapshot.'}</p>
          <footer className="v2-weekly-dialog-actions"><button type="button" className="vp-quiet" onClick={closeDetails}>Close</button>{category(details)!=='history' && <button type="button" className="vp-primary" onClick={()=>edit(details)}>Edit default</button>}</footer>
        </WeeklyDialog>
      )}
      {action && (
        <WeeklyDialog title={action.kind === 'end' ? 'End weekly default' : 'Cancel future default'} busy={busy} onClose={closeAction}>
          {error && <p role="alert" className="vp-error">{error}</p>}
          <p>
            {weekdays[action.schedule.weekday]} · {shiftLabel(action.schedule.shift)} ·{' '}
            {action.schedule.vendor_name}
          </p>
          <p>
            Published counts, scans and invoices will not change. Existing drafts need review before
            publication; no service is silently deleted.
          </p>
          <p className="vp-help">{action.kind==='end'?'This default applies through the selected last date.':'This removes the upcoming default from future scheduling.'}</p>
          <form onSubmit={confirm}>
            <fieldset disabled={busy} className="vp-weekly-fields">
              {action.kind === 'end' && (
                <label>
                  Last applicable date
                  <input
                    type="date"
                    required
                    min={today()}
                    max={action.schedule.effective_to || undefined}
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                  />
                </label>
              )}
              <label>
                Change reason
                <textarea
                  required
                  minLength={3}
                  maxLength={500}
                  value={changeReason}
                  onChange={(e) => setChangeReason(e.target.value)}
                />
              </label>
              <div className="vp-actions">
                <button className="vp-primary" disabled={busy || changeReason.trim().length < 3}>
                  {busy
                    ? 'Saving…'
                    : action.kind === 'end'
                      ? 'Confirm end date'
                      : 'Confirm cancellation'}
                </button>
                <button type="button" className="vp-quiet" onClick={closeAction}>
                  Keep default
                </button>
              </div>
            </fieldset>
          </form>
        </WeeklyDialog>
      )}
      {editor && (
        <section className="vp-card vp-weekly-editor v2-weekly-focused-editor" aria-label="Weekly default editor">
          <button className="vp-quiet v2-weekly-back" type="button" disabled={busy} onClick={closeEditor}><ArrowLeft size={17} aria-hidden="true"/>Back to weekly defaults</button>
          {error&&<p role="alert" className="vp-error">{error}</p>}
          <h3 tabIndex={-1} ref={editorRef}>
            {form.id ? `Edit weekly default — ${weekdays[form.weekday]} · ${shiftLabel(form.shift)}` : 'Create weekly default'}
          </h3>
          {form.id && <p className="v2-weekly-editor-context">{form.vendor_name} · {displayDate(form.effective_from)}{form.effective_to?' – '+displayDate(form.effective_to):' · No end date'}</p>}
          <p className="vp-help">
            Rates and timing changes affect future drafts. To replace a vendor, end or cancel this
            default and add a new one. Current date ranges change only through End default.
            Published history stays preserved.
          </p>
          <form onSubmit={save}>
            <fieldset disabled={busy} className="vp-weekly-fields">
              <fieldset className="v2-setup-section"><legend>1. When is the meal?</legend><div className="vp-field-pair">
                <label>
                  Weekday
                  <select
                    disabled={Boolean(form.id)}
                    value={form.weekday}
                    onChange={(e) => {
                      update('weekday', Number(e.target.value));
                      update('lines', {});
                    }}
                  >
                    {weekdays.slice(1).map((d, i) => (
                      <option key={d} value={i + 1}>
                        {d}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Shift
                  <select
                    disabled={Boolean(form.id)}
                    value={form.shift}
                    onChange={(e) => {
                      update('shift', e.target.value);
                      update('timing', candidateTiming(e.target.value === 'both' ? 'day' : e.target.value));
                      update('useDefaultTiming', true);
                    }}
                  >
                    <option value="day">Lunch</option>
                    <option value="night">Dinner</option>
                    {!form.id && <option value="both">Both Lunch and Dinner</option>}
                  </select>
                </label>
              </div>
              <div className="vp-field-pair">
                <label>
                  Effective from
                  <input
                    type="date"
                    required
                    disabled={Boolean(form.id) && form.lifecycle === 'current'}
                    value={form.effective_from}
                    onChange={(e) => update('effective_from', e.target.value)}
                  />
                </label>
                <label>
                  Effective through (optional)
                  <input
                    type="date"
                    min={form.effective_from}
                    disabled={Boolean(form.id) && form.lifecycle === 'current'}
                    value={form.effective_to}
                    onChange={(e) => update('effective_to', e.target.value)}
                  />
                </label>
              </div>
              </fieldset>
              <fieldset className="v2-setup-section"><legend>2. Who supplies it?</legend>{form.shift === 'both' && <p className="vp-help">This adds two separate defaults with the same vendor, dates and prices. To use different vendors or prices, add Lunch and Dinner individually.</p>}              <label>
                Vendor business
                <select
                  required
                  disabled={Boolean(form.id)}
                  value={form.vendor_id}
                  onChange={(e) => update('vendor_id', e.target.value)}
                >
                  <option value="">Choose vendor</option>
                  {form.id && !vendors.some((v) => v.id === form.vendor_id) && (
                    <option value={form.vendor_id}>{form.vendor_name} · inactive</option>
                  )}
                  {vendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} · {v.owner?.email}
                    </option>
                  ))}
                </select>
              </label>
              </fieldset>
              <fieldset className="v2-setup-section">
                <legend>3. Pricing and billable extras</legend>
                {choices.map((choice) => (
                  <div key={choice} className="vp-field-pair">
                    <label>
                      {labels[choice]} rate (₹)
                      <input
                        inputMode="decimal"
                        required
                        placeholder="0.00"
                        value={form.lines[choice]?.rate || ''}
                        onChange={(e) => line(choice, 'rate', e.target.value)}
                      />
                    </label>
                    <label>
                      {labels[choice]} extras
                      <input
                        type="number"
                        min="0"
                        max="1000000"
                        step="1"
                        required
                        placeholder="Enter 0 if none"
                        value={form.lines[choice]?.extra ?? ''}
                        onChange={(e) => line(choice, 'extra', e.target.value)}
                      />
                    </label>
                  </div>
                ))}
              </fieldset>
              <fieldset>
                <legend>4. Release and service times · IST</legend>
                <p className="vp-help">
                  When automatic publication is enabled, the publication time starts the manual review window. The cutoff is shown in Daily meals; set the owner response deadline after that cutoff and its late grace. Existing cron is unchanged.
                </p>
                <WeeklyTimingFields shift={form.shift === 'night' ? 'night' : 'day'} value={form.timing} useDefault={form.useDefaultTiming} onDefault={v=>update('useDefaultTiming',v)} onChange={v=>update('timing',v)} prefix={form.shift === 'both' ? 'Lunch' : ''}/>
                {form.shift === 'both' && <WeeklyTimingFields shift="night" value={form.dinnerTiming} useDefault={form.useDefaultDinnerTiming} onDefault={v=>update('useDefaultDinnerTiming',v)} onChange={v=>update('dinnerTiming',v)} prefix="Dinner"/>}
              </fieldset>
              <section className="v2-schedule-summary" aria-label="Review weekly schedule">
                <h3>Review before saving</h3>
                <dl className="v2-review-facts">
                  <div><dt>Meal</dt><dd>{weekdays[form.weekday]} · {form.shift === 'both' ? 'Lunch and Dinner' : shiftLabel(form.shift)}</dd></div>
                  <div><dt>Supplier</dt><dd>{vendors.find(v=>v.id===form.vendor_id)?.name||form.vendor_name||'Not selected yet'}</dd></div>
                  <div className="v2-review-dates"><dt>Effective dates</dt><dd>{form.effective_from ? displayDate(form.effective_from) : 'Choose a start date'}{form.effective_to?' – '+displayDate(form.effective_to):' · No end date'}</dd></div>
                </dl>
                <ul className="v2-review-prices">{choices.map(choice=><li key={choice}><span>{labels[choice]}</span><strong>{form.lines[choice]?.rate ? '₹'+form.lines[choice].rate+' / meal' : 'Rate not entered'}</strong><span>{form.lines[choice]?.extra !== undefined && form.lines[choice]?.extra !== '' ? form.lines[choice].extra+' billable extras' : 'Extras not entered'}</span></li>)}</ul>
                <div className="v2-review-timings">{(form.shift==='both'?[['Lunch',form.timing],['Dinner',form.dinnerTiming]]:[[shiftLabel(form.shift),form.timing]]).map(([name,timing])=><section key={name} aria-label={name+' reviewed times'}><h4>{name} · IST</h4><dl><div><dt>Review opens</dt><dd>{timing.publish_time} <span>{timing.publish_day_offset===-1?'previous day':'meal date'}</span></dd></div><div><dt>Owner response</dt><dd>{timing.response_time} <span>{timing.response_day_offset===-1?'previous day':'meal date'}</span></dd></div><div><dt>Meal service</dt><dd>{timing.start_time}–{timing.end_time}</dd></div></dl></section>)}</div>
                <p className="v2-review-note">Changes apply to this weekly default. Published service history stays unchanged.</p>
                <label className="vp-checkbox"><input type="checkbox" required checked={reviewConfirmed} onChange={e=>setReviewConfirmed(e.target.checked)}/>I reviewed the vendor, dates, pricing and service times</label>
              </section>
              <div className="v2-weekly-footer">
                {!timesConfirmed && <p className="vp-help" role="status">Confirm {form.shift === 'both' ? 'Lunch and Dinner' : shiftLabel(form.shift)} times above before saving.</p>}
                <div className="v2-weekly-save-actions">
                  <button className="vp-quiet" type="button" onClick={closeEditor}>Cancel edit</button>
                  <button className="vp-primary" disabled={busy || !choices.length || !reviewConfirmed || !timesConfirmed || uncertain}>
                    {busy ? 'Working…' : form.shift === 'both' ? 'Save Lunch and Dinner defaults' : 'Save weekly default'}
                  </button>
                </div>
              </div>
            </fieldset>
          </form>
        </section>
      )}
    </section>
  );
}
