import {useEffect,useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {vendorClient,vendorSignOut} from './client.js';
import {VendorAccept,VendorFrame,VendorLogin} from './Views.jsx';

export function VendorLoginPage() {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    vendorSignOut()
      .then(() => {
        if (live) setReady(true);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, []);
  if (!ready)
    return (
      <VendorFrame>
        <p role={error ? 'alert' : 'status'}>{error || 'Switching to Vendor access…'}</p>
        {error && <a href="/vendor/login">Retry</a>}
      </VendorFrame>
    );
  return (
    <VendorLogin
      client={vendorClient}
      onSession={r => navigate(r?.data?.membership_role==='staff'?(r.data.password_required?'/vendor/change-password':'/vendor/staff-home'):'/vendor', { replace: true })}
      onEmployeeAccess={async (e) => {
        e.preventDefault();
        try {
          await vendorSignOut();
          navigate('/login', { replace: true });
        } catch (e) {
          setReady(false);
          setError(e.message);
        }
      }}
    />
  );
}
export function VendorAcceptPage() {
  return <VendorAccept client={vendorClient} />;
}
