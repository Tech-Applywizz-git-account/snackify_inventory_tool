import { Router } from 'express';
import { jwtSessionId } from './nativeAuth.js';
export function createVendorAllocationRouter(service, {fulfilmentEnabled = false, dailyOperations} = {}) {
  const router = Router();
  const wrap = (fn) => async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      res.json({ data: await fn(req) });
    } catch (error) {
      const status = Number.isInteger(error.status) ? error.status : 503;
      res
        .status(status)
        .json({
          error:
            status >= 500
              ? 'Vendor service data is temporarily unavailable. Please try again.'
              : error.message,
          code: error.code || 'VENDOR_SERVICES_UNAVAILABLE',
        });
    }
  };
  router.get('/admin/daily-operations', wrap(req => dailyOperations.list(req.user, req.query)));
  router.get(
    '/admin/weekly-schedule',
    wrap((req) => service.weekly(req.user))
  );
  router.put(
    '/admin/weekly-schedule',
    wrap((req) => service.saveSchedule(req.user, req.body))
  );
  router.put('/admin/weekly-schedule/:id/lifecycle', wrap(req =>
    service.scheduleLifecycle(req.user, req.params.id, req.body, req.get('Idempotency-Key'))));
  router.get(
    '/admin/services',
    wrap((req) => service.adminServices(req.user, req.query))
  );
  router.post(
    '/admin/services/materialize',
    wrap((req) => service.materialize(req.user, req.body))
  );
  router.get(
    '/admin/services/:id/preview',
    wrap((req) => service.preview(req.user, req.params.id))
  );
  router.post(
    '/admin/services/:id/send-count',
    wrap((req) => service.publish(req.user, req.params.id, req.body, req.get('Idempotency-Key')))
  );
  router.get(
    '/services',
    wrap((req) => service.ownerServices(req.user, jwtSessionId(req.jwt), req.query))
  );
  router.get(
    '/services/:id',
    wrap((req) => service.ownerService(req.user, jwtSessionId(req.jwt), req.params.id))
  );
  router.post(
    '/services/:id/respond',
    wrap((req) =>
      service.respond(
        req.user,
        jwtSessionId(req.jwt),
        req.params.id,
        req.body,
        req.get('Idempotency-Key')
      )
    )
  );
  router.post('/services/:id/fulfilment', (_req,res,next)=>fulfilmentEnabled?next():res.status(404).set('Cache-Control','no-store').json({code:'FEATURE_DISABLED',error:'Owner fulfilment is not enabled.'}), wrap((req) =>
    service.fulfil(req.user, jwtSessionId(req.jwt), req.params.id, req.body, req.get('Idempotency-Key'))));
  router.get('/operations/services',wrap(req=>service.deliveries(req.user,req.query)));
  router.post('/operations/services/:id/delivery',wrap(req=>service.confirmDelivery(req.user,jwtSessionId(req.jwt),req.params.id,req.body,req.get('Idempotency-Key'))));
  return router;
}
