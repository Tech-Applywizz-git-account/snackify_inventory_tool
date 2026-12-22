import {OwnerServiceHistory} from '../OwnerServiceHistory.jsx';
import {OwnerStaffCheckins} from './OwnerStaffCheckins.jsx';
import {ServiceStaffPanel} from './ServiceStaffPanel.jsx';
import {readServiceReturnContext} from './serviceStaffLinks.js';
import {workspaceFilters} from '../../workspaceFilters.js';
import {validDate} from '../policy.js';
const serviceDateRange=()=>{const date=new URLSearchParams(globalThis.location?.search).get('date');return validDate(date)?{from:date,to:date}:workspaceFilters(0);};
import { WeeklyDefaultsView } from './WeeklyDefaultsView.jsx';
import { useVendorIdentity } from '../../VendorNavigation.jsx';
import { Link, useSearchParams } from '../Links.jsx';
import { DateToolbar, ServiceSteps } from '../TaskTools.jsx';
import { CountEmailStatus } from './CountEmailStatus.jsx';
import { DeliveryHistory } from './DeliveryViews.jsx';
import { Fragment, useEffect, useRef, useState } from 'react';
import {RefreshCw,ChevronDown,ArrowRight,CalendarDays,ScanLine} from 'lucide-react';
import {validRange} from '../dailyOperationsModel.js';
import {dateLabel} from '../dailyOperationsPresentation.js';
import { VendorFrame } from './Views.jsx';
const weekdays = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const labels = { veg: 'Vegetarian', non_veg: 'Non-vegetarian', egg: 'Egg' };
const shiftLabel = (shift) => (shift === 'night' ? 'Dinner' : 'Lunch');
const money = (paise) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const plusDays = (date, days) =>
  new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
const instant = (value) =>
  new Date(value).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  }) + ' IST';
const status = (s) =>
  !s.current_revision
    ? 'Draft'
    : s.current_revision.response_status === 'accepted'
      ? 'Accepted'
      : s.current_revision.response_status === 'rejected'
        ? 'Rejected'
        : Date.now() > Date.parse(s.current_revision.response_due_at)
          ? 'Response overdue'
          : 'Awaiting response';
