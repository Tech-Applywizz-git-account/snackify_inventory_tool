import {FinanceWork} from '../FinanceWork.jsx';
import {OwnerMealCards} from '../OwnerMealCards.jsx';
import {validDate} from '../policy.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useSearchParams } from '../Links.jsx';
import { RefreshCw,Users,FileText,ArrowRight,AlertCircle } from 'lucide-react';
import { useVendorIdentity } from '../../VendorNavigation.jsx';
import { AdminDayMeals } from './AdminDayMeals.jsx';
import { MonthlyFinance } from './MonthlyFinance.jsx';
import '../../workspace.css';
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const day = (d) =>
  new Date(d + 'T12:00:00Z').toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
const meal = (s) => day(s.meal_date) + ' · ' + (s.shift === 'night' ? 'Dinner' : 'Lunch');
const labels = {
  admin: 'Administration workspace',
  leadership: 'Administration workspace',
  finance: 'Finance workspace',
  owner: 'Your business workspace',
  vendor_staff: 'Your assigned work',
  office_boy: 'Office workspace',
  facility_manager: 'Delivery workspace',
};
export function WorkspacePanel(props){const identity=useVendorIdentity();return identity?.role==='finance'&&!identity?.external?<FinanceWork {...props}/>:<DailyWorkspacePanel {...props}/>;}
function DailyWorkspacePanel({ client, onAccessDenied }) {
  const [,setRouteParams]=useSearchParams();
  const identity = useVendorIdentity(),
    [date, setDate] = useState(()=>{const params=new URLSearchParams(globalThis.location?.search);const value=params.get('date')||params.get('from');return validDate(value)?value:today();}),
    [data, setData] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [tomorrowRows,setTomorrowRows] = useState([]),
    [tomorrowError,setTomorrowError] = useState('');
  const owner=identity?.external&&identity.membership_role==='owner';
  const admin=['admin','leadership'].includes(identity?.role);
  const tomorrow=new Date(Date.parse(today()+'T12:00:00Z')+86400000).toISOString().slice(0,10);
  function chooseDate(next){if(!validDate(next)||next===date)return;generation.current++;setData(null);setTomorrowRows([]);setTomorrowError('');setError('');setDate(next);setRouteParams({date:next});}
  const generation = useRef(0);
  const load = useCallback(async () => {
    const version = ++generation.current;
    setData(null);
    setTomorrowRows([]);setTomorrowError('');
    setError('');
    setBusy(true);
    try {
      const next = await client.workspace({ date, scope:'day' });
      if(next.date!==date||next.range?.from!==date||next.range?.to!==date)throw new Error('The returned work date does not match your selection. Refresh this day.');
      if (version !== generation.current) return;
      const expected = identity?.external
        ? identity.membership_role === 'staff'
          ? 'vendor_staff'
          : 'owner'
        : identity?.role;
      if (expected && next.role !== expected)
        throw new Error('Your account role changed. Sign in again to continue.');
      setData(next);
      if(owner && date===today() && client.ownerServices){
        try{const rows=await client.ownerServices({from:tomorrow,to:tomorrow});if(version===generation.current)setTomorrowRows(rows.filter(s=>s.meal_date===tomorrow&&s.current_revision?.response_status==='awaiting'));}
        catch(e){if(version===generation.current){if([401,403].includes(e.status)){setData(null);setError(e.message);onAccessDenied?.(e);}else setTomorrowError('Tomorrow’s counts could not be loaded. Open Services or refresh to retry.');}}
      }
    } catch (e) {
      if (version === generation.current) {
        setData(null);
        setError(e.message);
        if (e.status === 401 || e.status === 403) onAccessDenied?.(e);
      }
    } finally {
      if (version === generation.current) setBusy(false);
    }
  }, [client, date, identity?.role, identity?.external, identity?.membership_role,owner,tomorrow]);
  useEffect(() => {
    load();
    window.addEventListener('focus', load);
    return () => {
      generation.current++;
      window.removeEventListener('focus', load);
    };
  }, [load]);
  if (data?.role === 'vendor_staff' && data.access_scope !== 'full')
    return <Navigate to="/vendor/change-password" replace />;
  const range = (path) => path + '?' + new URLSearchParams({ from: data.date, to: data.date });
  const financeMonth = data?.date.slice(0, 7),
    monthLabel =
      data &&
      new Date(data.date + 'T12:00:00Z').toLocaleDateString('en-IN', {
        month: 'long',
        year: 'numeric',
        timeZone: 'Asia/Kolkata',
      });
  return (
    <div className="vp-workspace">
      <div className="v2-mywork-datebar">
        <div className="v2-mywork-heading">{data&&<><h2 className="v2-mywork-date-heading">{admin?'Meal operations · ':data.role==='owner'?'Meals for ':'Work for '}{day(data.date)}</h2>{!admin&&<p className="vp-workspace-role">{labels[data.role]}</p>}</>}</div>
        <div className="v2-mywork-controls">
        <div className="v2-date-shortcuts"><button type="button" aria-pressed={date===today()} onClick={()=>chooseDate(today())}>Today</button><button type="button" aria-pressed={date===tomorrow} onClick={()=>chooseDate(tomorrow)}>Tomorrow</button></div>
        <div className="v2-mywork-picker"><label>{admin?'Work date':'Workspace date'}<input type="date" required min="1000-01-01" max="9999-12-31" value={date} onChange={e=>chooseDate(e.target.value)}/></label><button type="button" className="v2-refresh-day" aria-label="Refresh selected day" title="Refresh selected day" disabled={busy} onClick={load}><RefreshCw size={18} aria-hidden="true" className={busy?'v2-refresh-spinning':''}/></button></div>
        </div>
      </div>
      {error && (
        <div role="alert" className="vp-error"><p>Could not load work for {day(date)}. {error}</p><button type="button" disabled={busy} onClick={load}>Retry selected day</button></div>
      )}
      {busy && !data && <p role="status">Loading {owner?'meals':'work'} for {day(date)}…</p>}
      {data && (
        <>
          <div className={data.role==='owner'?'v2-owner-work-grid':'vp-workspace-grid'}>
            {!['owner','admin','leadership','finance'].includes(data.role) && <section className="vp-card">
              <h2>Needs your attention</h2>
              {!data.tasks.length ? (
                <p>
                  No actions found for this date. Check the service sections below for details.
                </p>
              ) : (
                <ul className="vp-workspace-tasks">
                  {data.tasks.map((t, i) => (
                    <li key={t.kind + ':' + i}>
                      <Link to={t.href}>{t.label}</Link>
                    </li>
                  ))}
                </ul>
              )}
              {data.task_count > data.tasks.length && (
                <p className="vp-help">
                  Showing {data.tasks.length} of {data.task_count} tasks. Open the relevant section
                  for the full list.
                </p>
              )}
            </section>}
            {data.daily && <AdminDayMeals daily={data.daily} dateLabel={day(data.date)} href={range('/vendor-operations')}/>}
            {data.staff && data.role!=='owner' && (
              <section className="vp-card">
                <h2>Staff onboarding</h2>
                <dl>
                  <dt>Accounts</dt>
                  <dd>{data.staff.total}</dd>
                  <dt>Password change required</dt>
                  <dd>{data.staff.password_required_count}</dd>
                  <dt>Ready accounts</dt>
                  <dd>{data.staff.ready_count}</dd>
                  <dt>Need scan access or an assignment</dt>
                  <dd>{data.staff.needs_access_count}</dd>
                </dl>
                <p>Staff need both scanning permission and an active service assignment.</p>
                <Link to="/vendor/staff">Manage staff access</Link>
              </section>
            )}
            {data.deliveries && (
              <section className="vp-card">
                <h2>Deliveries</h2>
                {!data.delivery_updates_enabled && <p className="vp-workspace-unavailable">Read-only: delivery updates are not enabled.</p>}
                {data.deliveries.length ? (
                  <ul className="vp-workspace-tasks">
                    {data.deliveries.map((s) => (
                      <li key={s.id}>
                        <Link
                          to={
                            '/vendor-deliveries?' +
                            new URLSearchParams({ from: s.meal_date, to: s.meal_date, service_id:s.id })
                          }
                        >
                          {meal(s)}
                        </Link>
                        <span>
                          {s.vendor_name} · {s.status.replaceAll('_', ' ')}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>No published deliveries in this window.</p>
                )}
                <p className="vp-help">
                  Office confirmation is separate from vendor dispatch. Corrections require the
                  existing permission and a reason.
                </p>
              </section>
            )}
            {data.role==='owner'&&<OwnerMealCards data={data} client={client}/>}
            {['vendor_staff', 'office_boy'].includes(data.role) && (
              <section className="vp-card">
                <h2>{data.role==='owner'?'Your meal services':'Meal scanning'}</h2>
                {data.permissions && !data.permissions.scan_meals ? (
                  <p>
                    Scanning permission is not enabled. Ask your owner to enable it and assign a
                    service.
                  </p>
                ) : !data.services.length ? (
                  <p>
                    {data.role==='owner'?'No published meals for this date. Counts appear here once the company publishes them.':'No published services for this date. Staff also need an active assignment.'}
                  </p>
                ) : (
                  <ul className="vp-workspace-tasks">
                    {data.services.map((s) => (
                      <li key={s.id}>
                        <strong>{meal(s)}</strong>
                        <span>
                          {s.count} meals · Revision {s.revision_no || '—'}
                          {s.response ? ' · ' + ({awaiting:'Awaiting your response',accepted:'Accepted',rejected:'Rejected'}[s.response]||s.response) : ''}
                          {s.preparation && s.response==='accepted' ? ' · ' + ({not_started:'Preparation not started',preparing:'Preparing',dispatched:'Dispatched'}[s.preparation]||s.preparation.replaceAll('_',' ')) : ''}
                        </span>
                        {s.scan_ready && (data.role!=='owner'||(s.response==='accepted'&&s.preparation==='dispatched')) ? (
                          <Link
                            to={
                              (data.role === 'office_boy' ? '/vendor-office' : '/vendor') +
                              '/services/' +
                              s.id +
                              '/scan?'+new URLSearchParams({date:s.meal_date,from:s.meal_date,to:s.meal_date})
                            }
                          >
                            {data.role === 'office_boy'
                              ? 'Open office scanner'
                              : 'Open vendor scanner'}
                          </Link>
                        ) : (
                          <span className="vp-help">
                            Scanning is not available right now. Open the service for details.
                          </span>
                        )}
                        {data.role === 'owner' && (
                          <Link
                            to={
                              '/vendor/services?' +
                              new URLSearchParams({ from: s.meal_date, to: s.meal_date, service_id:s.id })
                            }
                          >
                            {s.response==='awaiting'?'Review count':s.preparation==='preparing'?'Mark dispatched':s.response==='accepted'&&s.preparation==='not_started'?'Start preparing':'Open meal service'}
                          </Link>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="vp-help">
                  Only the selected day’s services are shown. Scanning follows each service’s access and timing rules.
                </p>
              </section>
            )}
            {data.comparison && data.role!=='owner' && (
              <section className="vp-card">
                <h2>Scan comparison · {day(data.date)}</h2>
                <dl>
                  <dt>Office confirmations</dt>
                  <dd>{data.comparison.office}</dd>
                  <dt>Vendor confirmations</dt>
                  <dd>{data.comparison.vendor}</dd>
                  <dt>Scanned by both</dt>
                  <dd>{data.comparison.matched}</dd>
                  <dt>Office only</dt>
                  <dd>{data.comparison.office_only}</dd>
                  <dt>Vendor only</dt>
                  <dd>{data.comparison.vendor_only}</dd>
                </dl>
                <Link
                  to={range(
                    data.role === 'office_boy'
                      ? '/vendor-office/scan-comparison'
                      : '/vendor/scan-comparison'
                  )}
                >
                  Review separate scan counts
                </Link>
                <p className="vp-help">
                  These counts stay separate and do not change the published order or invoice.
                </p>
              </section>
            )}
          </div>
          {data.finance && data.role!=='owner' && <MonthlyFinance finance={data.finance} month={financeMonth} monthLabel={monthLabel}/>}
          {Object.entries(data.sections)
            .filter(([, s]) => s.state !== 'ready')
            .map(([name, s]) => (
              <p className="vp-workspace-unavailable" role="status" key={name}>
                <strong>{name.replaceAll('_', ' ')}:</strong> {s.message}
              </p>
            ))}
          {data.role==='owner' && date===today() && (tomorrowRows.length>0||tomorrowError) && <section className="vp-card vp-top-gap"><h2>Tomorrow needs your response · {day(tomorrow)}</h2>{tomorrowError?<p role="alert">{tomorrowError}</p>:<ul className="vp-workspace-tasks">{tomorrowRows.map(s=><li key={s.id}><strong>{meal(s)}</strong><Link to={'/vendor/services?'+new URLSearchParams({from:s.meal_date,to:s.meal_date,service_id:s.id})}>Review tomorrow’s {s.shift==='night'?'Dinner':'Lunch'} count</Link></li>)}</ul>}</section>}
          {data.role==='owner' && (data.finance?.returned_count>0||data.staff?.password_required_count>0||data.staff?.needs_access_count>0) && <section className="vp-card vp-top-gap v2-owner-attention"><header><AlertCircle size={20} aria-hidden="true"/><h2>Needs your attention</h2></header><div className="v2-owner-attention-list">{data.finance?.returned_count>0&&<Link className="v2-owner-attention-row" to={'/vendor/invoices?month='+financeMonth}><FileText size={20} aria-hidden="true"/><span><strong>Review returned invoices</strong><small>{data.finance.returned_count} returned for correction · {monthLabel}</small></span><ArrowRight size={18} aria-hidden="true"/></Link>}{(data.staff?.password_required_count>0||data.staff?.needs_access_count>0)&&<Link className="v2-owner-attention-row" to="/vendor/staff"><Users size={20} aria-hidden="true"/><span><strong>Review staff setup</strong><small>{[data.staff.password_required_count>0?`${data.staff.password_required_count} awaiting password change`:null,data.staff.needs_access_count>0?`${data.staff.needs_access_count} need scan access or an assignment`:null].filter(Boolean).join(' · ')}</small></span><ArrowRight size={18} aria-hidden="true"/></Link>}</div></section>}

        </>
      )}
    </div>
  );
}
