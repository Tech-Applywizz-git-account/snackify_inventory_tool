import { useState } from 'react';
import {useSearchParams} from '../Links.jsx';
import { VendorFrame } from './Views.jsx';
import { WeeklyDefaultsView } from './WeeklyDefaultsView.jsx';
export function WeeklySetupView({ client, onLogout }) {
  const [notice, setNotice] = useState('');
  const [editing,setEditing]=useState(false);
  const [params]=useSearchParams();
  const requestedVendor=params.get('setup')==='add'?params.get('vendor_id'):null;
  return (
    <VendorFrame title={editing?'Weekly default setup':'Weekly vendor setup'} admin onLogout={onLogout}>
      <p className="vp-page-description">
        Manage regular vendors, rates, extras and operational times. Review and publish dated counts
        from Daily meals.
      </p>
      {notice && (
        <p className="vp-success" role="status">
          {notice}
        </p>
      )}
      <WeeklyDefaultsView client={client} onNotice={setNotice} initialVendorId={requestedVendor} onEditorChange={setEditing} />
    </VendorFrame>
  );
}
