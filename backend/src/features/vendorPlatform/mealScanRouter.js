import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { jwtSessionId } from './nativeAuth.js';
export function createMealScanRouter(
  service,
  { enabled = false, side = 'vendor', reports, comparisonEnabled = false } = {}
) {
  const router = Router();
  const gate = (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!enabled)
      return res
        .status(404)
        .json({ code: 'FEATURE_DISABLED', error: 'Meal scanning is not enabled.' });
    next();
  };
  const wrap = (fn) => async (req, res) => {
    try {
      res.json({ data: await fn(req) });
    } catch (e) {
      res.status(e.status || 503).json({
        code: e.code || 'SCANNING_UNAVAILABLE',
        error:
          e.status && e.status < 500
            ? e.message
            : 'Scanning is unavailable. Refresh the service before retrying.',
      });
    }
  };
  const sid = (req) => jwtSessionId(req.jwt);
  const limit = rateLimit({
    windowMs: 60000,
    max: 120,
    keyGenerator: (req) => req.user.id,
    standardHeaders: true,
    legacyHeaders: false,
  });
  const reportGate = (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!comparisonEnabled)
      return res
        .status(404)
        .json({ code: 'FEATURE_DISABLED', error: 'Scan comparison is not enabled.' });
    next();
  };
  router.get('/comparison-roster',reportGate,wrap(req=>reports.roster(req.user,sid(req),req.query,side)));
  router.get(
    '/scan-reports',
    reportGate,
    wrap((req) => reports.report(req.user, sid(req), req.query, side))
  );
  router.get(
    '/services/:id/scan-unmatched',
    reportGate,
    wrap((req) => reports.unmatched(req.user, sid(req), req.params.id, req.query, side))
  );
  if(side==='office')router.get('/services/:id/office-roster',gate,wrap(req=>service.officeRoster(req.user,sid(req),req.params.id,req.query)));
  router.get(
    '/scan-services',
    gate,
    wrap((req) => service.services(req.user, sid(req), req.query, side))
  );
  router.get(
    '/services/:id/' + side + '-scans',
    gate,
    wrap((req) => service.read(req.user, sid(req), req.params.id, side))
  );
  router.post(
    '/services/:id/' + side + '-scan',
    gate,
    limit,
    wrap((req) =>
      service.scan(req.user, sid(req), req.params.id, req.body, req.get('Idempotency-Key'), side)
    )
  );
  router.post(
    '/scans/:id/reverse',
    gate,
    limit,
    wrap((req) =>
      service.reverse(req.user, sid(req), req.params.id, req.body, req.get('Idempotency-Key'), side)
    )
  );
  return router;
}
