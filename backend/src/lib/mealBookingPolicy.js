import {
  getYearEndResumeMealActions,
  isYearEndResumeBookingDateActive,
  YEAR_END_RESUME_BOOKING,
} from './blockedMealDates.js';
import { BLOCKED_MEAL_DATES, DAY_OPTIONS } from './mealMenu.js';

export function getISTParts(dateObj = new Date()) {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      hour12: false,
    });
    const parts = formatter.formatToParts(dateObj);
    const m = {};
    for (const p of parts) {
      m[p.type] = p.value;
    }
    return {
      year: parseInt(m.year, 10),
      month: parseInt(m.month, 10) - 1, // 0-indexed
      day: parseInt(m.day, 10),
      hour: parseInt(m.hour, 10),
      minute: parseInt(m.minute, 10),
      second: parseInt(m.second, 10),
    };
  } catch (e) {
    console.error('Error formatting IST parts, falling back to local system:', e);
    return {
      year: dateObj.getFullYear(),
      month: dateObj.getMonth(),
      day: dateObj.getDate(),
      hour: dateObj.getHours(),
      minute: dateObj.getMinutes(),
      second: dateObj.getSeconds(),
    };
  }
}

export function getMealDateDay(dateStr) {
  const [year, month, day] = dateStr.split('-').map(Number);
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCDay(); // 0=Sun ... 6=Sat
}

export function isWorkingDay(dateStr) {
  const day = getMealDateDay(dateStr);
  return day >= 1 && day <= 5;
}

export function getOptionsForDate(dateStr) {
  const day = getMealDateDay(dateStr);
  return DAY_OPTIONS[day] || [];
}

export function isBlockedMealDate(dateStr) {
  return BLOCKED_MEAL_DATES.has(String(dateStr || ''));
}

