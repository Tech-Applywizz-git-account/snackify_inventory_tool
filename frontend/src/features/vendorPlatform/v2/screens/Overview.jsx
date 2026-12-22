import {FacilityWork} from '../FacilityWork.jsx';
import {OfficeWork} from '../OfficeWork.jsx';
import {useVendorIdentity} from '../../VendorNavigation.jsx';
import { VendorFrame } from './Views.jsx';
import { WorkspacePanel } from './WorkspaceViews.jsx';
export function VendorOverview({ client, onLogout }) {
  const identity=useVendorIdentity();
  return (
    <VendorFrame title="My work" admin onLogout={onLogout}>
      {identity?.role==='office_boy'&&!identity.external?<OfficeWork client={client}/>:identity?.role==='facility_manager'&&!identity.external?<FacilityWork client={client}/>:<WorkspacePanel client={client} />}
    </VendorFrame>
  );
}
