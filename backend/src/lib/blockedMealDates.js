/** Dates closed for meal booking (holidays / office closed). */
export const YEAR_END_HOLIDAY_RANGE = {
  start: '2026-12-24',
  end: '2027-01-03',
};

export const YEAR_END_HOLIDAY_BOOKING_ERROR =
  'The office is closed from 24 Dec 2026 to 3 Jan 2027. Meal booking is paused and resumes on Monday, 4 Jan 2027.';

/** Continuous booking window for the first meal day after the year-end holiday. */
export const YEAR_END_RESUME_BOOKING = {
  mealDate: '2027-01-04',
  openDate: '2026-12-23',
  closeDate: '2027-01-03',
  dayOpensAt: '2026-12-23T09:00:00+05:30',
  dayClosesAt: '2027-01-03T20:00:00+05:30',
  nightOpensAt: '2026-12-23T18:00:00+05:30',
  // Midnight at the end of 3 Jan, matching the usual night-shift 12:00 AM cutoff.
  nightClosesAt: '2027-01-04T00:00:00+05:30',
};

function istStampMs(dateStr, hour = 0, minute = 0) {
  return Date.parse(
    `${dateStr}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+05:30`,
  );
}

export function getYearEndResumeMealActions(mealDate, shift = 'morning', clock = {}) {
  if (String(mealDate || '') !== YEAR_END_RESUME_BOOKING.mealDate) return null;

  const dateStr = String(clock.dateStr || '');
  const hour = Number(clock.hour);
  const minute = Number(clock.minute || 0);
  if (!dateStr || Number.isNaN(hour) || Number.isNaN(minute)) {
    return { canBook: false, canSkip: false, reason: 'error' };
  }

  const nowMs = istStampMs(dateStr, hour, minute);
  const isNight = shift === 'night';
  const opensAt = Date.parse(isNight ? YEAR_END_RESUME_BOOKING.nightOpensAt : YEAR_END_RESUME_BOOKING.dayOpensAt);
  const closesAt = Date.parse(isNight ? YEAR_END_RESUME_BOOKING.nightClosesAt : YEAR_END_RESUME_BOOKING.dayClosesAt);

  if (nowMs < opensAt) {
    return { canBook: false, canSkip: false, reason: 'not_open_yet' };
  }
  if (nowMs >= closesAt) {
    return { canBook: false, canSkip: false, reason: 'locked' };
  }
  return { canBook: true, canSkip: true, reason: 'open' };
}

export function isYearEndResumeBookingDateActive(todayStr) {
  const value = String(todayStr || '');
  return value >= YEAR_END_RESUME_BOOKING.openDate && value <= YEAR_END_RESUME_BOOKING.closeDate;
}

/** 3:30 PM booking reminders for 4 Jan: disabled to stop holiday advance emails. */
export const YEAR_END_RESUME_REMINDER = {
  enabled: false,
  firstDate: '2026-12-23',
  lastDate: '2027-01-02',
  intervalDays: 2,
};

export function isYearEndResumeReminderDay(todayStr) {
  if (!YEAR_END_RESUME_REMINDER.enabled) {
    return false;
  }
  const value = String(todayStr || '');
  if (value < YEAR_END_RESUME_REMINDER.firstDate || value > YEAR_END_RESUME_REMINDER.lastDate) {
    return false;
  }
  const startMs = Date.parse(`${YEAR_END_RESUME_REMINDER.firstDate}T00:00:00+05:30`);
  const currentMs = Date.parse(`${value}T00:00:00+05:30`);
  if (Number.isNaN(startMs) || Number.isNaN(currentMs)) return false;
  const diffDays = Math.round((currentMs - startMs) / 86400000);
  return diffDays % YEAR_END_RESUME_REMINDER.intervalDays === 0;
}

export function getYearEndResumeBookingMessage(shift = 'morning', reason = 'not_open_yet') {
  if (reason === 'locked') {
    return shift === 'night'
      ? 'Night-shift booking for 4 Jan 2027 closed at 12:00 AM IST on 4 Jan 2027.'
      : 'Day-shift booking for 4 Jan 2027 closed at 8:00 PM IST on 3 Jan 2027.';
  }
  return shift === 'night'
    ? 'Night-shift booking for 4 Jan 2027 is open from 23 Dec 2026 at 6:00 PM IST until 4 Jan 2027 at 12:00 AM IST.'
    : 'Day-shift booking for 4 Jan 2027 is open from 23 Dec 2026 at 9:00 AM IST until 3 Jan 2027 at 8:00 PM IST.';
}

export const BLOCKED_MEAL_DATES = new Set([
  '2026-09-05',
  '2026-09-06',
  '2026-09-07',
  // Office closed: 24 Dec 2026 – 3 Jan 2027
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
]);

export function isBlockedMealDate(dateStr) {
  return BLOCKED_MEAL_DATES.has(String(dateStr || ''));
}

export function isYearEndHoliday(dateStr) {
  const value = String(dateStr || '');
  return value >= YEAR_END_HOLIDAY_RANGE.start && value <= YEAR_END_HOLIDAY_RANGE.end;
}

export function getBlockedMealDateError(dateStr) {
  if (isYearEndHoliday(dateStr)) {
    return YEAR_END_HOLIDAY_BOOKING_ERROR;
  }
  return 'The office is closed on this date. Meal booking is not available.';
}
