import {activeMealCheckinsTable} from '../features/mealCheckin/activeCheckins.js';
import { isMealServiceClosed } from '../features/mealCheckin/service.js';
import { GUEST_POOL } from './guestProfiles.js';
import { displayName, profilesForShift } from './mealAttendanceReport.js';

const FOOD_CHOICES = new Set(['veg', 'non_veg', 'egg']);
const emptyMeals = () => ({ veg: 0, non_veg: 0, egg: 0 });

export const DAILY_REPORT_NOTES = [
  'Booked counts include only Veg, Non-veg, and Egg meals. Skip selections are excluded from all booked counts and shown separately under Skipped.',
  'Not booked: no booking or Skip selection for this meal date. Skipped: explicitly selected Skip.',
  'Employee report only; guests excluded. Current active roster and current shift assignments are used, including for past dates.',
  'Each column is an independent list. Names on the same row across columns are unrelated.',
];

export function buildDailyMealReport({
  date,
  shift,
  profiles,
  preferences,
  bookings,
  checkins,
  now = new Date(),
}) {
  const dayBookings = bookings.filter((row) => row.meal_date === date);
  const guestIds = new Set([
    ...GUEST_POOL,
    ...dayBookings.filter((row) => row.is_guest).map((row) => row.user_id),
  ]);
  const roster = profilesForShift(profiles, preferences, shift).filter(
    (profile) => !guestIds.has(profile.id)
  );
  const rosterById = new Map(roster.map((profile) => [profile.id, profile]));
  const bookingByUser = new Map();
  const bookingIds = new Set();
  for (const row of dayBookings) {
    if (!rosterById.has(row.user_id) || row.is_guest) continue;
    if (!FOOD_CHOICES.has(row.choice) && row.choice !== 'skip')
      throw new Error('Unsupported meal booking choice.');
    if (bookingByUser.has(row.user_id) || bookingIds.has(row.id))
      throw new Error('Duplicate daily meal booking.');
    bookingByUser.set(row.user_id, row);
    bookingIds.add(row.id);
  }
  const checkinByBooking = new Map();
  for (const row of checkins) {
    if (row.meal_date !== date || !bookingIds.has(row.meal_booking_id) || !row.checked_in_at)
      continue;
    if (checkinByBooking.has(row.meal_booking_id)) throw new Error('Duplicate meal check-in.');
    checkinByBooking.set(row.meal_booking_id, row);
  }
  const lists = {
    booked: [],
    booked_served: [],
    booked_not_served: [],
    not_booked: [],
    skipped: [],
  };
  const meal_totals = {
    booked: emptyMeals(),
    booked_served: emptyMeals(),
    booked_not_served: emptyMeals(),
  };
  for (const profile of roster) {
    const booking = bookingByUser.get(profile.id);
    const person = {
      user_id: profile.id,
      name: displayName(profile),
      employee_code: profile.employee_code || null,
    };
    if (!booking) lists.not_booked.push(person);
    else if (booking.choice === 'skip') lists.skipped.push(person);
    else {
      const item = { ...person, choice: booking.choice };
      const status = checkinByBooking.has(booking.id) ? 'booked_served' : 'booked_not_served';
      lists.booked.push(item);
      lists[status].push(item);
      meal_totals.booked[booking.choice] += 1;
      meal_totals[status][booking.choice] += 1;
    }
  }
  for (const people of Object.values(lists)) {
    people.sort(
      (a, b) =>
        a.name.localeCompare(b.name, 'en') ||
        String(a.employee_code || '').localeCompare(b.employee_code || '') ||
        a.user_id.localeCompare(b.user_id)
    );
  }
  return {
    date,
    shift,
    generated_at: now.toISOString(),
    service_closed: isMealServiceClosed(
      date,
      now,
      shift === 'night' ? '24:00' : process.env.MEAL_CHECKIN_SERVICE_CLOSE_IST || '14:00'
    ),
    has_checkins: lists.booked_served.length > 0,
    counts: {
      total_active: roster.length,
      ...Object.fromEntries(Object.entries(lists).map(([key, people]) => [key, people.length])),
    },
    lists,
    meal_totals,
    notes: DAILY_REPORT_NOTES,
  };
}

async function readAll(query) {
  const rows = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await query().range(offset, offset + pageSize - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < pageSize) return rows;
  }
}

export async function loadDailyMealReport(supabase, { date, shift, now }) {
  const [profiles, preferences, bookings, checkins] = await Promise.all([
    readAll(() =>
      supabase
        .from('profiles')
        .select('id, full_name, preferred_name, employee_code, email, role, active')
        .eq('active', true)
        .order('id')
    ),
    readAll(() =>
      supabase.from('employee_cafeteria_preferences').select('user_id, shift').order('user_id')
    ),
    readAll(() =>
      supabase
        .from('meal_bookings')
        .select('id, user_id, choice, meal_date, is_guest')
        .eq('meal_date', date)
        .order('id')
    ),
    readAll(() =>
      supabase
        .from(activeMealCheckinsTable())
        .select('id, meal_booking_id, meal_date, checked_in_at')
        .eq('meal_date', date)
        .order('id')
    ),
  ]);
  return buildDailyMealReport({ date, shift, now, profiles, preferences, bookings, checkins });
}
