import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildDailyMealReport } from '../src/lib/dailyMealReport.js';

const image = await import('../src/lib/dailyMealReportImage.js').catch(() => ({}));
const date = '2026-11-19';
const fixture = () => buildDailyMealReport({ date, shift: 'day', now: new Date(`${date}T06:00:00Z`),
  profiles: [{ id: 'a', active: true, full_name: 'Asha <script> & a very long name that should wrap completely without clipping', employee_code: 'AW-01' }, { id: 'b', active: true, full_name: 'Skipped Person' }],
  preferences: [], bookings: [{ id: 'ba', user_id: 'a', choice: 'veg', meal_date: date }, { id: 'bb', user_id: 'b', choice: 'skip', meal_date: date }], checkins: [],
});

test('renders a real PNG with readable dimensions and all explanatory footer content', async () => {
  assert.equal(typeof image.renderDailyMealReportImage, 'function', 'PNG renderer exists');
  const png = await image.renderDailyMealReportImage(fixture());
  assert.deepEqual(png.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  assert.equal(png.readUInt32BE(16), 1800);
  assert.ok(png.readUInt32BE(20) > 600);
  const svg = image.dailyMealReportSvg(fixture());
  assert.ok(svg.includes('&lt;script&gt;'));
  assert.ok(!svg.includes('<script>'));
  assert.ok(svg.includes('Skip selections are excluded'));
  assert.ok(svg.includes('Veg: 1'));
  assert.ok(svg.includes('Skipped Person'));
  const visibleText = [...svg.matchAll(/<text[^>]*>(.*?)<\/text>/g)].map((match) => match[1]).join(' ');
  assert.ok(visibleText.includes('without clipping'));
});

test('rejects reports exceeding image dimensions rather than truncating rows', () => {
  assert.equal(typeof image.dailyMealReportSvg, 'function');
  const report = fixture();
  report.lists.booked = Array.from({ length: 1000 }, () => report.lists.booked[0]);
  assert.throws(() => image.dailyMealReportSvg(report), /too large/i);
});
