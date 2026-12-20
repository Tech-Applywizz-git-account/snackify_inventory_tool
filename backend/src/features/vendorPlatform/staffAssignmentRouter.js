import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { jwtSessionId } from './nativeAuth.js';
export function createStaffAssignmentRouter(service, { enabled = false } = {}) {
  const router = Router();
  const gate = (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!enabled)
      return res
        .status(404)
        .json({ code: 'FEATURE_DISABLED', error: 'Service assignments are not enabled.' });
    next();
  };
  const sid = (req) => jwtSessionId(req.jwt);
  const wrap = (fn) => async (req, res) => {
    try {
      res.json({ data: await fn(req) });
    } catch (e) {
      res.status(e.status || 503).json({
        code: e.code || 'ASSIGNMENTS_UNAVAILABLE',
        error:
          e.status && e.status < 500
            ? e.message
            : 'Service assignments are unavailable. Refresh before retrying.',
      });
    }
  };
  const limit = rateLimit({
    windowMs: 900000,
    max: 40,
    keyGenerator: (req) => req.user.id,
    standardHeaders: true,
    legacyHeaders: false,
  });
  router.get(
    '/services/:serviceId/staff-assignments',
    gate,
    wrap((req) => service.serviceStaff(req.user, sid(req), req.params.serviceId, req.query))
  );
  router.get(
    '/staff/:id/permissions',
    gate,
    wrap((req) => service.permissions(req.user, sid(req), req.params.id, req.query))
  );
  router.put(
    '/staff/:id/permissions',
    gate,
    limit,
    wrap((req) =>
      service.setPermissions(
        req.user,
        sid(req),
        req.params.id,
        req.body,
        req.get('Idempotency-Key')
      )
    )
  );
  router.put(
    '/staff/:id/services/:serviceId',
    gate,
    limit,
    wrap((req) =>
      service.assignService(
        req.user,
        sid(req),
        req.params.id,
        req.params.serviceId,
        req.body,
        req.get('Idempotency-Key')
      )
    )
  );
  router.get(
    '/assigned-services',
    gate,
    wrap((req) => service.assignedServices(req.user, sid(req), req.query))
  );
  return router;
}
