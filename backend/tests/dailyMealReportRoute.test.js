import assert from 'node:assert/strict';
import { Readable, Writable } from 'node:stream';
import { test } from 'node:test';
import express from 'express';

const route = await import('../src/routes/dailyMealReport.js').catch(() => ({}));
const date = '2026-11-19';
const now = () => new Date(`${date}T06:00:00Z`);

function database({ fail = false, many = false } = {}) {
  return { from(table) {
    const filters = {};
    const chain = { select() { return chain; }, eq(key, value) { filters[key] = value; return chain; }, order() { return chain; },
      async range(from, to) {
        if (fail) return { error: new Error('Database unavailable') };
        let rows = table === 'profiles' ? Array.from({ length: many ? 1002 : 1 }, (_, i) => ({ id: `person-${i}`, full_name: `Person ${i}`, active: true }))
          : table === 'meal_bookings' ? [{ id: 'booking', user_id: 'person-0', meal_date: date, choice: 'egg' }] : [];
        rows = rows.filter((row) => Object.entries(filters).every(([key, value]) => row[key] === value));
        return { data: rows.slice(from, to + 1), error: null };
      } };
    return chain;
  } };
}

async function request(path, { role = 'leadership', db = database(), renderImage } = {}) {
  const app = express();
  app.use((req, _res, next) => { req.user = role ? { role } : null; next(); });
  app.use('/report', route.createDailyMealReportRouter({ supabase: db, now, renderImage }));
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: error.message }));
  const req = new Readable({ read() { this.push(null); } });
  req.url = path; req.method = 'GET'; req.headers = {};
  const headers = {};
  const chunks = [];
  const res = new Writable({ write(chunk, _encoding, callback) { chunks.push(Buffer.from(chunk)); callback(); } });
  res.statusCode = 200;
  res.setHeader = (key, value) => { headers[key.toLowerCase()] = value; };
  res.getHeader = (key) => headers[key.toLowerCase()];
  res.removeHeader = (key) => { delete headers[key.toLowerCase()]; };
  return new Promise((resolve, reject) => {
    res.end = (chunk) => {
      if (chunk) chunks.push(Buffer.from(chunk));
      const body = Buffer.concat(chunks);
      resolve({ status: res.statusCode, headers, body, json: () => JSON.parse(body.toString()) });
    };
    app.handle(req, res, reject);
  });
}

test('daily API requires leadership and validates single date and shift', async () => {
  assert.equal(typeof route.createDailyMealReportRouter, 'function', 'daily API exists');
  for (const [role, status] of [[null, 401], ['staff', 403]]) {
    assert.equal((await request(`/report?date=${date}&shift=day`, { role })).status, status);
  }
  for (const query of ['date=2026-02-30&shift=day', `date=${date}&shift=bad`, 'date=2026-11-20&shift=day', 'date=2026-01-01&shift=day', `date=${date}`, `date=${date}&shift=day&from=${date}`]) {
    assert.equal((await request(`/report?${query}`)).status, 400, query);
  }
});

test('daily API returns complete roster across pages and propagates database errors', async () => {
  assert.equal(typeof route.createDailyMealReportRouter, 'function');
  const result = await request(`/report?date=${date}&shift=day`, { db: database({ many: true }) });
  assert.equal(result.status, 200);
  assert.equal(result.json().counts.total_active, 1002);
  assert.equal(result.json().counts.not_booked, 1001);
  assert.equal(result.headers['cache-control'], 'private, no-store');
  assert.equal((await request(`/report?date=${date}&shift=day`, { db: database({ fail: true }) })).status, 500);
});

test('PNG endpoint uses the same computed report and returns attachment headers', async () => {
  assert.equal(typeof route.createDailyMealReportRouter, 'function');
  let rendered;
  const result = await request(`/report/image?date=${date}&shift=day`, { renderImage: (report) => { rendered = report; return Buffer.from('PNG'); } });
  const preview = await request(`/report?date=${date}&shift=day`);
  assert.equal(result.status, 200);
  assert.deepEqual(rendered, preview.json());
  assert.match(result.headers['content-type'], /image\/png/);
  assert.match(result.headers['content-disposition'], /daily-meal-report-2026-11-19-day\.png/);
  assert.equal(result.body.toString(), 'PNG');
  const realImage = await request(`/report/image?date=${date}&shift=day`);
  assert.equal(realImage.status, 200);
  assert.deepEqual(realImage.body.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
});

test('daily PDF endpoint authenticates, validates filters and returns a real PDF attachment', async () => {
  const result = await request(`/report/pdf?date=${date}&shift=day`);
  assert.equal(result.status, 200);
  assert.match(result.headers['content-type'], /application\/pdf/);
  assert.match(result.headers['content-disposition'], /daily-meal-report-2026-11-19-day\.pdf/);
  assert.equal(result.headers['cache-control'], 'private, no-store');
  assert.equal(result.body.subarray(0, 5).toString(), '%PDF-');
  assert.equal((await request(`/report/pdf?date=${date}&shift=day`, { role: null })).status, 401);
  assert.equal((await request(`/report/pdf?date=${date}&shift=day`, { role: 'staff' })).status, 403);
  assert.equal((await request(`/report/pdf?date=${date}&shift=bad`)).status, 400);
});
