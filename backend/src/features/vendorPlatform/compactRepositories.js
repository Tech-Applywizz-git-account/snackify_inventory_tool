import { createNineTableAccessRepositories } from '../../../spikes/vendor-schema/accessRepository.mjs';
import { createNineTableAllocationRepository } from '../../../spikes/vendor-schema/allocationRepository.mjs';
import { createNineTableReleaseRepository, checkPreviewPublication } from '../../../spikes/vendor-schema/automaticReleaseRepository.mjs';
import { createNineTableCountEmailRepository } from '../../../spikes/vendor-schema/countEmailRepository.mjs';
import { createNineTableInvoiceRepository, createNineTablePaymentRepository } from '../../../spikes/vendor-schema/financeRepository.mjs';
import { createNineTableAssignmentRepository, createNineTableCheckinRepository } from '../../../spikes/vendor-schema/staffOperationsRepository.mjs';
import { createNineTableScanRepository } from '../../../spikes/vendor-schema/scanProofRepository.mjs';
import { createNineTableScanReportRepository } from '../../../spikes/vendor-schema/scanReadRepository.mjs';
import { createPreviewWorkspace } from '../../../spikes/vendor-schema/previewWorkspace.mjs';

export function createCompactVendorRepositories(db, {
  clock=()=>new Date(), accessClock=clock, releaseActor, ownerOnlyCountEmail = false,
} = {}) {
  const access=createNineTableAccessRepositories(db,accessClock);
  const ownerOptions={checkOwner:access.ownerCheck};
  const invoices=createNineTableInvoiceRepository(db,ownerOptions);
  const countEmail=createNineTableCountEmailRepository(db,clock,{ownerOnly:ownerOnlyCountEmail});
  const allocation=createNineTableAllocationRepository(db,clock,{
    ...ownerOptions,checkPublication:checkPreviewPublication,guardNotifications:countEmail.guardPublication,
  });
  return {
    owner:access.owner,
    staff:access.staff,
    ownerAccess:allocation.ownerAccess,
    allocation,
    invoices,
    payments:createNineTablePaymentRepository(db,clock,ownerOptions),
    assignments:createNineTableAssignmentRepository(db,access),
    checkin:createNineTableCheckinRepository(db,access,clock),
    scans:createNineTableScanRepository(db,access,clock),
    reports:createNineTableScanReportRepository(db,access),
    workspace:createPreviewWorkspace(db,access,invoices),
    countEmail,
    release:createNineTableReleaseRepository(db,clock,releaseActor,allocation),
  };
}
