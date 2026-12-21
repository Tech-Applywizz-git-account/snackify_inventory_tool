/** Dates closed for meal booking (holidays / office closed). */
export const YEAR_END_PAID_HOLIDAY = {
  start: '2026-12-24',
  end: '2027-01-03',
  lastWorkingDay: '2026-12-23',
  resumeDay: '2027-01-04',
};

export const YEAR_END_HOLIDAY_COPY = {
  legend: 'Office holiday',
  calendar: 'Holiday',
  title: 'The pantry is resting too',
  detail:
    'The office is on holiday from 24 December 2026 to 3 January 2027. Lunch and dinner will not be served on this date. Meal booking resumes on Monday, 4 January 2027.',
};

export const BLOCKED_MEAL_DATES = new Set([
  '2026-09-05',
  '2026-09-06',
  '2026-09-07',
  // Year-end office holiday: 24 Dec 2026 – 3 Jan 2027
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

export function isYearEndPaidHoliday(dateStr) {
  const value = String(dateStr || '');
  return value >= YEAR_END_PAID_HOLIDAY.start && value <= YEAR_END_PAID_HOLIDAY.end;
}

/** Continuous booking window for the first meal day after the year-end holiday. */
export const YEAR_END_RESUME_BOOKING = {
  mealDate: '2027-01-04',
  openDate: '2026-12-23',
  closeDate: '2027-01-03',
  dayOpensAt: '2026-12-23T09:00:00+05:30',
  dayClosesAt: '2027-01-03T20:00:00+05:30',
  nightOpensAt: '2026-12-23T18:00:00+05:30',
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
