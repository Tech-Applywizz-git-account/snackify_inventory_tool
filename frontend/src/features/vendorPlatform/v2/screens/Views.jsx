import {WorkspacePanel} from './WorkspaceViews.jsx';
import {LoginLayout} from '../../LoginLayout.jsx';
import {VendorHeader,useVendorIdentity} from '../../VendorNavigation.jsx';
import {VendorBusinessDetails,mealSetupHref} from '../VendorBusinessDetails.jsx';
import {RecoveryAdmin} from './RecoveryAdmin.jsx';
import { useEffect, useRef, useState } from 'react';
import { Building2, ShieldCheck, LogOut, Mail, RefreshCw } from 'lucide-react';
import { Link } from '../Links.jsx';
import '../../vendor.css';

export {Frame as VendorFrame} from '../Frame.jsx';
import {Frame as VendorFrame} from '../Frame.jsx';
function ErrorMessage({error}){return error?<p role="alert" className="vp-error">{error}</p>:null;}
export function AdminVendors({ client, onLogout, backHref = '/dashboard', backLabel = 'Back to Snackify', entry = false, operations = false }) {
  const [vendors, setVendors] = useState([]);
  const [details,setDetails]=useState(null);
  const detailsOrigin=useRef(null);
  function closeDetails(){
    setDetails(null);
    requestAnimationFrame(()=>{
      const origin=detailsOrigin.current;
      if(origin?.element?.isConnected){origin.element.focus({preventScroll:true});window.scrollTo({top:origin.y,behavior:'instant'});}
    });
  }
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [name, setName] = useState('');
  const [owner, setOwner] = useState('');
  const [email, setEmail] = useState('');
  async function load() {
    const data = await client.list();
    setVendors(data);
  }
  useEffect(() => {
    let live = true;
    client
      .list()
      .then((data) => {
        if (live) setVendors(data);
      })
      .catch((e) => {
        if (live) setError(e.message);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [client]);
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await client.invite({ name, owner_name: owner, owner_email: email });
      setNotice(
        result.membership.invitation_status === 'sent'
          ? 'Invitation sent. The owner can now activate their account.'
          : 'Business created, but email delivery failed. Use Resend invitation to retry.'
      );
      setName('');
      setOwner('');
      setEmail('');
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function resend(id) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await client.resend(id);
      setNotice(
        result.membership.invitation_status === 'sent'
          ? 'Invitation sent.'
          : 'Email delivery failed. Please retry.'
      );
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <VendorFrame title="Vendor businesses" admin onLogout={onLogout} backHref={backHref} backLabel={backLabel}>
      <p className="vp-page-description">Create a business and invite its owner to Snackify.</p>
      <nav className="vp-navigation" aria-label="Vendor administration"><Link className="vp-text-link" to="/vendor-weekly" preserveContext={false}>Weekly setup <span aria-hidden="true">→</span></Link></nav>
      <ErrorMessage error={error} />
      {notice && (
        <p className="vp-success" role="status">
          {notice}
        </p>
      )}
      <div className="vp-admin-grid">
        <section className="vp-card">
          <div className="vp-section-heading">
            <Mail size={20} />
            <h2>Invite a business owner</h2>
          </div>
          <p className="vp-muted">
            Owners choose their own password when accepting the invitation.
          </p>
          <form onSubmit={submit}>
            <label>
              Business name
              <input
                required
                minLength={2}
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              Owner name
              <input
                required
                minLength={2}
                maxLength={100}
                autoComplete="name"
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
              />
            </label>
            <label>
              Owner email
              <input
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <button className="vp-primary" disabled={busy}>
              {busy ? 'Working…' : 'Send invitation'}
            </button>
          </form>
        </section>
        <section className="vp-card vp-directory v2-business-directory">
          <h2>
            Business directory <span className="vp-count">{vendors.length}</span>
          </h2>
          {loading ? (
            <p role="status">Loading businesses…</p>
          ) : vendors.length === 0 ? (
            <div className="vp-empty">
              <Building2 size={32} />
              <h3>No businesses yet</h3>
              <p>Send your first owner invitation to get started.</p>
            </div>
          ) : (
            <div className="vp-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Business</th>
                    <th>Owner</th>
                    <th>Access</th>
                    <th>Invitation</th>
                  </tr>
                </thead>
                <tbody>
                  {vendors.map((v) => (
                    <tr key={v.id}>
                      <td className="v2-directory-business">
                        <strong>{v.name}</strong>
                        <span className="vp-table-sub vp-capitalize">{v.status}</span>
                        <div className="v2-business-row-actions">
                          <button type="button" className="vp-quiet" onClick={event=>{detailsOrigin.current={element:event.currentTarget,y:window.scrollY};setDetails(v);}}>View details</button>
                          {v.status==='active'&&<Link className="vp-text-link" to={mealSetupHref(v.id)}>Set up meals <span aria-hidden="true">→</span></Link>}
                        </div>
                      </td>
                      <td className="v2-directory-owner" data-label="Owner">
                        <span className="v2-directory-owner-name">{v.owner?.owner_name}</span>
                        <span className="vp-table-sub">{v.owner?.email}</span>
                        {v.owner?.status==='active' && client.recoveryStatus && <RecoveryAdmin client={client} vendor={v}/>}
                      </td>
                      <td className="v2-directory-access" data-label="Access">
                        <span
                          className={`vp-badge ${v.owner?.status === 'pending' ? 'vp-pending' : ''}`}
                        >
                          {v.owner?.status === 'active' ? 'Active owner' : 'Pending acceptance'}
                        </span>
                      </td>
                      <td className="v2-directory-invitation" data-label="Invitation">
                        {v.owner?.status === 'pending' ? (
                          <>
                            <span className="vp-table-sub">
                              {v.owner.invitation_status === 'sent'
                                ? 'Invitation sent'
                                : v.owner.invitation_status === 'delivery_failed'
                                  ? 'Delivery failed'
                                  : 'Not sent'}
                            </span>
                            <button
                              className="vp-quiet"
                              disabled={busy}
                              onClick={() => resend(v.id)}
                            >
                              <RefreshCw size={14} />
                              Resend invitation
                            </button>
                          </>
                        ) : (
                          <span className="v2-invitation-accepted">Accepted</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
      {details&&<VendorBusinessDetails vendor={details} client={client} onClose={closeDetails}/>}
    </VendorFrame>
  );
}
