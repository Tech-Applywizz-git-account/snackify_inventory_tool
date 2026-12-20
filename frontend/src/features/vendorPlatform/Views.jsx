import {LoginLayout} from './LoginLayout.jsx';
import {VendorHeader,useVendorIdentity} from './VendorNavigation.jsx';
import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import './vendor.css';

export function VendorFrame({ children, title = 'Vendor access', onLogout, admin = false, backHref, backLabel = 'Back to Snackify', entry = false, operations = false }) {
  const identity=useVendorIdentity();
  return (
    <div className="vp">
      <VendorHeader onLogout={onLogout}/>
      <main className="vp-main">
        {backHref && (!identity || identity.external) && <a className="vp-back" href={backHref}>{identity?.external?'Back to business dashboard':backLabel}</a>}
        <div className="vp-eyebrow">
          {entry ? 'WELCOME' : operations ? 'SERVICE OPERATIONS' : admin ? 'PARTNER MANAGEMENT' : 'YOUR BUSINESS, CONNECTED'}
        </div>
        <h1>{title}</h1>
        {children}
      </main>
      <footer className="vp-footer">Snackify · ApplyWizz</footer>
    </div>
  );
}
function ErrorMessage({ error }) {
  return error ? (
    <p className="vp-error" role="alert">
      {error}
    </p>
  ) : null;
}
export function VendorLogin({ client, onSession, onEmployeeAccess, employeeHref = '/login' }) {
  const [mode, setMode] = useState('owner');
  const [email, setEmail] = useState('');
  const [countryCode, setCountryCode] = useState('+91');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function changeMode(next) {
    if (busy) return;
    setMode(next);
    setPassword('');
    setError('');
  }
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const identifier = mode === 'owner' ? email.trim() : countryCode.trim() + phone.trim();
    setError('');
    if (mode === 'staff' && !/^\+[1-9]\d{7,14}$/.test(identifier)) {
      setError('Enter a country code and phone number.');
      return;
    }
    setBusy(true);
    try {
      const result = await client.login(identifier, password);
      onSession(result);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
      setPassword('');
    }
  }
  const fieldClass = 'mt-2 block w-full min-w-0 rounded-2xl border border-white/15 bg-white/5 px-4 py-3 text-white outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-400/30 disabled:opacity-50';
  return <LoginLayout vendor switchTo={employeeHref} onSwitch={e => { if (busy) e.preventDefault(); else onEmployeeAccess?.(e); }}>
    <div className="space-y-5">
      <div><h2 className="text-white text-lg font-bold mb-1" style={{fontFamily:"'Space Grotesk', sans-serif"}}>Vendor sign in</h2><p className="text-white/60 text-sm">{mode === 'owner' ? 'Use the email address on your owner invitation.' : 'Use your staff phone number and password.'}</p></div>
      <fieldset disabled={busy} className="space-y-2"><legend className="text-sm text-white/70 mb-2">Sign in as</legend><div className="grid grid-cols-2 gap-2">{['owner', 'staff'].map(value => <label key={value} className={`flex cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 py-3 text-sm font-semibold ${mode === value ? 'border-blue-400/60 bg-blue-400/15 text-blue-200' : 'border-white/15 text-white/60'}`}><input type="radio" name="vendor-login-mode" value={value} checked={mode === value} onChange={() => changeMode(value)} className="accent-blue-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-300"/>{value === 'owner' ? 'Owner' : 'Staff'}</label>)}</div></fieldset>
      <form onSubmit={submit} className="space-y-3">
        {mode === 'owner' ? <label className="block text-sm text-white/70">Email<input type="email" autoComplete="username" required disabled={busy} value={email} onChange={e => setEmail(e.target.value)} className={fieldClass}/></label> : <div><div className="grid grid-cols-[108px_minmax(0,1fr)] gap-3"><label className="block text-sm text-white/70">Country code<input type="tel" autoComplete="tel-country-code" required disabled={busy} pattern="\+[1-9][0-9]{0,3}" maxLength={5} value={countryCode} onChange={e => setCountryCode(e.target.value)} className={fieldClass}/></label><label className="block text-sm text-white/70">Phone number<input type="tel" inputMode="numeric" autoComplete="tel-national" required disabled={busy} pattern="[0-9]{4,14}" maxLength={14} value={phone} onChange={e => setPhone(e.target.value)} className={fieldClass}/></label></div><p className="mt-2 text-xs text-white/60">{countryCode === '+91' ? 'India (+91). Change the country code if needed.' : 'Enter your local number without the country code.'}</p></div>}
        <label className="block text-sm text-white/70">Password<input type="password" autoComplete="current-password" required disabled={busy} value={password} onChange={e => setPassword(e.target.value)} className={fieldClass}/></label>
        {error && <p role="alert" className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-300">{error}</p>}
        <button disabled={busy} className="w-full rounded-2xl py-3.5 text-sm font-bold text-white disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-300" style={{background:'linear-gradient(90deg, #2C76FF, #29FE29)'}}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      {mode === 'owner' && <Link to="/vendor/forgot-password" className="inline-block text-sm text-blue-300 underline underline-offset-4">Forgot password?</Link>}
      <p className="text-xs text-white/60">{mode === 'owner' ? 'Need an invitation or help signing in? Contact your administrator. No employee or Invoice account is needed.' : 'Need a password reset? Contact your vendor owner.'}</p>
    </div>
  </LoginLayout>;
}

export function VendorAccept({ client }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  // Keep proof in memory; strip it from browser history before any later navigation.
  const [token] = useState(
    () => new URLSearchParams(window.location.hash.slice(1)).get('token_hash') || ''
  );
  useEffect(() => {
    if (window.location.hash)
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }, []);
  async function submit(e) {
    e.preventDefault();
    setError('');
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    if (!token) {
      setError('This invitation is missing or expired. Ask your administrator to resend it.');
      return;
    }
    setBusy(true);
    try {
      await client.accept(token, password);
      setDone(true);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
      setPassword('');
      setConfirm('');
    }
  }
  return (
    <VendorFrame title="Accept your invitation">
      <section className="vp-card vp-narrow">
        {done ? (
          <>
            <span className="vp-icon">
              <ShieldCheck size={26} />
            </span>
            <h2>Welcome to Vendor access</h2>
            <p role="status">Your account is ready. Sign in to continue.</p>
            <a className="vp-primary vp-button-link" href="/vendor/login">
              Sign in to Vendor access
            </a>
          </>
        ) : (
          <>
            <p className="vp-muted">Choose a personal password to activate your owner account.</p>
            <form onSubmit={submit}>
              <label>
                New password
                <input
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={128}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              <p className="vp-help">Use at least 12 characters.</p>
              <label>
                Confirm password
                <input
                  type="password"
                  autoComplete="new-password"
                  required
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
              </label>
              <ErrorMessage error={error} />
              <button className="vp-primary" disabled={busy || !token}>
                {busy ? 'Activating…' : 'Activate owner account'}
              </button>
            </form>
            {!token && (
              <ErrorMessage error="Invitation missing. Open the link in your invitation email, or ask your administrator to resend it." />
            )}
          </>
        )}
      </section>
    </VendorFrame>
  );
}
