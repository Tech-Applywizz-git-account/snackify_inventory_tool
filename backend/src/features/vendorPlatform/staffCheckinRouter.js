import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { jwtSessionId } from './nativeAuth.js';
export function createStaffCheckinRouter(service, { enabled = false } = {}) {
  const router = Router();
  let uploading = 0;
  const gate = (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store').set('X-Content-Type-Options', 'nosniff');
    if (!enabled)
      return res
        .status(404)
        .json({ code: 'FEATURE_DISABLED', error: 'Staff photo check-in is not enabled.' });
    next();
  };
  const fail = (e, res) =>
    res.status(e.status || 503).json({
      code: e.code || 'CHECKIN_UNAVAILABLE',
      error:
        e.status && e.status < 500
          ? e.message
          : 'Check-in is unavailable. Refresh before retrying.',
    });
  const wrap = (fn) => async (req, res) => {
    try {
      await fn(req, res);
    } catch (e) {
      fail(e, res);
    }
  };
  const sid = (req) => jwtSessionId(req.jwt);
  const limit = rateLimit({
    windowMs: 60000,
    max: 10,
    keyGenerator: (req) => req.user.id,
    standardHeaders: true,
    legacyHeaders: false,
  });
  const upload = multer({
    storage: multer.memoryStorage(),
    // Busboy counts the terminating boundary toward partsLimit. File/field
    // limits still admit exactly one photo and no caller-supplied fields.
    limits: { fileSize: 5242880, files: 1, fields: 0, parts: 2 },
  }).single('photo');
  router.get(
    '/services/:id/staff-checkin',
    gate,
    wrap(async (req, res) =>
      res.json({ data: await service.status(req.user, sid(req), req.params.id) })
    )
  );
  router.post(
    '/services/:id/staff-checkin',
    gate,
    limit,
    wrap(async (req, res) => {
      const status = await service.status(req.user, sid(req), req.params.id);
      if (!status.required)
        return res
          .status(403)
          .json({ code: 'FORBIDDEN', error: 'Only assigned staff can check in.' });
      if (uploading >= 2)
        return res
          .status(429)
          .json({ code: 'CHECKIN_BUSY', error: 'Photo processing is busy. Retry shortly.' });
      uploading++;
      try {
        await new Promise((resolve, reject) =>
          upload(req, res, (e) =>
            e
              ? reject(
                  Object.assign(Error('Capture one photo at most 5 MB.'), {
                    status: 400,
                    code: 'INVALID_PHOTO',
                  })
                )
              : resolve()
          )
        );
        res.json({
          data: await service.checkIn(
            req.user,
            sid(req),
            req.params.id,
            req.file,
            req.get('Idempotency-Key')
          ),
        });
      } finally {
        uploading--;
        if (req.file?.buffer) req.file.buffer = undefined;
      }
    })
  );
  router.get(
    '/services/:id/staff-checkins',
    gate,
    wrap(async (req, res) =>
      res.json({ data: await service.ownerList(req.user, sid(req), req.params.id, req.query) })
    )
  );
  router.get(
    '/staff-checkins/:id/photo',
    gate,
    wrap(async (req, res) => {
      const bytes = await service.photo(req.user, sid(req), req.params.id);
      res
        .type('image/jpeg')
        .set('Content-Disposition', 'inline; filename="staff-checkin.jpg"')
        .send(bytes);
    })
  );
  return router;
}
