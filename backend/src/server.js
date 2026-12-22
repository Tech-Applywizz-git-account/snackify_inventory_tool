// Force backend server restart to reload latest env variables
import { createHash } from 'node:crypto';
import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import morgan from 'morgan';

import { assertRequiredSecretsAtStartup } from './lib/secrets.js';
import { createAwsVendorPlatform } from './features/vendorPlatform/awsPlatform.js';
import { authMiddleware } from './middleware/auth.js';
import { errorHandler } from './middleware/errorHandler.js';
import adminRouter from './routes/admin.js';
import aiSummaryRouter from './routes/aiSummary.js';
import authRouter from './routes/auth.js';
import billsRouter from './routes/bills.js';
import billWebhookRouter from './routes/billWebhook.js';
import cafeteriaRouter, { getUiTheme } from './routes/cafeteria.js';
import cronRouter from './routes/cron.js';
import forecastsRouter from './routes/forecasts.js';
import inventoryRouter from './routes/inventory.js';
import manualPurchaseRouter from './routes/manualPurchase.js';
import mealPrintRouter from './routes/mealPrint.js';
import mealsRouter from './routes/meals.js';
import mealReviewsRouter from './routes/mealReviews.js';
import productsRouter from './routes/products.js';
import officeSuppliesRouter from './routes/officeSupplies.js';
import pushRouter from './routes/push.js';
import reportsRouter from './routes/reports.js';
import requestsRouter from './routes/requests.js';
import telegramWebhookRouter from './routes/telegramWebhook.js';
import transactionsRouter from './routes/transactions.js';
import syncCabinRouter from './routes/syncCabinCron.js';
import guestMealRouter from './routes/guestMeal.js';
import tokensRouter from './routes/tokens.js';
import supportRouter from './routes/support.js';
import mealCheckinRouter from './features/mealCheckin/router.js';
import printAgentRouter from './routes/printAgent.js';
import meRouter from './routes/me.js';

try {
  assertRequiredSecretsAtStartup();
} catch (err) {
  console.error(err.message || err);
  process.exit(1);
}

const app = express();
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';

app.use(helmet());
const defaultJson = express.json({ limit: '1mb' });
const announcementJson = express.json({ limit: '3mb' });
app.use((req, res, next) => {
  const acceptsPoster = req.method === 'POST' && /^\/api\/admin\/email-announcements\/(?:test|send)\/?$/i.test(req.path);
  return (acceptsPoster ? announcementJson : defaultJson)(req, res, next);
});
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

const configuredOrigins = (process.env.ALLOWED_ORIGINS || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim().replace(/\/$/, ''));

const allowedOrigins = [...new Set([...configuredOrigins, 'https://snackify.applywizz.ai'])];

// Local dev frontends are always allowed: local .env files may use NODE_ENV=production.
allowedOrigins.push(
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5174',
  'http://localhost:5175',
  'http://127.0.0.1:5175',
  'http://localhost:5176',
  'http://127.0.0.1:5176'
);
app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      if (allowedOrigins.includes(origin)) return cb(null, true);
      return cb(new Error(`CORS: origin ${origin} not allowed`));
    },
    credentials: true,
  })
);

app.use(
  rateLimit({
    windowMs: 60 * 1000,
    max: Number(process.env.RATE_LIMIT_MAX || 400),
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.path === '/health' || req.path.startsWith('/api/print/'),
    keyGenerator: (req) => {
      const auth = req.header('authorization') || '';
      if (auth.startsWith('Bearer ') && auth.length > 20) {
        return `tok:${createHash('sha256').update(auth.slice(7)).digest('hex').slice(0, 24)}`;
      }
      return req.ip || 'unknown';
    },
    validate: false,
  })
);

app.get('/health', (_req, res) => res.json({ ok: true, ts: new Date().toISOString() }));

app.use('/api/bills/webhook', billWebhookRouter);
app.use('/api/telegram/webhook', telegramWebhookRouter);
const vendorPlatform = createAwsVendorPlatform();
app.use('/api/auth/vendor-platform', vendorPlatform.auth);
app.use('/api/auth', authRouter);
app.use('/api/cron', cronRouter);
app.use('/api/cron', vendorPlatform.cron);
app.use('/api/cron', syncCabinRouter);
// Guest meal accept is public (secured by secret param in the URL, used from email links)
app.use('/api/guest-meal', guestMealRouter);
// Office print agent (Bearer PRINT_AGENT_TOKEN) — replaces Supabase Realtime
app.use('/api/print', printAgentRouter);

// Public: the login page needs the active theme before sign-in
app.get('/api/cafeteria/theme', getUiTheme);

app.use('/api', authMiddleware);
app.use('/api/me', meRouter);
app.use('/api/vendor-platform', vendorPlatform.api);
app.use('/api/products', productsRouter);
app.use('/api/office-supplies', officeSuppliesRouter);
app.use('/api/inventory', inventoryRouter);
app.use('/api/transactions', transactionsRouter);
app.use('/api/reports', reportsRouter);
app.use('/api/reports', aiSummaryRouter);
app.use('/api/admin', adminRouter);
app.use('/api/requests', requestsRouter);
app.use('/api/bills', billsRouter);
app.use('/api/cafeteria', cafeteriaRouter);
app.use('/api/meals', mealsRouter);
app.use('/api/meal-reviews', mealReviewsRouter);
app.use('/api/meal-checkin', vendorPlatform.officeScans);
app.use('/api/meal-checkin', mealCheckinRouter);
app.use('/api/push', pushRouter);
app.use('/api/meal-print', mealPrintRouter);
app.use('/api/tokens', tokensRouter);
app.use('/api/support', supportRouter);
app.use('/api/manual-purchases', manualPurchaseRouter);
app.use('/api/forecasts', forecastsRouter);

app.use(errorHandler);

// Always listen when run as a process (local, Docker, ECS). Skip only for serverless import.
// EC2 + Nginx: bind loopback so port 3000 is not public; Nginx proxies /api/.
if (process.env.SERVERLESS !== '1') {
  app.listen(PORT, HOST, () => {
    console.log(`[snackify-api] listening on http://${HOST}:${PORT}`);
  });
}
export default app;
