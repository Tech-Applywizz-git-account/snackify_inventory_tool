import {createStaffCheckinRouter} from './staffCheckinRouter.js';
import {createWorkspaceService} from './workspaceService.js';
import {createDailyOperationsService} from './dailyOperationsService.js';
import {createMealScanRouter} from './mealScanRouter.js';
import {createStaffAssignmentRouter} from './staffAssignmentRouter.js';
import {createStaffRouters} from './staffRouter.js';
import {createPaymentRouter} from './paymentRouter.js';
import {createInvoiceRouter} from './invoiceRouter.js';
import { createVendorAllocationRouter } from './allocationRouter.js';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { jwtSessionId } from './nativeAuth.js';

export function createVendorPlatformRouters(service, allocation, { workspaceRepo, publishedCounts, checkin, checkinEnabled=false, release, recoveryEnabled = false, fulfilmentEnabled = false, countEmail, invoices, invoicesEnabled = false, payments, paymentsEnabled = false, staff, staffEnabled = false, assignments, assignmentsEnabled = false, scans, scanningEnabled = false, reports, comparisonEnabled = false, authMax = 30, staffLoginMax = 10, clock } = {}) {
  const auth = Router();
  const api = Router();
  if(staff){const staffRoutes=createStaffRouters(staff,{enabled:staffEnabled,assignmentsEnabled,scanningEnabled,checkinEnabled,comparisonEnabled,loginMax:staffLoginMax});auth.use(staffRoutes.auth);api.use(staffRoutes.api);}
  if(checkin)api.use(createStaffCheckinRouter(checkin,{enabled:checkinEnabled}));
  if(scans)api.use(createMealScanRouter(scans,{enabled:scanningEnabled,reports,comparisonEnabled}));
  if(assignments)api.use(createStaffAssignmentRouter(assignments,{enabled:assignmentsEnabled}));
  const wrap = (fn) => async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      await fn(req, res);
    } catch (error) {
      const status = Number.isInteger(error.status) ? error.status : 503;
      res
        .status(status)
        .json({
          error:
            status >= 500
              ? 'Vendor access is temporarily unavailable. Please contact your administrator.'
              : error.message,
          code: error.code || 'VENDOR_UNAVAILABLE',
        });
    }
  };
  const daily=allocation?createDailyOperationsService({allocation,release,clock,
    emailStatus:countEmail?(actor,id)=>countEmail.status(actor,id):undefined}):undefined;
  if(workspaceRepo){
    const workspace=createWorkspaceService({repo:workspaceRepo,allocation,
      daily,
      assignments,scans,reports,config:{fulfilmentEnabled,allocationEnabled:!!allocation,invoicesEnabled,paymentsEnabled,staffEnabled,assignmentsEnabled,scanningEnabled,comparisonEnabled}});
    api.get('/workspace',wrap(async(req,res)=>res.json({data:await workspace.read(req.user,jwtSessionId(req.jwt),req.query)})));
  }
  auth.use(
    rateLimit({ windowMs: 15 * 60 * 1000, max: authMax, message:{code:'RATE_LIMITED',error:'Too many sign-in attempts. Please wait before trying again.'}, standardHeaders: true, legacyHeaders: false })
  );
  const recoveryGate=(_req,res,next)=>recoveryEnabled?next():res.status(404).set('Cache-Control','no-store').json({code:'FEATURE_DISABLED',error:'Owner password recovery is not available yet. Contact your administrator.'});
  auth.post('/forgot-password',recoveryGate,wrap(async(req,res)=>res.json({data:await service.forgotPassword(req.body)})));
  auth.post('/reset-password',recoveryGate,wrap(async(req,res)=>res.json({data:await service.resetPassword(req.body)})));
  auth.post(
    '/login',
    wrap(async (req, res) => res.json(await service.login(req.body)))
  );
  auth.post(
    '/accept',
    wrap(async (req, res) => res.json({ data: await service.accept(req.body) }))
  );
  api.get(
    '/me',
    wrap(async (req, res) => res.json({ data: {...await service.me(req.user, jwtSessionId(req.jwt)),staff_feature_enabled:staffEnabled,staff_assignment_feature_enabled:assignmentsEnabled,meal_scanning_feature_enabled:scanningEnabled,scan_comparison_feature_enabled:comparisonEnabled} }))
  );
  api.get(
    '/admin/vendors',
    wrap(async (req, res) => res.json({ data: await service.list(req.user) }))
  );
  api.post(
    '/admin/vendors',
    wrap(async (req, res) =>
      res.status(201).json({ data: await service.invite(req.user, req.body) })
    )
  );
  api.post(
    '/admin/vendors/:id/invitation',
    wrap(async (req, res) => res.json({ data: await service.resend(req.user, req.params.id) }))
  );
  api.post('/logout',wrap(async(req,res)=>res.json({data:await service.logout(req.user,jwtSessionId(req.jwt))})));
  api.get('/admin/vendors/:id/recovery',wrap(async(req,res)=>res.json({data:await service.recoveryStatus(req.user,req.params.id)})));
  api.post('/admin/vendors/:id/recovery/restart',wrap(async(req,res)=>res.json({data:await service.restartRecovery(req.user,req.params.id,req.body)})));
  if(countEmail) api.get('/admin/services/:id/count-email-status',wrap(async(req,res)=>res.json({data:await countEmail.status(req.user,req.params.id)})));
  api.use(createInvoiceRouter(invoices,{enabled:invoicesEnabled}));
  api.use(createPaymentRouter(payments,{enabled:paymentsEnabled}));
  if(release)api.get('/admin/release-status',wrap(async(req,res)=>res.json({data:await release.status(req.user,req.query)})));
  if(countEmail)api.post('/admin/services/:id/count-email-retry',wrap(async(req,res)=>res.json({data:await countEmail.reviewRetry(req.user,req.params.id,req.body,req.get('Idempotency-Key'))})));
  if (publishedCounts) {
    api.get('/services', wrap(async (req, res) => res.json({
      data: await publishedCounts.list(req.user, jwtSessionId(req.jwt), req.query),
    })));
    api.get('/services/:id', wrap(async (req, res) => res.json({
      data: await publishedCounts.detail(req.user, jwtSessionId(req.jwt), req.params.id),
    })));
  }
  if(allocation) api.use(createVendorAllocationRouter(allocation, {fulfilmentEnabled,dailyOperations:daily}));
  else api.use(['/admin/weekly-schedule','/admin/services','/admin/daily-operations','/services'],(_req,res)=>res.status(404).json({error:'Vendor service allocation is not enabled.',code:'FEATURE_DISABLED'}));
  return { auth, api };
}
