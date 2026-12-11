import { Router } from 'express';
import { z } from 'zod';
import { isMealDate, istDateAndMinutes } from '../features/mealCheckin/service.js';
import { loadDailyMealReport } from '../lib/dailyMealReport.js';
import { renderDailyMealReportImage } from '../lib/dailyMealReportImage.js';
import { renderDailyMealReportPdf } from '../lib/dailyMealReportPdf.js';
import { MEAL_CHECKIN_DATA_START } from '../lib/mealAttendanceReport.js';
import { requireRole } from '../middleware/auth.js';

const querySchema = z
  .object({
    date: z.string().refine(isMealDate, 'Select a valid meal date.'),
    shift: z.enum(['day', 'night']),
  })
  .strict();

export function createDailyMealReportRouter({
  supabase,
  now = () => new Date(),
  renderImage = renderDailyMealReportImage,
}) {
  const router = Router();
  router.use(requireRole('leadership'));
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  const handle = (format) => async (req, res, next) => {
    try {
      const query = querySchema.safeParse(req.query);
      if (!query.success)
        return res.status(400).json({
          error: 'Select one valid date and a Day or Night shift. Date ranges are not supported.',
        });
      const timestamp = now();
      const { date, shift } = query.data;
      if (date < MEAL_CHECKIN_DATA_START || date > istDateAndMinutes(timestamp).date) {
        return res
          .status(400)
          .json({ error: `Select a date from ${MEAL_CHECKIN_DATA_START} through today (IST).` });
      }
      const report = await loadDailyMealReport(supabase, { date, shift, now: timestamp });
      if (!format) return res.json(report);
      const output =
        format === 'pdf' ? await renderDailyMealReportPdf(report) : await renderImage(report);
      res.type(format === 'pdf' ? 'application/pdf' : 'png');
      res.set(
        'Content-Disposition',
        `attachment; filename="daily-meal-report-${date}-${shift}.${format === 'pdf' ? 'pdf' : 'png'}"`
      );
      return res.send(output);
    } catch (error) {
      return next(error);
    }
  };
  router.get('/', handle(false));
  router.get('/image', handle('png'));
  router.get('/pdf', handle('pdf'));
  return router;
}
