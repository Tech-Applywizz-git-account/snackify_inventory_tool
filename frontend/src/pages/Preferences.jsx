import { AnimatePresence, motion } from 'framer-motion';
import {
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  Coffee,
  FileText,
  KeyRound,
  Loader2,
  LogOut,
  MapPin,
  Moon,
  Save,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.js';
import { exitImpersonation, logoutWhileImpersonating } from '../lib/impersonation.js';
import { getPushStatus, subscribeToPush, unsubscribeFromPush } from '../lib/push.js';
import { supabase } from '../lib/supabase.js';
import { api } from '../lib/api.js';
import CafeteriaCard from '../components/CafeteriaCard.jsx';

const TONES = [
  { value: 'Professional', label: 'Professional' },
  { value: 'Friendly', label: 'Friendly' },
  { value: 'Funny', label: 'Funny' },
  { value: 'Mom Mode', label: '💝 Mom Mode' },
  { value: 'Minimal', label: 'Minimal' },
  { value: 'gen_z', label: 'Gen-Z' },
  { value: 'boyfriend', label: 'Boyfriend 💖' },
  { value: 'girlfriend', label: 'Girlfriend 💖' },
];

const CABIN_OPTIONS = [
  { value: 'Balaji Cabin', label: 'Balaji Cabin' },
  { value: 'R.K Cabin', label: 'R.K Cabin' },
  { value: 'Durga Sri Manisha Cabin', label: 'Durga Sri Manisha Cabin' },
  { value: 'Anusha Cabin', label: 'Anusha Cabin' },
  { value: 'Marketing Cabin', label: 'Marketing Cabin' },
  { value: 'Resume Cabin', label: 'Resume Cabin' },
  { value: 'Mardhavan Cabin', label: 'Mardhavan Cabin' },
  { value: 'Lokesh Cabin', label: 'Lokesh Cabin' },
  { value: 'Yeshwanth Cabin', label: 'Yeshwanth Cabin' },
];

function getAssignedCabin(cabin, preferredLocation) {
  const cabinNames = {
    'Rama Krishna Cabin': 'R.K Cabin',
    'RK Cabin': 'R.K Cabin',
    'Manisha Cabin': 'Durga Sri Manisha Cabin',
  };
  if (cabin) return cabinNames[cabin] || cabin;
  const locationToCabin = {
    'Balaji Cabin': 'Balaji Cabin',
    'RK Cabin': 'R.K Cabin',
    'Rama Krishna Cabin': 'R.K Cabin',
    'Manisha Cabin': 'Durga Sri Manisha Cabin',
    'Durga Sri Manisha Cabin': 'Durga Sri Manisha Cabin',
    'Resume Cabin': 'Resume Cabin',
    'Tech Team': 'Anusha Cabin',
    'Marketing Team': 'Marketing Cabin',
  };
  return locationToCabin[preferredLocation] || preferredLocation || 'Unassigned';
}

export default function Preferences() {
  const { profile, session, isImpersonating } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);
  const [pushStatus, setPushStatus] = useState('checking');
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMsg, setPushMsg] = useState('');
  const [prefs, setPrefs] = useState({
    tea_coffee_reminder_enabled: false,
    reminder_interval_hours: 2,
    preferred_drink: 'Tea',
    notification_enabled: true,
    notification_tone: 'Friendly',
  });
  const [shift, setShift] = useState('morning');
  const [assignedCabin, setAssignedCabin] = useState('');
  const [shiftSaving, setShiftSaving] = useState(false);
  const [cabinSaving, setCabinSaving] = useState(false);
  const [preferredName, setPreferredName] = useState('');
  const [nameSaving, setNameSaving] = useState(false);
  const [nameMessage, setNameMessage] = useState('');
  const [nameError, setNameError] = useState(false);
  const [employeeCode, setEmployeeCode] = useState('');
  const [codeSaving, setCodeSaving] = useState(false);
  const [codeMessage, setCodeMessage] = useState('');
  const [codeError, setCodeError] = useState(false);
  const [cardData, setCardData] = useState(null);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportMsg, setReportMsg] = useState('');

  useEffect(() => {
    if (!profile?.id) return;
    const id = profile.id;

    supabase
      .from('employee_cafeteria_preferences')
      .select('notification_tone, reminder_enabled, reminder_time, preferred_drink')
      .eq('user_id', id)
      .maybeSingle()
      .then(({ data }) => {
        if (data) {
          setPrefs((p) => ({
            ...p,
            notification_tone: data.notification_tone || 'Friendly',
            tea_coffee_reminder_enabled: data.reminder_enabled || false,
            preferred_drink: data.preferred_drink || 'Tea',
          }));
        }
      })
      .catch((e) => console.error('Failed to load preferences', e))
      .finally(() => setLoading(false));

    supabase
      .from('employee_cafeteria_preferences')
      .select('shift, cabin, preferred_location')
      .eq('user_id', id)
      .maybeSingle()
      .then(({ data }) => {
        if (data?.shift) setShift(data.shift);
        setAssignedCabin(getAssignedCabin(data?.cabin, data?.preferred_location));
      })
      .catch((e) => console.error('Failed to load shift', e));

    supabase
      .from('profiles')
      .select('employee_code, preferred_name')
      .eq('id', id)
      .maybeSingle()
      .then(({ data }) => {
        if (data?.employee_code) setEmployeeCode(data.employee_code);
        setPreferredName(data?.preferred_name || '');
      })
      .catch(() => {});

    getPushStatus()
      .then(setPushStatus)
      .catch(() => setPushStatus('unsupported'));

    api.tokensMe().then((d) => {
      setCardData(d);
    }).catch(() => {});
  }, [profile?.id]);

  async function savePreferredName(event) {
    event.preventDefault();
    const value = preferredName.trim();
    if (!value || nameSaving) return;
    setNameSaving(true);
    setNameMessage('');
    setNameError(false);
    try {
      const { data, error } = await supabase.from('profiles')
        .update({ preferred_name: value }).eq('id', profile.id).single();
      if (error) throw new Error(error.message);
      setPreferredName(data?.preferred_name || value);
      setCardData(previous => ({ ...previous, profile: { ...previous?.profile, preferred_name: data?.preferred_name || value } }));
      setNameMessage('Preferred name saved.');
    } catch (error) {
      setNameError(true);
      setNameMessage(error.message || 'Unable to save preferred name.');
    } finally { setNameSaving(false); }
  }

  async function saveEmployeeCode(event) {
    event.preventDefault();
    const value = employeeCode.trim().toUpperCase();
    if (!value || codeSaving) return;
    setCodeSaving(true);
    setCodeMessage('');
    setCodeError(false);
    try {
      const { data, error } = await supabase.from('profiles')
        .update({ employee_code: value }).eq('id', profile.id).single();
      if (error) throw new Error(error.message);
      setEmployeeCode(data?.employee_code || value);
      setCardData(previous => ({ ...previous, profile: { ...previous?.profile, employee_code: data?.employee_code || value } }));
      setCodeMessage('Employee code saved.');
    } catch (error) {
      setCodeError(true);
      setCodeMessage(error.message || 'Unable to save employee code. Please try again.');
    } finally {
      setCodeSaving(false);
    }
  }

  async function saveShift(newShift) {
    setShift(newShift);
    setShiftSaving(true);
    try {
      await supabase
        .from('employee_cafeteria_preferences')
        .upsert({ user_id: profile.id, shift: newShift }, { onConflict: 'user_id' });
    } catch (e) {
      console.error('Failed to save shift', e);
    } finally {
      setShiftSaving(false);
    }
  }

  async function saveCabin(newCabin) {
    setAssignedCabin(newCabin);
    setCabinSaving(true);
    try {
      const { error } = await supabase
        .from('employee_cafeteria_preferences')
        .upsert({ user_id: profile.id, cabin: newCabin }, { onConflict: 'user_id' });
      if (error) throw error;
    } catch (e) {
      console.error('Failed to save cabin', e);
    } finally {
      setCabinSaving(false);
    }
  }

  async function togglePush() {
    setPushBusy(true);
    setPushMsg('');
    try {
      const token = session?.access_token;
      if (pushStatus === 'subscribed') {
        await unsubscribeFromPush(token);
        setPushStatus('not_subscribed');
        setPushMsg('Push notifications disabled.');
      } else {
        await subscribeToPush(token);
        setPushStatus('subscribed');
        setPushMsg("Push notifications enabled! You'll be notified when orders update.");
      }
    } catch (e) {
      setPushMsg(e.message);
    } finally {
      setPushBusy(false);
    }
  }

  async function savePrefs() {
    setSaving(true);
    setSuccess(false);
    try {
      const { error } = await supabase.from('employee_cafeteria_preferences').upsert(
        {
          user_id: profile.id,
          notification_tone: prefs.notification_tone,
          reminder_enabled: prefs.tea_coffee_reminder_enabled,
          preferred_drink: prefs.preferred_drink,
        },
        { onConflict: 'user_id' }
      );
      if (error) throw error;
      setSuccess(true);
      setTimeout(() => setSuccess(false), 3000);
    } catch (e) {
      alert(`Error saving preferences: ${e.message}`);
    } finally {
      setSaving(false);
    }
  }

  async function sendDailyConsumptionReport() {
    setReportBusy(true);
    setReportMsg('');
    try {
      const result = await api.sendDailyConsumptionReport(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }));
      setReportMsg(`Report sent to ${result.recipients} admin${result.recipients === 1 ? '' : 's'}.`);
    } catch (e) {
      setReportMsg(e.message || 'Could not send the daily report.');
    } finally {
      setReportBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-slate-400">
        <Loader2 className="animate-spin mr-2" size={20} /> Loading settings...
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6 pb-10">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Settings</h1>
        <p className="text-slate-500 text-sm">
          Your account preferences and notification settings.
        </p>
      </div>

      {/* Profile info */}
      <div className="card space-y-4">
        <div className="flex items-center gap-4">
          <div className="h-12 w-12 rounded-full bg-brand text-white grid place-items-center font-bold text-lg shrink-0">
            {(profile?.full_name || 'U').charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-slate-900 truncate">{profile?.full_name || '—'}</div>
            <div className="text-xs text-slate-500 truncate">{profile?.email || '—'}</div>
            <div className="text-xs text-brand font-medium capitalize mt-0.5">
              {profile?.role?.replace('_', ' ') || '—'}
            </div>
          </div>
          <button
            className="ml-auto btn-secondary text-sm flex items-center gap-1 shrink-0"
            onClick={async () => {
              if (isImpersonating) {
                try {
                  await exitImpersonation();
                  navigate('/admin', { replace: true });
                } catch {
                  await logoutWhileImpersonating().catch(() => {});
                  navigate('/login', { replace: true });
                }
                return;
              }
              await supabase.auth.signOut();
              navigate('/login', { replace: true });
            }}
          >
            <LogOut size={14} /> {isImpersonating ? 'Exit user view' : 'Sign out'}
          </button>
        </div>

        <form onSubmit={savePreferredName} className="pt-2 border-t border-slate-100 space-y-2">
          <label htmlFor="preferred-name" className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Preferred Name</label>
          <div className="flex flex-wrap items-center gap-3">
            <input id="preferred-name" aria-label="Preferred Name" aria-describedby="preferred-name-message"
              value={preferredName} onChange={event => { setPreferredName(event.target.value); setNameMessage(''); }}
              maxLength={60} required disabled={nameSaving}
              className="flex-1 min-w-0 border border-slate-200 rounded-xl px-3 py-2.5 text-sm bg-slate-50" />
            <button type="submit" disabled={nameSaving || !preferredName.trim() || !profile?.id}
              className="btn-primary inline-flex items-center gap-2 disabled:opacity-50">
              {nameSaving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
              {nameSaving ? 'Saving…' : 'Save name'}
            </button>
          </div>
          <p id="preferred-name-message" role={nameError ? 'alert' : 'status'} className={`text-xs ${nameError ? 'text-rose-600' : 'text-emerald-700'}`}>{nameMessage}</p>
        </form>

        {/* Employee Code */}
        <form onSubmit={saveEmployeeCode} className="pt-2 border-t border-slate-100 space-y-2">
          <label htmlFor="employee-code" className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
            Employee Code
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <input
              id="employee-code"
              type="text"
              className="flex-1 min-w-0 border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-extrabold text-slate-700 bg-slate-50 tracking-widest"
              value={employeeCode}
              onChange={event => { setEmployeeCode(event.target.value); setCodeMessage(''); }}
              maxLength={32}
              required
              disabled={codeSaving}
              aria-label="Employee Code"
              aria-describedby="employee-code-message"
            />
            <button type="submit" disabled={codeSaving || !employeeCode.trim() || !profile?.id}
              className="btn-primary inline-flex items-center gap-2 disabled:opacity-50">
              {codeSaving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
              {codeSaving ? 'Saving…' : 'Save code'}
            </button>
          </div>
          <p id="employee-code-message" role={codeError ? 'alert' : 'status'}
            className={`text-xs ${codeError ? 'text-rose-600' : 'text-emerald-700'}`}>{codeMessage}</p>
        </form>
      </div>

      <div className="card space-y-4">
        <h2 className="text-base font-semibold">Digital Cafeteria Card</h2>
        <CafeteriaCard
          fullName={profile?.full_name || cardData?.profile?.full_name || ''}
          employeeCode={cardData?.profile?.employee_code || employeeCode}
        />
      </div>

      {/* Shift Selection */}
      <div className="card space-y-4">
        <h2 className="text-base font-semibold flex items-center gap-2">
          <Sun size={18} className="text-brand" /> Work Shift
        </h2>
        <p className="text-xs text-slate-500">
          Your meal booking cutoff times depend on your shift.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={() => saveShift('morning')}
            disabled={shiftSaving}
            className={`flex items-center justify-center gap-2 p-4 rounded-xl border-2 font-bold text-sm transition-all ${
              shift === 'morning'
                ? 'bg-amber-50 border-amber-400 text-amber-700 shadow-md'
                : 'bg-white border-slate-200 text-slate-500 hover:border-amber-300'
            }`}
          >
            <Sun size={20} /> Morning
          </button>
          <button
            onClick={() => saveShift('night')}
            disabled={shiftSaving}
            className={`flex items-center justify-center gap-2 p-4 rounded-xl border-2 font-bold text-sm transition-all ${
              shift === 'night'
                ? 'bg-indigo-50 border-indigo-400 text-indigo-700 shadow-md'
                : 'bg-white border-slate-200 text-slate-500 hover:border-indigo-300'
            }`}
          >
            <Moon size={20} /> Night
          </button>
        </div>
        {shift === 'morning' && (
          <p className="text-xs text-amber-600 bg-amber-50 rounded-lg px-3 py-2">
            Book by <strong>8 PM</strong> for next day's lunch. Booking is locked after <strong>8 PM</strong>.
          </p>
        )}
        {shift === 'night' && (
          <p className="text-xs text-indigo-600 bg-indigo-50 rounded-lg px-3 py-2">
            Book between <strong>6:00 PM and 12:00 AM</strong> the evening before, for the next working day's meal.
          </p>
        )}
      </div>

      <div className="card space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold flex items-center gap-2">
              <MapPin size={18} className="text-brand" /> Assigned Cabin
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Choose where your meal token should be delivered.
            </p>
          </div>
          <span
            className={`shrink-0 text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full ${
              assignedCabin && assignedCabin !== 'Unassigned'
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-slate-100 text-slate-500'
            }`}
          >
            {assignedCabin && assignedCabin !== 'Unassigned' ? 'Selected' : 'Not set'}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5" role="group" aria-label="Assigned Cabin">
          {CABIN_OPTIONS.map((cabin) => {
            const selected = assignedCabin === cabin.value;
            return (
              <button
                key={cabin.value}
                type="button"
                onClick={() => saveCabin(cabin.value)}
                disabled={cabinSaving}
                aria-pressed={selected}
                className={`min-h-20 p-3 rounded-xl border-2 text-left transition-all ${
                  selected
                    ? 'border-brand bg-brand/5 text-brand shadow-sm'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-brand/40 hover:bg-slate-50'
                } ${cabinSaving ? 'opacity-60 cursor-wait' : ''}`}
              >
                <span className="flex items-center justify-between gap-2">
                  <MapPin size={15} className={selected ? 'text-brand' : 'text-slate-400'} />
                  {selected && <CheckCircle2 size={15} className="text-brand" />}
                </span>
                <span className="block mt-2 text-xs font-bold leading-tight">{cabin.label}</span>
              </button>
            );
          })}
        </div>
        <p className="text-xs text-slate-400">
          {cabinSaving ? 'Saving your cabin...' : 'You can change this anytime.'}
        </p>
      </div>

      <div className="card space-y-8">
        {/* Tea & Coffee Reminders */}
        <div className="space-y-4">
          <h2 className="text-base font-semibold flex items-center gap-2">
            <Coffee size={18} className="text-brand" /> Tea &amp; Coffee Reminders
          </h2>

          <div className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border border-slate-100">
            <div>
              <div className="font-medium text-slate-900 text-sm">Enable Reminders</div>
              <div className="text-xs text-slate-500">
                Get nudged every few hours to stay refreshed
              </div>
            </div>
            <button
              onClick={() =>
                setPrefs((p) => ({
                  ...p,
                  tea_coffee_reminder_enabled: !p.tea_coffee_reminder_enabled,
                }))
              }
              className={`w-12 h-6 rounded-full transition-colors relative shrink-0 ${prefs.tea_coffee_reminder_enabled ? 'bg-brand' : 'bg-slate-300'}`}
            >
              <div
                className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-all ${prefs.tea_coffee_reminder_enabled ? 'left-7' : 'left-1'}`}
              />
            </button>
          </div>

          <div
            className={`grid grid-cols-1 sm:grid-cols-2 gap-4 transition-opacity ${prefs.tea_coffee_reminder_enabled ? 'opacity-100' : 'opacity-40 pointer-events-none'}`}
          >
            <div>
              <label className="block text-xs font-semibold text-slate-400 uppercase mb-2">
                Interval
              </label>
              <select
                value={prefs.reminder_interval_hours}
                onChange={(e) =>
                  setPrefs((p) => ({ ...p, reminder_interval_hours: parseInt(e.target.value, 10) }))
                }
                className="input w-full"
              >
                <option value={1}>Every 1 hour</option>
                <option value={2}>Every 2 hours</option>
                <option value={3}>Every 3 hours</option>
                <option value={4}>Every 4 hours</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-400 uppercase mb-2">
                Preferred Drink
              </label>
              <select
                value={prefs.preferred_drink}
                onChange={(e) => setPrefs((p) => ({ ...p, preferred_drink: e.target.value }))}
                className="input w-full"
              >
                <option>Tea</option>
                <option>Coffee</option>
                <option>Water</option>
              </select>
            </div>
          </div>
        </div>

        {/* Push Notifications */}
        <div className="space-y-4 pt-4 border-t border-slate-100">
          <h2 className="text-base font-semibold flex items-center gap-2">
            <Bell size={18} className="text-brand" /> Push Notifications
          </h2>

          {pushStatus === 'unsupported' ? (
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 text-xs text-slate-400">
              Push notifications are not supported in this browser.
            </div>
          ) : pushStatus === 'denied' ? (
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-800">
              <strong>Blocked by browser.</strong> Click the lock icon in your browser address bar,
              reset notifications permission, then refresh.
            </div>
          ) : (
            <div className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border border-slate-100">
              <div className="flex items-center gap-3">
                {pushStatus === 'subscribed' ? (
                  <BellRing size={18} className="text-brand" />
                ) : (
                  <BellOff size={18} className="text-slate-400" />
                )}
                <div>
                  <div className="font-medium text-slate-900 text-sm">
                    {pushStatus === 'subscribed' ? 'Notifications ON' : 'Notifications OFF'}
                  </div>
                  <div className="text-xs text-slate-500">
                    {pushStatus === 'subscribed'
                      ? "You'll get notified when your order status changes"
                      : 'Tap to enable — office boy gets notified on new orders'}
                  </div>
                </div>
              </div>
              <button
                onClick={togglePush}
                disabled={pushBusy || pushStatus === 'checking'}
                className={`w-12 h-6 rounded-full transition-colors relative shrink-0 ${pushStatus === 'subscribed' ? 'bg-brand' : 'bg-slate-300'}`}
              >
                {pushBusy ? (
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="w-3 h-3 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                  </div>
                ) : (
                  <div
                    className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-all ${pushStatus === 'subscribed' ? 'left-7' : 'left-1'}`}
                  />
                )}
              </button>
            </div>
          )}

          {pushMsg && (
            <div
              className={`text-xs p-3 rounded-xl ${pushMsg.includes('enabled') ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-100'}`}
            >
              {pushMsg}
            </div>
          )}
        </div>

        {/* AI Tone */}
        <div className="space-y-3 pt-4 border-t border-slate-100">
          <h2 className="text-base font-semibold">AI Personality Tone</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {TONES.map((t) => (
              <button
                key={t.value}
                onClick={() => setPrefs((p) => ({ ...p, notification_tone: t.value }))}
                className={`p-3 rounded-xl border text-sm font-medium transition-all text-center ${
                  prefs.notification_tone === t.value
                    ? 'bg-brand text-white border-brand shadow-md'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-brand/40'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          {prefs.notification_tone === 'Mom Mode' && (
            <p className="text-xs text-brand italic">
              Mom Mode is warm and caring — the most "at-home" office experience.
            </p>
          )}
          {prefs.notification_tone === 'boyfriend' && (
            <p className="text-xs text-brand italic">
              Boyfriend mode is sweet, caring, and protective. 💕
            </p>
          )}
          {prefs.notification_tone === 'girlfriend' && (
            <p className="text-xs text-brand italic">
              Girlfriend mode is playful, cute, and loving. 💖
            </p>
          )}
          {prefs.notification_tone === 'gen_z' && (
            <p className="text-xs text-brand italic">
              Gen-Z mode is no cap, aesthetic, and lowkey savage. 🔥
            </p>
          )}
        </div>

        <button
          className="btn-primary w-full py-3 flex items-center justify-center gap-2"
          onClick={savePrefs}
          disabled={saving}
        >
          {saving ? <Loader2 className="animate-spin" size={18} /> : <Save size={18} />}
          {saving ? 'Saving...' : 'Save Preferences'}
        </button>

        <AnimatePresence>
          {success && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="text-center text-emerald-600 flex items-center justify-center gap-1 text-sm font-medium"
            >
              <CheckCircle2 size={16} /> Preferences saved!
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {['leadership', 'admin'].includes(profile?.role) && (
        <div className="card space-y-3">
          <h2 className="text-base font-semibold flex items-center gap-2">
            <FileText size={18} className="text-brand" /> Daily Consumption Report
          </h2>
          <p className="text-sm text-slate-500">
            Generate today&apos;s cafeteria item consumption report and email it to the admins.
          </p>
          <button
            type="button"
            className="btn-primary w-full py-3 flex items-center justify-center gap-2"
            onClick={sendDailyConsumptionReport}
            disabled={reportBusy}
          >
            {reportBusy ? <Loader2 className="animate-spin" size={18} /> : <FileText size={18} />}
            {reportBusy ? 'Generating and sending...' : 'Send today\'s report'}
          </button>
          {reportMsg && <div className="text-sm text-slate-600">{reportMsg}</div>}
        </div>
      )}

      {/* Security Info */}
      <div className="card space-y-4">
        <h2 className="text-base font-semibold flex items-center gap-2">
          <KeyRound size={18} className="text-brand" /> Security
        </h2>
        <p className="text-xs text-slate-500">
          Your account is secured with <strong>Microsoft Authenticator</strong>. If you lose access
          to your authenticator app, contact your admin to reset it.
        </p>
      </div>

      <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 flex gap-3 text-slate-600">
        <ShieldCheck size={20} className="shrink-0 text-brand mt-0.5" />
        <p className="text-xs leading-relaxed">
          <strong>Privacy:</strong> Your preferences are visible only to you and the system admin.
          The Office Boy only sees requests when they are submitted.
        </p>
      </div>
    </div>
  );
}
