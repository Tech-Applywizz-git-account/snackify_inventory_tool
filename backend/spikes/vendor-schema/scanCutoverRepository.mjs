import { Router } from 'express';
import { z } from 'zod';
import { jwtSessionId } from '../../src/features/vendorPlatform/nativeAuth.js';
import { requireVendorAdmin } from '../../src/features/vendorPlatform/service.js';
import { schema, row, rows, fail, conflict, serviceDocument, officeScope } from './staffOperationsRepository.mjs';

const uuid = z.string().uuid();
const time = z.string().datetime({ offset: true });
const importInput = z.object({
  classification: z.enum(['office', 'unclassified']),
  evidence: z.string().trim().min(10).max(2000),
}).strict();
const cutoverInput = z.object({
  expected_version: z.number().int().positive(),
  opens_at: time,
  closes_at: time,
  reversal_until: time,
  reason: z.string().trim().min(3).max(500),
}).strict();

function parse(spec, value) {
  const result = spec.safeParse(value);
  if (!result.success) fail(400, 'INVALID_INPUT', 'Review the scan cutover details.');
  return result.data;
}

const historicalChecks = (tx, service) => rows(tx, `
  SELECT c.id AS legacy_id,c.meal_booking_id AS booking_id,c.meal_date::text,c.meal_choice,
    c.checked_in_by AS actor_id,c.checked_in_at,
    coalesce(i.legacy_classification,'review_required') AS classification,
    i.service_id AS imported_service_id,i.vendor_id AS imported_vendor_id,i.legacy_evidence,
    EXISTS (SELECT 1 FROM jsonb_to_recordset(r.booking_roster) b(booking_id uuid,choice text)
      WHERE b.booking_id=c.meal_booking_id AND b.choice=c.meal_choice) AS has_current_manifest
  FROM public.meal_checkins c
  JOIN ${schema}.vendor_service_revisions r ON r.id=$2
  LEFT JOIN ${schema}.vendor_service_activity i ON i.legacy_checkin_id=c.id
  WHERE c.meal_date=$1 ORDER BY c.checked_in_at,c.id`, [service.meal_date,service.current_revision.id]);

export function createScanCutoverProofRouter(db, clock) {
  const router = Router();
  function action(write, run) {
    return async (req,res) => {
      res.set('Cache-Control','no-store');
      try {
        requireVendorAdmin(req.user);
        const id = parse(uuid,req.params.id);
        const data = await db.transaction(async tx => {
          const actor = req.user.id;
          const scope = await officeScope(tx,actor,jwtSessionId(req.jwt));
          requireVendorAdmin({ ...req.user,role:scope.role });
          // Serialize history classification, legacy writes and activation.
          if (write) await tx.exec('LOCK TABLE public.meal_checkins IN SHARE ROW EXCLUSIVE MODE');
          const service = await serviceDocument(tx,id,{write});
          return run(tx,service,actor,req);
        });
        res.json({ data });
      } catch (error) {
        res.status(error.status || 503).json({
          code:error.status ? error.code : 'SCAN_CUTOVER_UNAVAILABLE',
          error:error.status ? error.message : 'Scan cutover could not be completed.',
        });
      }
    };
  }

  router.get('/services/:id/legacy-checkins',action(false,historicalChecks));

  router.post('/services/:id/legacy-checkins/:legacyId/import',action(true,async (tx,service,actor,req) => {
    const { classification,evidence } = parse(importInput,req.body);
    const legacyId = parse(uuid,req.params.legacyId);
    if (service.scans_open_at) conflict('SCAN_CUTOVER','This service has already moved to side-specific scanning.');
    const record = (await historicalChecks(tx,service)).find(c => c.legacy_id === legacyId);
    if (!record?.has_current_manifest) fail(404,'NOT_FOUND','Historical check-in is outside the published booking roster.');
    if (record.imported_service_id) {
      if (record.imported_service_id === service.id && record.imported_vendor_id === service.vendor_id
        && record.classification === classification && record.legacy_evidence === evidence)
        return { legacy_id:legacyId, classification };
      conflict('SCAN_MAPPING_REQUIRED','Historical check-in already has different import evidence.');
    }
    if (classification === 'office' && !record.actor_id)
      conflict('SCAN_MAPPING_REQUIRED','Historical check-in has no attributed actor.');
    const mapping = await row(tx,`INSERT INTO ${schema}.vendor_service_activity
      (kind,vendor_id,service_id,revision_id,legacy_checkin_id,legacy_classification,legacy_evidence)
      VALUES ('legacy_import',$1,$2,$3,$4,$5,$6) RETURNING id`,
    [service.vendor_id,service.id,service.current_revision.id,legacyId,classification,evidence]);
    if (classification === 'office') {
      const state = await row(tx,`INSERT INTO ${schema}.vendor_service_activity
        (kind,vendor_id,service_id,revision_id,booking_id,side,active)
        VALUES ('scan',$1,$2,$3,$4,'office',false) RETURNING id`,
      [service.vendor_id,service.id,service.current_revision.id,record.booking_id]);
      const event = await row(tx,`INSERT INTO ${schema}.vendor_events
        (vendor_id,actor_id,action,subject_id,scan_activity_id,value,occurred_at,legacy_import_id,scan_revision_id)
        VALUES ($1,$2,'scan_import',$3,$4,'office',$5,$6,$7) RETURNING id`,
      [service.vendor_id,record.actor_id,service.id,state.id,record.checked_in_at,mapping.id,service.current_revision.id]);
      await tx.query(`UPDATE ${schema}.vendor_service_activity SET active=true,active_event_id=$2 WHERE id=$1`,
        [state.id,event.id]);
    }
    await tx.query(`INSERT INTO ${schema}.vendor_events(vendor_id,actor_id,action,subject_id,reason,value,occurred_at)
      VALUES ($1,$2,'legacy_scan_classified',$3,$4,$5,$6)`,
    [service.vendor_id,actor,mapping.id,evidence,classification,clock()]);
    return { legacy_id:legacyId,classification };
  }));

  router.post('/services/:id/scan-cutover',action(true,async (tx,service,actor,req) => {
    const input = parse(cutoverInput,req.body);
    if (service.version !== input.expected_version) conflict('STALE_VERSION','Service changed. Refresh before approving cutover.');
    if (service.scans_open_at) conflict('SCAN_CUTOVER','This service already has an approved scan window.');
    if (Date.parse(input.opens_at) >= Date.parse(input.closes_at)
      || Date.parse(input.closes_at) > Date.parse(input.reversal_until))
      fail(422,'CONFIGURATION_INCOMPLETE','Enter a valid scan window and reversal deadline.');
    const history = await historicalChecks(tx,service);
    if (history.some(c => c.classification === 'review_required'
      || (c.imported_service_id === service.id && (!c.has_current_manifest || c.imported_vendor_id !== service.vendor_id))))
      fail(422,'CONFIGURATION_INCOMPLETE','Review same-date historical check-ins before cutover.');
    await tx.query(`UPDATE ${schema}.vendor_services SET scans_vendor_id=vendor_id,scans_open_at=$2,
      scans_close_at=$3,scan_reversal_until=$4,version=version+1 WHERE id=$1`,
    [service.id,input.opens_at,input.closes_at,input.reversal_until]);
    await tx.query(`INSERT INTO ${schema}.vendor_events(vendor_id,actor_id,action,subject_id,reason,occurred_at)
      VALUES ($1,$2,'scan_cutover_approved',$3,$4,$5)`,[service.vendor_id,actor,service.id,input.reason,clock()]);
    return { service_id:service.id,enabled:true };
  }));

  return router;
}
