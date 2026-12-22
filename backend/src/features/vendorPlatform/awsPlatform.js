import { Router } from 'express';
import { getPool } from '../../lib/db.js';
import {
  getEveningReportMealDate,
  getNightShiftReportMealDate,
} from '../../lib/mealReportHelpers.js';
import {
  isGraphConfigured,
  prepareVendorMealCountSend,
  sendVendorAccountEmail,
  VENDOR_EMAIL_SENDER,
} from '../../lib/microsoftGraph.js';
import { assertCronAuthorized } from '../../lib/secrets.js';
import { createVendorAllocationService } from './allocationService.js';
import { createAutomaticReleaseService } from './automaticReleaseService.js';
import { createAwsVendorOwnerAuth } from './awsOwnerAuth.js';
import { createAwsVendorStorage } from './awsS3Storage.js';
import { createCompactVendorRepositories } from './compactRepositories.js';
import { createCompactDatabase } from './compactStagingDatabase.js';
import { createCountEmailService } from './countEmailService.js';
import { createInvoiceService } from './invoiceService.js';
import { createMealScanRouter } from './mealScanRouter.js';
import { createMealScanService } from './mealScanService.js';
import { createPaymentService } from './paymentService.js';
import { createVendorPlatformRouters } from './router.js';
import { createScanReportService } from './scanReportService.js';
import { createVendorPlatformService } from './service.js';
import { createStaffAssignmentService } from './staffAssignmentService.js';
import { createStaffCheckinService } from './staffCheckinService.js';
import { createStaffService } from './staffService.js';
import { buildVendorInvitationEmail } from './vendorEmailTemplates.js';

function invitationAppUrl(env) {
  const urls = (env.APP_PUBLIC_URL || '').split(',').map((value) => value.trim());
  const valid = urls
    .map((value) => URL.parse(value))
    .filter((url) => url && ['http:', 'https:'].includes(url.protocol));
  const local = valid.find((url) => ['localhost', '127.0.0.1'].includes(url.hostname));
  const publicUrl =
    valid.find((url) => url.hostname === 'snackify.applywizz.ai') ||
    valid.find((url) => !['localhost', '127.0.0.1'].includes(url.hostname));
  return env.NODE_ENV === 'production'
    ? publicUrl?.origin || 'https://snackify.applywizz.ai'
    : local?.origin || 'http://localhost:5173';
}

