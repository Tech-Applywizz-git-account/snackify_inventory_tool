import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildDailyMealReport } from '../src/lib/dailyMealReport.js';

const pdf = await import('../src/lib/dailyMealReportPdf.js').catch(() => ({}));
const date = '2026-11-19';
function fixture(count = 3) {
  return buildDailyMealReport({ date, shift: 'day', now: new Date(`${date}T06:00:00Z`),
    profiles: Array.from({ length: count }, (_, i) => ({ id: String(i), full_name: i === 0 ? 'Asha Venkata Subramanyam With A Very Long Name To Wrap' : `Employee ${i}`, employee_code: `AW-${i}`, active: true })),
    preferences: [], bookings: Array.from({ length: count }, (_, i) => ({ id: `b${i}`, user_id: String(i), meal_date: date, choice: ['veg', 'non_veg', 'egg', 'skip'][i % 4] })), checkins: [],
  });
}

test('daily PDF contains a summary plus five portrait text sections without raster images', async () => {
  assert.equal(typeof pdf.renderDailyMealReportPdf, 'function', 'daily PDF renderer exists');
  const result = await pdf.renderDailyMealReportPdf(fixture());
  assert.equal(result.subarray(0, 5).toString(), '%PDF-');
  const raw = result.toString('latin1');
  assert.equal([...raw.matchAll(/\/Type \/Page\b/g)].length, 6);
  assert.ok(!raw.includes('/Subtype /Image'), 'PDF must contain real text rather than a screenshot');
  assert.match(raw, /\/ToUnicode/, 'font must support selectable/searchable text');
});

test('daily PDF paginates long lists and still renders empty groups', async () => {
  assert.equal(typeof pdf.renderDailyMealReportPdf, 'function');
  const result = await pdf.renderDailyMealReportPdf(fixture(70));
  assert.ok([...result.toString('latin1').matchAll(/\/Type \/Page\b/g)].length > 6);
  const empty = await pdf.renderDailyMealReportPdf({ ...fixture(), lists: { booked: [], booked_served: [], booked_not_served: [], not_booked: [], skipped: [] } });
  assert.equal([...empty.toString('latin1').matchAll(/\/Type \/Page\b/g)].length, 6);
});

test('PDF font selection covers mixed Latin, Telugu, Devanagari and CJK names', () => {
  assert.equal(typeof pdf.dailyPdfFontRuns, 'function', 'PDF selects fonts that cover each name');
  for (const name of ['Sai సాయి', 'Ravi रवि', 'Zhang 张伟']) {
    const runs = pdf.dailyPdfFontRuns(name);
    assert.equal(runs.map((run) => run.text).join(''), name);
    assert.ok(runs.some((run) => !run.font.endsWith('/NotoSans-Regular.ttf')));
  }
});