function formatUTCDateStr(d) {
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

// Get the next working day (Mon-Fri) from today in IST, skipping blocked dates
export function getNextWorkingDay(nowDate = new Date()) {
  const p = getISTParts(nowDate);
  const d = new Date(Date.UTC(p.year, p.month, p.day));
  d.setUTCDate(d.getUTCDate() + 1); // start from tomorrow
  // Skip weekends and blocked meal dates (e.g. 5–7 Sep 2026 → unlocks 8 Sep)
  while (true) {
    const dow = d.getUTCDay();
    const dateStr = formatUTCDateStr(d);
    if (dow !== 0 && dow !== 6 && !isBlockedMealDate(dateStr)) break;
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return formatUTCDateStr(d);
}

/**
 * Booking window rules (IST):
 * Morning (lunch):
 *   - Only next working day is bookable (blocked dates are skipped when computing next WD)
 *   - Open 9:00 AM – 8:00 PM → can book + skip
 *   - After 8:00 PM → locked
 *   - Monday opens Friday at 9 AM and closes Sunday at 8 PM
 * Night (dinner):
 *   - Can book the next working day only
 *   - Open 6:00 PM until midnight IST, with a continuous weekend window for Monday
 */
export function getAllowedActions(mealDate, shift = 'morning', mockDate) {
  const nowDate = mockDate || new Date();
  const parts = getISTParts(nowDate);
  const currentHour = parts.hour + parts.minute / 60;

  const [tYear, tMonth, tDay] = mealDate.split('-').map(Number);
  if (!tYear || !tMonth || !tDay) {
    return { canBook: false, canSkip: false, reason: 'error' };
  }

  const targetDateUTC = Date.UTC(tYear, tMonth - 1, tDay);
  const todayDateUTC = Date.UTC(parts.year, parts.month, parts.day);
  const diffDays = Math.round((targetDateUTC - todayDateUTC) / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return { canBook: false, canSkip: false, reason: 'past' };
  }

  if (isBlockedMealDate(mealDate)) {
    return { canBook: false, canSkip: false, reason: 'blocked' };
  }

  const nextWD = getNextWorkingDay(nowDate);
  const todayStr = `${parts.year}-${String(parts.month + 1).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;

  if (
    mealDate === YEAR_END_RESUME_BOOKING.mealDate &&
    isYearEndResumeBookingDateActive(todayStr)
  ) {
    return getYearEndResumeMealActions(mealDate, shift, {
      dateStr: todayStr,
      hour: parts.hour,
      minute: parts.minute,
    });
  }

  if (shift === 'morning') {
    if (mealDate !== nextWD) {
      return {
        canBook: false,
        canSkip: false,
        reason: mealDate < nextWD ? 'past' : 'future_locked',
      };
    }

    const targetDateObj = new Date(Date.UTC(tYear, tMonth - 1, tDay));
    const dow = targetDateObj.getUTCDay();
    const todayDay = new Date(Date.UTC(parts.year, parts.month, parts.day)).getUTCDay();

    // Weekend logic for Monday's meal: opens Friday at 9 AM, closes Sunday at 8 PM.
    if (dow === 1 && (todayDay === 5 || todayDay === 6 || todayDay === 0)) {
      if (todayDay === 5 && currentHour < 9) {
        return { canBook: false, canSkip: false, reason: 'not_open_yet' };
      }
      if (todayDay === 0) {
        if (currentHour >= 20) return { canBook: false, canSkip: false, reason: 'locked' };
      }
      return { canBook: true, canSkip: true, reason: 'open' };
    }

    if (currentHour < 9) {
      return { canBook: false, canSkip: false, reason: 'not_open_yet' };
    }
    if (currentHour >= 20) {
      return { canBook: false, canSkip: false, reason: 'locked' };
    }
    return { canBook: true, canSkip: true, reason: 'open' };
  } else {
    if (mealDate === nextWD) {
      if (getNightWindowMeta(nowDate).in_window) {
        return { canBook: true, canSkip: true, reason: 'open' };
      }
      return { canBook: false, canSkip: false, reason: 'not_open_yet' };
    }

    return { canBook: false, canSkip: false, reason: 'future_locked' };
  }
}

export const MEAL_BOOKING_ACTIVE_FROM = '2026-05-20';
export const MEAL_BOOKING_ACTIVE_UNTIL = '2027-12-31';
const EXPIRED_MEAL_BOOKING_ACTIVE_UNTIL = '2026-12-31';

function mealDateString(value) {
  if (value == null || value === '') return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return formatUTCDateStr(value);
  }
  const text = String(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
}

/** Keep meal booking available after the expired 2026-12-31 settings ceiling. */
export function resolveMealBookingRange(settings = {}) {
  const active_from = mealDateString(settings?.active_from) || MEAL_BOOKING_ACTIVE_FROM;
  let active_until = mealDateString(settings?.active_until) || MEAL_BOOKING_ACTIVE_UNTIL;
  if (active_until <= EXPIRED_MEAL_BOOKING_ACTIVE_UNTIL) {
    active_until = MEAL_BOOKING_ACTIVE_UNTIL;
  }
  return { active_from, active_until };
}

const BOOKING_PROMPT_REOPEN_SECONDS = 20;
function formatMealDateLabel(mealDate) {
  return new Date(`${mealDate}T00:00:00+05:30`).toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function getNightWindowMeta(nowDate = new Date()) {
  const parts = getISTParts(nowDate);
  const mealDate = getNextWorkingDay(nowDate);
  const today = new Date(Date.UTC(parts.year, parts.month, parts.day));
  const day = today.getUTCDay();
  const mondayWindow = [5, 6, 0].includes(day) && new Date(mealDate).getUTCDay() === 1;
  const start = new Date(today);
  if (mondayWindow) start.setUTCDate(start.getUTCDate() - ((day + 2) % 7));
  const end = new Date(today);
  end.setUTCDate(end.getUTCDate() + 1);
  const windowStart = `${formatUTCDateStr(start)}T18:00:00+05:30`;
  const windowEnd = `${mondayWindow ? mealDate : formatUTCDateStr(end)}T00:00:00+05:30`;
  const todayStr = `${parts.year}-${String(parts.month + 1).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
  const resumeNightOpen =
    mealDate === YEAR_END_RESUME_BOOKING.mealDate &&
    getYearEndResumeMealActions(mealDate, 'night', {
      dateStr: todayStr,
      hour: parts.hour,
      minute: parts.minute,
    })?.reason === 'open';

  return {
    meal_date: mealDate,
    date_label: formatMealDateLabel(mealDate),
    in_window: resumeNightOpen || (nowDate >= new Date(windowStart) && nowDate < new Date(windowEnd)),
    window_starts_at: windowStart,
    window_ends_at: windowEnd,
    reopen_after_seconds: BOOKING_PROMPT_REOPEN_SECONDS,
    ist_hour: parts.hour,
    ist_minute: parts.minute,
  };
}
