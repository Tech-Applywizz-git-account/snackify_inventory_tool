import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  YEAR_END_HOLIDAY_BOOKING_ERROR,
  getBlockedMealDateError,
  getYearEndResumeMealActions,
  isBlockedMealDate,
  isYearEndResumeReminderDay,
} from '../src/lib/blockedMealDates.js';
import {
  getAllowedActions,
  getNextWorkingDay,
  resolveMealBookingRange,
} from '../src/lib/mealBookingPolicy.js';
import { menuForDate } from '../src/lib/mealMenu.js';

test('office holiday range 24 Dec 2026 – 3 Jan 2027 is blocked', () => {
  for (const date of [
    '2026-12-24',
    '2026-12-25',
    '2026-12-26',
    '2026-12-27',
    '2026-12-28',
    '2026-12-29',
    '2026-12-30',
    '2026-12-31',
    '2027-01-01',
    '2027-01-02',
    '2027-01-03',
  ]) {
    assert.equal(isBlockedMealDate(date), true, date);
  }
});

test('days around the holiday range stay bookable', () => {
  assert.equal(isBlockedMealDate('2026-12-23'), false);
  assert.equal(isBlockedMealDate('2027-01-04'), false);
});

test('year-end holiday block explains the office closure and resume date', () => {
  assert.equal(getBlockedMealDateError('2026-12-24'), YEAR_END_HOLIDAY_BOOKING_ERROR);
  assert.equal(getBlockedMealDateError('2027-01-03'), YEAR_END_HOLIDAY_BOOKING_ERROR);
  assert.match(YEAR_END_HOLIDAY_BOOKING_ERROR, /office is closed/i);
  assert.match(YEAR_END_HOLIDAY_BOOKING_ERROR, /4 Jan 2027/);
});

test('other closed dates keep a general office-closed reason', () => {
  assert.equal(
    getBlockedMealDateError('2026-09-05'),
    'The office is closed on this date. Meal booking is not available.',
  );
});

test('4 Jan 2027 day-shift booking stays open from 23 Dec 9 AM to 3 Jan 8 PM', () => {
  assert.equal(
    getYearEndResumeMealActions('2027-01-04', 'morning', { dateStr: '2026-12-23', hour: 8, minute: 59 }).reason,
    'not_open_yet',
  );
  assert.equal(
    getYearEndResumeMealActions('2027-01-04', 'morning', { dateStr: '2026-12-23', hour: 9, minute: 0 }).reason,
    'open',
  );
  assert.equal(
    getYearEndResumeMealActions('2027-01-04', 'morning', { dateStr: '2026-12-28', hour: 21, minute: 0 }).reason,
    'open',
  );
  assert.equal(
    getYearEndResumeMealActions('2027-01-04', 'morning', { dateStr: '2027-01-03', hour: 19, minute: 59 }).reason,
    'open',
  );
  assert.equal(
    getYearEndResumeMealActions('2027-01-04', 'morning', { dateStr: '2027-01-03', hour: 20, minute: 0 }).reason,
    'locked',
  );
});

test('4 Jan 2027 night-shift booking stays open from 23 Dec 6 PM to 4 Jan 12 AM', () => {
  assert.equal(
    getYearEndResumeMealActions('2027-01-04', 'night', { dateStr: '2026-12-23', hour: 17, minute: 59 }).reason,
    'not_open_yet',
  );
  assert.equal(
    getYearEndResumeMealActions('2027-01-04', 'night', { dateStr: '2026-12-23', hour: 18, minute: 0 }).reason,
    'open',
  );
  assert.equal(
    getYearEndResumeMealActions('2027-01-04', 'night', { dateStr: '2026-12-28', hour: 11, minute: 0 }).reason,
    'open',
  );
  assert.equal(
    getYearEndResumeMealActions('2027-01-04', 'night', { dateStr: '2027-01-03', hour: 23, minute: 59 }).reason,
    'open',
  );
  assert.equal(
    getYearEndResumeMealActions('2027-01-04', 'night', { dateStr: '2027-01-04', hour: 0, minute: 0 }).reason,
    'locked',
  );
});

test('4 Jan advance booking reminders are disabled during holiday dates', () => {
  for (const date of ['2026-12-23', '2026-12-25', '2026-12-27', '2026-12-29', '2026-12-31', '2027-01-02']) {
    assert.equal(isYearEndResumeReminderDay(date), false, date);
  }
  for (const date of ['2026-12-22', '2026-12-24', '2026-12-26', '2027-01-01', '2027-01-03']) {
    assert.equal(isYearEndResumeReminderDay(date), false, date);
  }
});

test('booking policy skips the year-end holiday and opens 4 Jan on 23 Dec', () => {
  const morning = new Date('2026-12-23T09:50:00+05:30');
  assert.equal(getNextWorkingDay(morning), '2027-01-04');
  assert.equal(getAllowedActions('2027-01-04', 'morning', morning).reason, 'open');
  assert.equal(getAllowedActions('2026-12-24', 'morning', morning).reason, 'blocked');
  assert.deepEqual(menuForDate('2026-12-24'), []);
  assert.deepEqual(menuForDate('2027-01-04'), ['veg']);

  const holidayEvening = new Date('2026-12-28T21:00:00+05:30');
  assert.equal(getAllowedActions('2027-01-04', 'morning', holidayEvening).reason, 'open');
  assert.equal(getAllowedActions('2027-01-04', 'night', holidayEvening).reason, 'open');
});

test('meal booking range continues past the expired 31 Dec 2026 ceiling', () => {
  assert.equal(resolveMealBookingRange().active_until, '2027-12-31');
  assert.equal(resolveMealBookingRange({ active_until: '2026-12-31' }).active_until, '2027-12-31');
  assert.equal(resolveMealBookingRange({ active_until: '2028-06-30' }).active_until, '2028-06-30');
  assert.equal(resolveMealBookingRange({ active_from: '2026-05-20' }).active_from, '2026-05-20');
});