export function createAwsVendorPlatform({
  db = createCompactDatabase(getPool(), { identityProvider: 'aws' }),
  env = process.env,
  sendMail = sendVendorAccountEmail,
  prepareCountSend,
  anonymousAuth,
  vendorStorage,
  clock = () => new Date(),
} = {}) {
  const repositories = createCompactVendorRepositories(db, {
    clock,
    ownerOnlyCountEmail: true,
  });
  const native = createAwsVendorOwnerAuth(db, repositories.owner, { anonymousAuth });
  const appUrl = invitationAppUrl(env);
  const owner = createVendorPlatformService({
    repo: repositories.owner,
    native,
    appUrl,
    sessionGuardEnabled: true,
    sendInvitation(email, link) {
      const { subject, html } = buildVendorInvitationEmail({ link });
      return sendMail(email, subject, html);
    },
  });
  const countEmail = createCountEmailService({
    repo: repositories.countEmail,
    config: {
      enabled: true,
      ownerOnly: true,
      providerConfigured: prepareCountSend ? true : isGraphConfigured(),
      appUrl,
      sender: VENDOR_EMAIL_SENDER,
      maxAttempts: 3,
      retrySeconds: 300,
      leaseSeconds: 60,
      timeoutMs: 10000,
      coexistenceConfirmed: true,
    },
    prepareSend: prepareCountSend || (() => prepareVendorMealCountSend(10000)),
    recipients: async () => ({ to: [], cc: [] }),
  });
  const release = createAutomaticReleaseService({
    repo: repositories.release,
    config: { enabled: true },
    countEmail,
  });
  const allocation = createVendorAllocationService({
    repo: repositories.allocation,
    ownerAccess: repositories.ownerAccess,
    sessionGuardEnabled: true,
    fulfilmentEnabled: true,
    deliveryEnabled: true,
    queueCountEmail: (body) => countEmail.prepare(body),
    releaseStatus: (actor, query) => release.status(actor, query),
    clock,
  });
  const staff = createStaffService({
    repo: repositories.staff,
    native,
    config: {
      enabled: true,
      providerVerified: true,
      minPasswordLength: 12,
      tempSeconds: 7 * 24 * 3600,
      sessionSeconds: 12 * 3600,
    },
  });
  const assignments = createStaffAssignmentService({
    repo: repositories.assignments,
    config: { enabled: true },
  });
  const scans = createMealScanService({
    repo: repositories.scans,
    config: { enabled: true, secret: env.MEAL_CHECKIN_QR_SECRET },
  });
  const reports = createScanReportService({
    repo: repositories.reports,
    config: { enabled: true, maxDays: 31, maxPageSize: 100 },
  });
  const region = env.AWS_REGION || env.AWS_DEFAULT_REGION || 'ap-south-1';
  const bucket = env.BILLS_S3_BUCKET || '';
  const financeStorage =
    vendorStorage ||
    createAwsVendorStorage({
      bucket,
      region,
      prefix: 'vendor-invoices',
    });
  const checkinStorage =
    vendorStorage ||
    createAwsVendorStorage({
      bucket,
      region,
      prefix: 'vendor-staff-checkins',
    });
  const invoices = createInvoiceService({
    repo: repositories.invoices,
    storage: financeStorage,
    config: {
      enabled: true,
      billingBasisConfirmed: true,
      maxBytes: 10 * 1024 * 1024,
      paymentsEnabled: true,
    },
  });
  const payments = createPaymentService({
    repo: repositories.payments,
    storage: financeStorage,
    config: {
      enabled: true,
      maxBytes: 10 * 1024 * 1024,
    },
  });
  const checkin = createStaffCheckinService({
    repo: repositories.checkin,
    storage: checkinStorage,
    config: {
      enabled: checkinStorage.configured(),
    },
  });
  const { auth, api } = createVendorPlatformRouters(owner, allocation, {
    workspaceRepo: repositories.workspace,
    checkin,
    checkinEnabled: checkinStorage.configured(),
    release,
    fulfilmentEnabled: true,
    countEmail,
    invoices,
    invoicesEnabled: true,
    payments,
    paymentsEnabled: true,
    staff,
    staffEnabled: true,
    assignments,
    assignmentsEnabled: true,
    scans,
    scanningEnabled: true,
    reports,
    comparisonEnabled: true,
    clock,
  });

  // Check at the feature entry points so an unapplied vendor migration does
  // not prevent the core AWS app from starting.
  let ready = false;
  async function checkReady(_req, res, next) {
    try {
      if (!ready) {
        const {
          rows: [state],
        } = await db.query(`
          SELECT EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema='public' AND table_name='vendor_memberships'
              AND column_name='invitation_token_hash') AS invitations,
            EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema='public' AND table_name='auth_sessions'
              AND column_name='vendor_session_id') AS sessions
        `);
        ready = state.invitations && state.sessions;
      }
      if (!ready) {
        return res.status(503).json({
          error: 'Vendor onboarding requires AWS migration 009_vendor_owner_aws.sql.',
          code: 'VENDOR_SCHEMA_NOT_READY',
        });
      }
      next();
    } catch (error) {
      next(error);
    }
  }
  const officeScans = createMealScanRouter(scans, {
    enabled: true,
    side: 'office',
    reports,
    comparisonEnabled: true,
  });
  const cron = Router();
  const resolveCronTarget = (body = {}) => {
    const shift = body?.shift === 'night' ? 'night' : 'day';
    const mealDate =
      body?.meal_date ||
      (shift === 'night' ? getNightShiftReportMealDate() : getEveningReportMealDate());
    return { shift, mealDate };
  };
  cron.post('/vendor-count-release', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!assertCronAuthorized(req)) return res.status(401).json({ error: 'Unauthorized' });
    const { shift, mealDate } = resolveCronTarget(req.body);
    if (!mealDate) {
      return res.json({
        ok: true,
        skipped: true,
        reason: 'Weekend: meal-count release waits until the next scheduled shift window.',
      });
    }
    try {
      return res.json({ ok: true, data: await release.tick({ meal_date: mealDate, shift }) });
    } catch (e) {
      const status = e.status || 503;
      return res.status(status).json({
        code: e.code || 'RELEASE_UNAVAILABLE',
        error: status < 500 ? e.message : 'Automatic publication is unavailable.',
      });
    }
  });
  cron.post('/vendor-meal-count', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!assertCronAuthorized(req)) return res.status(401).json({ error: 'Unauthorized' });
    const { shift, mealDate } = resolveCronTarget(req.body);
    if (!mealDate) {
      return res.json({
        ok: true,
        skipped: true,
        reason: 'Weekend: vendor meal-count email waits until the next scheduled shift window.',
      });
    }
    try {
      return res.json({ ok: true, data: await countEmail.count({ meal_date: mealDate, shift }) });
    } catch (e) {
      const status = e.status || 503;
      return res.status(status).json({
        code: e.code || 'EMAIL_UNAVAILABLE',
        error: status < 500 ? e.message : 'Vendor count email processing is unavailable.',
      });
    }
  });
  cron.post('/vendor-email-retry', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!assertCronAuthorized(req)) return res.status(401).json({ error: 'Unauthorized' });
    try {
      return res.json({ ok: true, data: await countEmail.retry() });
    } catch (e) {
      const status = e.status || 503;
      return res.status(status).json({
        code: e.code || 'EMAIL_UNAVAILABLE',
        error: status < 500 ? e.message : 'Vendor count email retry is unavailable.',
      });
    }
  });

  return {
    auth: Router().use(checkReady, auth),
    api: Router().use(checkReady, api),
    officeScans: Router().use(checkReady, officeScans),
    cron: Router().use(checkReady, cron),
  };
}