function ErrorText({ error }) {
  return error ? (
    <p className="vp-error" role="alert">
      {error}
    </p>
  ) : null;
}
function CountLines({ lines, totalLabel='Prepare' }) {
  return (
    <div className="vp-table-wrap">
      <table className="vp-count-table">
        <thead>
          <tr>
            <th>Choice</th>
            <th>Booked</th>
            <th>Extras</th>
            <th>{totalLabel}</th>
            <th>Rate</th>
            <th>Amount</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.choice}>
              <td>{labels[line.choice]}</td>
              <td>{line.booked_qty}</td>
              <td>{line.extra_qty}</td>
              <td>
                <strong>{line.final_qty}</strong>
              </td>
              <td>{money(line.unit_rate_paise)}</td>
              <td>{money(line.line_total_paise)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function FulfilmentHistory({ progress }) {
  if (!progress) return null;
  const label = { not_started: 'Not started', preparing: 'Preparing', dispatched: 'Dispatched' };
  return (
    <section className="vp-fulfilment" aria-label="Preparation and dispatch">
      <h3>Preparation and dispatch</h3>
      <p>
        Owner status: <strong>{label[progress.status]}</strong>
      </p>
      {progress.events.length > 0 && (
        <ol aria-label="Fulfilment history">
          {progress.events.map((event) => (
            <li key={event.id}>
              <strong>{label[event.status]}</strong> ·{' '}
              <time dateTime={event.occurred_at}>{instant(event.occurred_at)}</time>
              <span className="vp-help"> · Recorded by vendor owner</span>
            </li>
          ))}
        </ol>
      )}
      <p className="vp-help">
        Dispatch records the owner's update. Delivery confirmation and billing are separate.
      </p>
    </section>
  );
}
function ServiceStageSummary({service,responseState}) {
  const revision=service.current_revision;
  const response={accepted:'Accepted',rejected:'Rejected',overdue:'Response overdue',awaiting:'Awaiting response',pending:'Awaiting response'};
  const preparation={not_started:'Not started',preparing:'Preparing',dispatched:'Dispatched'};
  const delivery={pending:'Pending confirmation',delivered:'Delivered',not_delivered:'Not delivered'};
  const facts=[['Vendor response',response[responseState||revision?.response_status]||'Awaiting response',responseState||revision?.response_status],['Preparation',preparation[revision?.fulfilment?.status]||'Not started',revision?.fulfilment?.status],['Office delivery',delivery[service.delivery?.status]||'Pending confirmation',service.delivery?.status]];
  return <section className="v2-activity-summary" aria-label="Service stage summary">{facts.map(([label,value,state])=><div key={label}><span>{label}</span><strong className={'v2-stage-badge '+(['rejected','not_delivered'].includes(state)?'is-danger':state==='overdue'?'is-warning':['accepted','delivered'].includes(state)?'is-success':'')}>{value}</strong></div>)}</section>;
}
function PreviousRevisions({ service }) {
  if (service.revisions.length < 2) return null;
  return (
    <details className="vp-history">
      <summary>Previous revisions</summary>
      {service.revisions
        .filter((r) => r.id !== service.current_revision.id)
        .map((r) => (
          <div key={r.id}>
            <h3>
              Revision {r.revision_no} · {r.response_status} · superseded
            </h3>
            <CountLines lines={r.lines} />
            <FulfilmentHistory progress={r.fulfilment} />
          </div>
        ))}
    </details>
  );
}
function RevisionSummary({ service, compact=false }) {
  return (
    <>
      <div className="vp-welcome v2-owner-response-status">
        {!compact&&<h2>{service.meal_date} · {shiftLabel(service.shift)}</h2>}
        <span className="vp-badge">{status(service)}</span>
        {compact&&<span className="v2-muted">Response due {instant(service.response_due_at)}</span>}
      </div>
      {!compact&&<p className="vp-muted">{service.vendor_name} · Response due {instant(service.response_due_at)}</p>}
      {service.current_revision ? (
        <>
          <p className="vp-help">
            Revision {service.current_revision.revision_no} · Published{' '}
            {instant(service.current_revision.published_at)}
          </p>
          <CountLines lines={service.current_revision.lines} />
          {!compact&&<><FulfilmentHistory progress={service.current_revision.fulfilment}/><DeliveryHistory delivery={service.delivery}/></>}
          <p className="vp-count-total">
            Preparation total:{' '}
            <strong>
              {service.current_revision.lines.reduce((a, l) => a + l.final_qty, 0)} meals
            </strong>{' '}
            · Agreed amount:{' '}
            <strong>
              {money(service.current_revision.lines.reduce((a, l) => a + l.line_total_paise, 0))}
            </strong>
          </p>
        </>
      ) : (
        <p className="vp-muted">
          Draft only. The owner will see this service after a count is published.
        </p>
      )}
    </>
  );
}
export function AdminAllocation({
  client,
  onLogout,
  backHref = '/vendor-admin',
  embedded = false,
  showWeekly = true,
  initialService = null,
  onServiceChanged,
  onBusyChange,
  taskLayout = false,
  taskResponse,
}) {
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [activeTab,setActiveTab]=useState('count');
  const [emailBusy,setEmailBusy]=useState(false);
  useEffect(()=>{onBusyChange?.(busy||emailBusy);},[busy,emailBusy,onBusyChange]);
  useEffect(()=>()=>onBusyChange?.(false),[onBusyChange]);
  const [mealDate, setMealDate] = useState(initialService?.meal_date || plusDays(today(), 1));
  const [mealShift, setMealShift] = useState(initialService?.shift || 'day');
  const [service, setService] = useState(initialService);
  const [preview, setPreview] = useState(null);
  const [previewUpdatedAt,setPreviewUpdatedAt]=useState(null);
  const [countsReviewed,setCountsReviewed]=useState(false);
  const [reason, setReason] = useState('');
  const requestKey = useRef(null);
  const dailyGeneration = useRef(0);
  const serviceRef = useRef(null);
  serviceRef.current = service;
  useEffect(
    () => () => {
      dailyGeneration.current++;
    },
    []
  );
  function adopt(result, generation) {
    if (dailyGeneration.current !== generation) return false;
    serviceRef.current = result;
    setService(result);
    return true;
  }
  function clearSelection() {
    dailyGeneration.current++;
    serviceRef.current = null;
    setService(null);
    setPreview(null);
    setBusy(false);
    setError('');
    setNotice('');
    setReason('');
    requestKey.current = null;
  }
  async function load(refreshDefaults = false) {
    const generation = ++dailyGeneration.current;
    const selected = service;
    setBusy(true);
    setError('');
    setNotice('');
    setPreview(null);
    setCountsReviewed(false);
    requestKey.current = null;
    try {
      const result = await client.materialize({
        meal_date: mealDate,
        shift: mealShift,
        ...(refreshDefaults ? { refresh: true, expected_version: selected.version } : {}),
      });
      if (!adopt(result, generation)) return;
      await onServiceChanged?.(result);
      if (taskLayout && refreshDefaults) {
        const reviewed = await client.previewCount(result.id);
        if (adopt(reviewed.service,generation)) {
          setPreview(reviewed.counts);
          setPreviewUpdatedAt(new Date().toISOString());
        }
      }
    } catch (e) {
      if (dailyGeneration.current === generation) {
        if (!refreshDefaults) adopt(null, generation);
        setError(e.message);
      }
    } finally {
      if (dailyGeneration.current === generation) setBusy(false);
    }
  }
  async function review() {
    if(taskLayout){setPreview(null);setCountsReviewed(false);}
    const generation = ++dailyGeneration.current;
    const selected = service;
    setBusy(true);
    setError('');
    try {
      const r = await client.previewCount(selected.id);
      if (adopt(r.service, generation)) {
        setPreview(r.counts);
        setPreviewUpdatedAt(new Date().toISOString());
        requestKey.current = null;
      }
    } catch (e) {
      if (dailyGeneration.current === generation) setError(e.message);
    } finally {
      if (dailyGeneration.current === generation) setBusy(false);
    }
  }
  async function publish() {
    if (!preview || service.current_revision?.response_status==='accepted'
      || (taskLayout ? (!countsReviewed || !service.publication_window?.open) : !reason.trim())) return;
    const generation = ++dailyGeneration.current;
    const selected = service;
    setBusy(true);
    setError('');
    setNotice('');
    requestKey.current ??= crypto.randomUUID();
    try {
      const taskReason=selected.current_revision?'Reviewed and confirmed a corrected meal count':'Reviewed and confirmed next-day meal count';
      await client.publishCount(
        selected.id,
        { expected_version: selected.version, expected_counts: preview, reason: taskLayout ? taskReason : reason.trim() },
        requestKey.current
      );
      if (dailyGeneration.current !== generation) return;
      const current = await client.previewCount(selected.id);
      if (adopt(current.service, generation)) {
        setPreview(null);
        setReason('');
        requestKey.current = null;
        setNotice(selected.current_revision?'Corrected count published for vendor review.':'Count published to the owner portal.');
        await onServiceChanged?.(current.service);
      }
    } catch (e) {
      if (dailyGeneration.current !== generation) return;
      setError(e.message);
      if (e.status === 409) {
        setPreview(null);
        requestKey.current = null;
        const current = await client.previewCount(selected.id).catch(() => null);
        if (current && adopt(current.service, generation))
          await onServiceChanged?.(current.service);
      }
    } finally {
      if (dailyGeneration.current === generation) setBusy(false);
    }
  }
  useEffect(()=>{if(taskLayout&&initialService?.id&&!initialService.current_revision)review();},[taskLayout,initialService?.id]);
  const canReviewCorrection=taskLayout && service?.current_revision
    && service.current_revision.response_status!=='accepted' && service.publication_window?.open;
  function tabKey(event,index){
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();const tabs=['count','activity','email'];
    const next=event.key==='Home'?0:event.key==='End'?2:(index+(event.key==='ArrowRight'?1:2))%3;
    if(busy||emailBusy)return;setActiveTab(tabs[next]);document.getElementById('service-tab-'+tabs[next])?.focus();
  }
  const Frame = embedded ? Fragment : VendorFrame;
  const frameProps = embedded
    ? {}
    : {
        title: 'Weekly allocation and counts',
        admin: true,
        onLogout,
        backHref,
        backLabel: 'Back to vendor businesses',
      };
  return (
    <Frame {...frameProps}>
      {!embedded && (
        <p className="vp-page-description">
          One vendor per meal date and shift, covering every offered choice.
        </p>
      )}
      <ErrorText error={error} />
      {notice && (
        <p className="vp-success" role="status">
          {notice}
        </p>
      )}
      {showWeekly && (
        <WeeklyDefaultsView
          client={client}
          onNotice={setNotice}
          onChanged={async () => {
            const selected = service;
            const generation = dailyGeneration.current;
            if (!selected || selected.current_revision || serviceRef.current?.id !== selected.id)
              return;
            try {
              const current = await client.previewCount(selected.id);
              if (serviceRef.current?.id === selected.id && adopt(current.service, generation))
                setPreview(null);
            } catch (e) {
              if (dailyGeneration.current === generation) setError(e.message);
            }
          }}
        />
      )}
      <div className={embedded ? 'vp-count-editor' : 'vp-weekly-counts'}>
        <div className="vp-stack">
          <section className="vp-card">
            {!taskLayout&&<h2>{embedded ? 'Review and publish meal counts' : 'Service count publication'}</h2>}
            {!embedded && (
              <div className="vp-field-pair">
                <label>
                  Meal date
                  <input
                    type="date"
                    required
                    value={mealDate}
                    onChange={(e) => {
                      setMealDate(e.target.value);
                      clearSelection();
                    }}
                  />
                </label>
                <label>
                  Meal shift
                  <select
                    value={mealShift}
                    onChange={(e) => {
                      setMealShift(e.target.value);
                      clearSelection();
                    }}
                  >
                    <option value="day">Lunch</option>
                    <option value="night">Dinner</option>
                  </select>
                </label>
              </div>
            )}
            {!taskLayout&&<button className="vp-primary vp-top-gap" disabled={busy} onClick={() => load()}>
              {embedded ? 'Reload service' : 'Load service'}
            </button>}
            {service && (
              <div className="vp-service-detail">
                {service.schedule_needs_review && (
                  <p role="alert" className="vp-report-warning">
                    {service.schedule_issue}
                  </p>
                )}
                {!taskLayout&&<><RevisionSummary service={service}/><PreviousRevisions service={service}/>{service.current_revision&&<CountEmailStatus key={service.current_revision.id} client={client} service={service}/>}</>}
                {taskLayout&&<>
                  {service.current_revision?.response_status==='rejected'&&<div className="v2-count-rejection" role="alert"><strong>Vendor rejected this count</strong><p>{service.current_revision.response_reason||'Review the vendor response before taking action.'}</p></div>}
                  <div className="v2-service-tabs" role="tablist" aria-label="Meal service details">{['count','activity','email'].map((tab,index)=><button key={tab} id={'service-tab-'+tab} type="button" role="tab" aria-selected={activeTab===tab} aria-controls={'service-panel-'+tab} tabIndex={activeTab===tab?0:-1} disabled={busy||emailBusy} onClick={()=>setActiveTab(tab)} onKeyDown={event=>tabKey(event,index)}>{tab[0].toUpperCase()+tab.slice(1)}</button>)}</div>
                </>}
                <div className={taskLayout?'v2-service-tab-content':undefined} role={taskLayout?'tabpanel':undefined} id={taskLayout?'service-panel-count':undefined} aria-labelledby={taskLayout?'service-tab-count':undefined} hidden={taskLayout&&activeTab!=='count'}>
                  {taskLayout&&<section className="v2-count-snapshot" aria-label="Count snapshot"><header><h2>{service.current_revision?'Published count':'Review draft count'}</h2>{service.current_revision&&<span className="vp-badge">Revision {service.current_revision.revision_no}</span>}</header>
                    {service.current_revision?<><dl className="v2-count-dates"><div><dt>Released</dt><dd>{instant(service.current_revision.published_at)}</dd></div><div><dt>Vendor response due</dt><dd>{instant(service.current_revision.response_due_at)}</dd></div></dl><CountLines totalLabel="Total" lines={service.current_revision.lines}/><p className="v2-count-snapshot-total"><strong>{service.current_revision.lines.reduce((n,l)=>n+l.final_qty,0)} meals</strong><span>Agreed amount {money(service.current_revision.lines.reduce((n,l)=>n+l.line_total_paise,0))}</span></p></>:<p className="vp-help">Not released to the vendor. Review current employee bookings and the billable extras before publishing.</p>}
                  </section>}
                <div className="vp-actions">
                  {!service.current_revision && (!taskLayout||service.schedule_needs_review) && (
                    <button className="vp-quiet" disabled={busy} onClick={() => load(true)}>
                      Refresh weekly defaults
                    </button>
                  )}
                  {!taskLayout&&<button className="vp-quiet" disabled={busy} onClick={review}>
                    Review current count
                  </button>}
                  {canReviewCorrection&&<button className="vp-quiet" disabled={busy} onClick={review}>
                    Review count correction
                  </button>}
                </div>
                {taskLayout&&!service.current_revision&&<div className="v2-booking-review-heading"><div><h3>Current employee bookings</h3>{preview&&previewUpdatedAt&&<p>Updated at {instant(previewUpdatedAt)}</p>}{busy&&<p role="status">Refreshing booking counts…</p>}</div><button type="button" className="vp-quiet" disabled={busy} aria-label="Refresh booking counts" title="Refresh booking counts" onClick={review}><RefreshCw size={17} aria-hidden="true"/></button></div>}
                {preview && (
                  <>
                    {service.release?.enabled&&<section className="vp-fulfilment" aria-label="Count release timing">
                      <h3>Manual review and automatic publication</h3>
                      {service.release.automatic_at&&<p>Automatic cutoff: {instant(service.release.automatic_at)}</p>}
                      <p>{service.current_revision?.response_status==='accepted'?'Vendor accepted this count. Ordinary publication is locked.':service.release.state==='ready_for_review'?'Ready for review. You can publish now; automation skips an already published service.':service.release.state==='published'?'Published. Corrections before acceptance create a new revision.':service.release.reason||'Waiting for the configured publication window.'}</p>
                    </section>}
                    {(!taskLayout||service.current_revision)&&<h3>Current employee bookings</h3>}
                    <CountLines
                      totalLabel={taskLayout?'Total':'Prepare'}
                      lines={service.lines.map((l) => ({
                        choice: l.choice,
                        booked_qty: preview[l.choice],
                        extra_qty: l.extra_qty,
                        final_qty: preview[l.choice] + l.extra_qty,
                        unit_rate_paise: l.rate_paise,
                        line_total_paise: (preview[l.choice] + l.extra_qty) * l.rate_paise,
                      }))}
                    />
                    <div className={taskLayout?'v2-count-publish':undefined}>
                    {!taskLayout&&<label>
                      Publication reason
                      <input
                        required
                        minLength={3}
                        maxLength={500}
                        value={reason}
                        onChange={(e) => {
                          setReason(e.target.value);
                          requestKey.current = null;
                        }}
                      />
                    </label>}
                    {taskLayout&&<label className="vp-checkbox v2-refreshed-count-confirmation"><input type="checkbox" checked={countsReviewed} onChange={event=>setCountsReviewed(event.target.checked)}/>I confirm the meal counts and billable extras are correct</label>}
                    <p className="vp-help">{taskLayout ? (service.publication_window?.open ? (service.current_revision?'Publishing a correction asks the vendor to respond to the new revision.':'Submit the reviewed count to make it available to the vendor.') : service.publication_window ? `Review opens ${instant(service.publication_window.opens_at)} and closes at the vendor response deadline. Refresh booking counts to check availability.` : "Refresh booking counts to check publication availability.") : "Publishing makes this revision visible in the owner portal. Revised counts require a fresh owner response."}</p>
                    <button
                      className="vp-primary"
                      disabled={busy || service.current_revision?.response_status==='accepted' || (taskLayout ? (!countsReviewed || !service.publication_window?.open) : reason.trim().length < 3) || service.schedule_needs_review || (service.release?.enabled && ((!service.current_revision && service.release.state!=='ready_for_review') || service.current_revision?.response_status==='accepted'))}
                      onClick={publish}
                    >
                      {taskLayout?(service.current_revision?'Publish corrected count':'Submit count'):service.release?.enabled?'Publish now':'Publish count'}
                    </button>
                    </div>
                  </>
                )}
                </div>
                {taskLayout&&<>
                  <section className="v2-service-tab-content" role="tabpanel" id="service-panel-activity" aria-labelledby="service-tab-activity" hidden={activeTab!=='activity'}>
                    <h2>Service activity</h2>
                    {service.current_revision?<><ServiceStageSummary service={service} responseState={service.current_revision?.id===initialService?.current_revision?.id?taskResponse:undefined}/><p className="v2-activity-explanation">Vendor preparation and office delivery are separate records.</p><div className="v2-activity-timeline"><FulfilmentHistory progress={service.current_revision.fulfilment}/>{!service.current_revision.fulfilment?.events?.length&&<p className="v2-activity-empty">{service.current_revision.fulfilment?.status==='not_started'?'No preparation or dispatch updates recorded yet.':'No preparation history entries available.'}</p>}<DeliveryHistory delivery={service.delivery}/>{!service.delivery?.events?.length&&<p className="v2-activity-empty">{!service.delivery||service.delivery.status==='pending'?'No office delivery result recorded yet.':'No delivery history entries available.'}</p>}</div><PreviousRevisions service={service}/></>:<p className="vp-help">Activity begins when a count is published. This service is still a draft.</p>}
                  </section>
                  <section className="v2-service-tab-content" role="tabpanel" id="service-panel-email" aria-labelledby="service-tab-email" hidden={activeTab!=='email'}>
                    {service.current_revision?<CountEmailStatus key={service.current_revision.id} client={client} service={service} autoLoad={activeTab==='email'} showPreviewTools={false} onBusyChange={setEmailBusy}/>:<p className="vp-help">No published revision yet. Email status is available after publication; publishing and sending are tracked separately.</p>}
                  </section>
                </>}
              </div>
            )}
          </section>
        </div>
      </div>
    </Frame>
  );
}
export function OwnerServices({ client, onLogout, backHref = '/vendor' }) {
  const identity=useVendorIdentity();
  const [routeParams,setRouteParams]=useSearchParams();
  const requestGeneration=useRef(0);
  const commandGeneration=useRef(null);
  const [from, setFrom] = useState(()=>serviceDateRange().from);
  const [to, setTo] = useState(()=>serviceDateRange().to);
  const [services, setServices] = useState([]);
  const [loading,setLoading]=useState(true);
  const [rangeDraft,setRangeDraft]=useState(()=>serviceDateRange());
  const [history,setHistory]=useState(()=>{const r=serviceDateRange();return r.from===r.to?'current':r.from===plusDays(today(),-6)&&r.to===today()?'past7':r.from===today()&&r.to===plusDays(today(),6)?'next7':'custom';});
  const detailHeading=useRef(null);
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const keys = useRef(new Map());
  const selectedId = useRef(null);
  selectedId.current = selected?.id || null;
  async function refreshServices() {
    if(commandGeneration.current!==null)return;
    const g=++requestGeneration.current,id=selectedId.current;
    setError('');setLoading(true);setBusy(true);
    try {
      const rows=await client.ownerServices({from,to});
      if(rows.some(s=>s.meal_date<from||s.meal_date>to))throw Error('Services do not match the selected dates. Refresh to try again.');
      const detail=id&&rows.some(s=>s.id===id&&s.current_revision)?await client.ownerService(id):null;
      if(g!==requestGeneration.current)return;
      setServices(rows);setSelected(detail);
    } catch(e){if(g===requestGeneration.current){setServices([]);setSelected(null);setError(e.message);}}
    finally{if(g===requestGeneration.current){setBusy(false);setLoading(false);}}
  }
  useEffect(()=>{const refresh=()=>refreshServices();window.addEventListener('focus',refresh);return()=>window.removeEventListener('focus',refresh);},[client,from,to]);
  useEffect(()=>{
    const g=++requestGeneration.current;setSelected(null);setServices([]);setError('');setBusy(false);setLoading(true);
    const wanted=readServiceReturnContext(globalThis.location?.search)?.service_id;
    (async()=>{try{const rows=await client.ownerServices({from,to});
      if(rows.some(s=>s.meal_date<from||s.meal_date>to))throw Error('Services do not match the selected dates. Refresh to try again.');
      const chosen=wanted|| (rows.length===1?rows[0].id:null);
      const detail=chosen&&rows.some(s=>s.id===chosen&&s.current_revision)?await client.ownerService(chosen):null;
      if(g===requestGeneration.current){setServices(rows);setSelected(detail);}
    }catch(e){if(g===requestGeneration.current){setServices([]);setSelected(null);setError(e.message);}}finally{if(g===requestGeneration.current)setLoading(false);}})();
    return()=>{requestGeneration.current++;};
  },[client,from,to]);
  async function open(id) {
    setRouteParams({from,to,service_id:id});
    const g=++requestGeneration.current;setBusy(true);setSelected(null);setError('');setNotice('');setReason('');
    try{const detail=await client.ownerService(id);if(g===requestGeneration.current)setSelected(detail);}
    catch(e){if(g===requestGeneration.current){setSelected(null);setError(e.message);}}
    finally{if(g===requestGeneration.current)setBusy(false);}
  }
  function staffUnavailable(e){
    if(e.status===409){refreshServices();return;}
    requestGeneration.current++;setSelected(null);setServices([]);setReason('');keys.current.clear();setBusy(false);setError(e.message);
  }
  async function serviceAction(kind) {
    if(busy||!selected)return;
    const current=selected,g=++requestGeneration.current;commandGeneration.current=g;
    setBusy(true);setError('');setNotice('');
    const responding=kind==='accept'||kind==='reject';
    const body={revision_id:current.current_revision.id,expected_version:current.version,...(responding?{decision:kind,...(reason.trim()?{reason:reason.trim()}:{})}:{status:kind})};
    const fingerprint=JSON.stringify([current.id,body]);if(!keys.current.has(fingerprint))keys.current.set(fingerprint,crypto.randomUUID());
    try {
      await (responding?client.respondToCount:client.updateFulfilment)(current.id,body,keys.current.get(fingerprint));
      if(g!==requestGeneration.current)return;
      const detail=await client.ownerService(current.id),rows=await client.ownerServices({from,to});
      if(g!==requestGeneration.current)return;
      setSelected(detail);setServices(rows);setReason('');
      setNotice({accept:'Count accepted.',reject:'Rejection recorded. Operations can review your reason.',preparing:'Preparation started.',dispatched:'Dispatch recorded.'}[kind]);
    }catch(e){
      if(g!==requestGeneration.current)return;
      setError(e.message);
      if(e.status===409){
        const detail=await client.ownerService(current.id).catch(()=>null),rows=await client.ownerServices({from,to}).catch(()=>[]);
        if(g!==requestGeneration.current)return;setSelected(detail);setServices(rows);keys.current.clear();
      }else if([401,403,404].includes(e.status)){setSelected(null);setServices([]);keys.current.clear();}
    }finally{if(commandGeneration.current===g)commandGeneration.current=null;if(g===requestGeneration.current)setBusy(false);}
  }
  function chooseRange(range){
    if(!validRange(range)){setError('Choose dates in order, covering at most 31 days.');return;}
    if(commandGeneration.current!==null)return;
    setRangeDraft(range);setNotice('');setReason('');
    if(range.from===from&&range.to===to)refreshServices();
    else{requestGeneration.current++;setSelected(null);setServices([]);setFrom(range.from);setTo(range.to);setRouteParams(range);}
  }
  function chooseDay(date){if(validDate(date)){setHistory('current');chooseRange({from:date,to:date});}}
  function chooseHistory(value){setHistory(value);if(value==='past7')chooseRange({from:plusDays(today(),-6),to:today()});else if(value==='next7')chooseRange({from:today(),to:plusDays(today(),6)});else setRangeDraft({from,to});}
  useEffect(()=>{if(selected&&window.matchMedia('(max-width: 720px)').matches){detailHeading.current?.focus({preventScroll:true});detailHeading.current?.scrollIntoView({block:'start',behavior:'instant'});}},[selected?.id]);
  const respond=decision=>serviceAction(decision);
  const fulfil=status=>serviceAction(status);
  return (
    <VendorFrame
      title="Your meal services"
      onLogout={onLogout}
      backHref={backHref}
      backLabel="Back to business dashboard"
    >
      <p className="vp-page-description">
        Accept the latest count, then record preparing and dispatched. Delivery confirmation and
        billing are handled separately.
      </p>
      <ErrorText error={error} />
      {notice && (
        <p className="vp-success" role="status">
          {notice}
        </p>
      )}
      <section className="v2-owner-services-filters" aria-label="Service date filters"><div className="v2-staff-work-header"><div><h2>Services for {dateLabel(from)}{to!==from?' – '+dateLabel(to):''}</h2><p className="v2-muted">Published meal counts · IST</p></div><div className="v2-owner-services-controls"><div className="v2-date-shortcuts"><button type="button" disabled={busy} aria-pressed={from===today()&&to===today()} onClick={()=>chooseDay(today())}>Today</button><button type="button" disabled={busy} aria-pressed={from===plusDays(today(),1)&&to===from} onClick={()=>chooseDay(plusDays(today(),1))}>Tomorrow</button></div><label>Work date<input type="date" required value={from} disabled={busy} onChange={e=>chooseDay(e.target.value)}/></label><label>Other dates<span className="v2-daily-select"><select aria-label="Other dates" value={history} disabled={busy} onChange={e=>chooseHistory(e.target.value)}><option value="current" disabled>Choose period</option><option value="past7">Past 7 days</option><option value="next7">Next 7 days</option><option value="custom">Custom range</option></select><ChevronDown size={16} aria-hidden="true"/></span></label><button type="button" className="vp-quiet v2-owner-services-refresh" aria-label="Refresh services" title="Refresh services" disabled={busy||loading} onClick={refreshServices}><RefreshCw size={18} aria-hidden="true"/></button></div></div>{history==='custom'&&<form className="v2-owner-custom-dates" onSubmit={e=>{e.preventDefault();chooseRange(rangeDraft);}}><label>From date<input type="date" required value={rangeDraft.from} disabled={busy} onChange={e=>setRangeDraft(r=>({...r,from:e.target.value}))}/></label><label>Through date<input type="date" required min={rangeDraft.from} value={rangeDraft.to} disabled={busy} onChange={e=>setRangeDraft(r=>({...r,to:e.target.value}))}/></label><button className="vp-primary" disabled={busy||!validRange(rangeDraft)}>Apply dates</button></form>}</section>
      {loading&&<p role="status">Loading published services…</p>}
      <div className={'vp-owner-services v2-owner-services-layout'+(!loading&&!services.length?' is-empty':'')}>
        {(loading||services.length>0)&&<section className="vp-card">
          <h2>Published meal services</h2>
          {services.length ? (
            <div className="vp-service-list">
              {[...services].sort((a,b)=>(a.current_revision?.response_status==='awaiting'?-1:0)-(b.current_revision?.response_status==='awaiting'?-1:0)||a.meal_date.localeCompare(b.meal_date)).map((s) => (
                <button
                  className={`vp-service-button ${selected?.id === s.id ? 'vp-selected' : ''}`}
                  key={s.id}
                  disabled={busy}
                  onClick={() => open(s.id)}
                >
                  <strong>
                    {dateLabel(s.meal_date)} · {shiftLabel(s.shift)}
                  </strong>
                  <span>
                    {s.current_revision.lines.reduce((n,l)=>n+l.final_qty,0)} meals · {status(s)}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            !loading&&<p className="vp-muted">No published services in this date range. Try another date.</p>
          )}
        </section>}
        <section className="vp-card v2-owner-service-detail" aria-label="Selected meal service">
          {selected ? (
            <>
              <header className="v2-owner-detail-heading"><h2 ref={detailHeading} tabIndex={-1}>{dateLabel(selected.meal_date)} · {shiftLabel(selected.shift)}</h2><p>{selected.vendor_name||selected.vendor?.name||'Your meal service'} · Revision {selected.current_revision.revision_no}</p></header>
              <ServiceSteps revision={selected.current_revision}/>
              <p className="v2-next-action">{selected.current_revision.response_status==='awaiting'?'Next: Review and accept the latest meal count.':selected.current_revision.response_status==='rejected'?'Count rejected. Operations needs to review your reason.':selected.current_revision.fulfilment?.status==='dispatched'?'Dispatched. You can review serving staff and scan meals.':selected.current_revision.fulfilment?.status==='preparing'?'Next: Mark dispatched when the food leaves.':'Next: Assign staff if needed and mark preparing.'}</p>
              <RevisionSummary service={selected} compact />
              {selected.current_revision.response_status==='accepted'&&selected.current_revision.fulfilment?.status==='dispatched'&&<OwnerScanLink serviceId={selected.id} mealDate={selected.meal_date}/>}
              {selected.current_revision.response_reason && (
                <p className="vp-help">
                  Response reason: {selected.current_revision.response_reason}
                </p>
              )}
              {selected.fulfilment_enabled === true &&
                selected.current_revision.response_status === 'accepted' &&
                selected.current_revision.fulfilment && (
                  <div className="vp-actions">
                    {selected.current_revision.fulfilment.status === 'not_started' && (
                      <button
                        className="vp-primary"
                        disabled={busy}
                        onClick={() => fulfil('preparing')}
                      >
                        Mark preparing
                      </button>
                    )}
                    {selected.current_revision.fulfilment.status === 'preparing' && (
                      <button
                        className="vp-primary"
                        disabled={busy}
                        onClick={() => fulfil('dispatched')}
                      >
                        Mark dispatched
                      </button>
                    )}
                  </div>
                )}
              {selected.current_revision.response_status === 'awaiting' && (
                <div className="vp-response-panel">
                  <label>
                    Response note / rejection reason
                    <textarea
                      maxLength={500}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  </label>
                  <div className="vp-actions">
                    <button
                      className="vp-primary"
                      disabled={busy}
                      onClick={() => respond('accept')}
                    >
                      Accept count
                    </button>
                    <button
                      className="vp-reject"
                      disabled={busy || reason.trim().length < 3}
                      onClick={() => respond('reject')}
                    >
                      Reject count
                    </button>
                  </div>
                </div>
              )}
              {identity?.membership_role==='owner'&&identity.staff_assignment_feature_enabled&&selected.current_revision&&<ServiceStaffPanel key={selected.id+':'+selected.current_revision.id} client={client} service={selected} onServiceUnavailable={staffUnavailable}/>}
              {identity?.membership_role==='owner'&&selected.current_revision&&<details className="v2-attendance-history"><summary>Attendance &amp; photos</summary><OwnerStaffCheckins key={selected.id} client={client} serviceId={selected.id}/></details>}
              <PreviousRevisions service={selected} />
              <details className="vp-history v2-owner-history-section"><summary>Preparation and delivery history</summary><OwnerServiceHistory service={selected}/></details>
            </>
          ) : (
            <div className="v2-owner-service-placeholder"><CalendarDays size={28} aria-hidden="true"/><h3>{loading?'Loading meal services…':services.length?'Choose a meal service':'No published meal services'}</h3><p>{loading?'Fetching services for your selected dates.':services.length?'Select a service to review quantities and update preparation.':'No published services in this date range. Try another date.'}</p></div>
          )}
        </section>
      </div>
    </VendorFrame>
  );
}

function OwnerScanLink({ serviceId, mealDate }) {
  const identity = useVendorIdentity();
  return identity?.external &&
    identity.membership_role === 'owner' &&
    identity.meal_scanning_feature_enabled ? (
    <Link className="vp-quiet v2-owner-open-scanner" to={'/vendor/services/'+serviceId+'/scan?date='+mealDate+'&from='+mealDate+'&to='+mealDate}>
      <ScanLine size={18} aria-hidden="true"/> Scan employee meals <ArrowRight size={17} aria-hidden="true"/>
    </Link>
  ) : null;
}
