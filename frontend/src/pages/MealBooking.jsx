import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, ChevronLeft, ChevronRight, History, Ticket, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import AdminMealBookings from '../components/AdminMealBookings.jsx';
import { useAuth } from '../hooks/useAuth.js';
import { api } from '../lib/api.js';
import {
  BLOCKED_MEAL_DATES,
  YEAR_END_HOLIDAY_COPY,
  YEAR_END_RESUME_BOOKING,
  getYearEndResumeMealActions,
  isYearEndPaidHoliday,
  isYearEndResumeBookingDateActive,
} from '../lib/blockedMealDates.js';
import { supabase } from '../lib/supabase.js';
import GuestMealDialog from '../components/GuestMealDialog.jsx';
import SnackCoin from '../components/SnackCoin.jsx';
import CafeteriaCard from '../components/CafeteriaCard.jsx';
import CheckoutSuccess from '../components/CheckoutSuccess.jsx';

function getISTParts(dateObj = new Date()) {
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

function formatMealDateUTC(dateObj) {
  return `${dateObj.getUTCFullYear()}-${String(dateObj.getUTCMonth() + 1).padStart(2, '0')}-${String(dateObj.getUTCDate()).padStart(2, '0')}`;
}

function getPreviousOpenMealDate(mealDateStr) {
  const [year, month, day] = mealDateStr.split('-').map(Number);
  const openDate = new Date(Date.UTC(year, month - 1, day));
  openDate.setUTCDate(openDate.getUTCDate() - 1);
  while (true) {
    const dow = openDate.getUTCDay();
    if (dow !== 0 && dow !== 6 && !BLOCKED_MEAL_DATES.has(formatMealDateUTC(openDate))) {
      return openDate;
    }
    openDate.setUTCDate(openDate.getUTCDate() - 1);
  }
}

function getOpeningTimeLabel(mealDateStr, shift) {
  const openDate = getPreviousOpenMealDate(mealDateStr);
  const formatter = new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  });
  const dayName = formatter.format(openDate);
  return shift === 'morning' ? `${dayName} at 9:00 AM` : `${dayName} at 6:00 PM`;
}

function getToneMessage(tone, shift, openTimeLabel) {
  const isMorning = shift === 'morning';

  const messages = {
    gen_z: isMorning
      ? `No cap bestie, this lunch opens on ${openTimeLabel} 🤫. Don't sleep on it! 🍱🔥`
      : `Hold up bestie, dinner bookings unlock on ${openTimeLabel} 🌙. Stay tuned! 🍕✨`,
    Friendly: isMorning
      ? `This lunch isn't open for booking yet! It will open on ${openTimeLabel} 😊. See you then!`
      : `Almost ready! You can book this dinner starting ${openTimeLabel} 🌙. Have a wonderful day!`,
    Professional: isMorning
      ? `Booking for this lunch is currently unavailable. It will open on ${openTimeLabel}.`
      : `This dinner booking session is locked. The window opens on ${openTimeLabel}.`,
    Funny: isMorning
      ? `Patience, hungry human! 🤤 Lunch booking starts on ${openTimeLabel}. Don't eat your screen until then!`
      : `The kitchen is sleeping! 😴 Dinner booking opens on ${openTimeLabel}. Keep those cravings in check!`,
    'Mom Mode': isMorning
      ? `Beta, please wait! 💝 The lunch booking isn't open yet. It will open on ${openTimeLabel}. I'll make sure you get a hot meal! 🥰`
      : `Mera pyara baccha, dinner booking starts on ${openTimeLabel} 🌙. Don't worry, mom will remind you to book on time! 😘`,
    boyfriend: isMorning
      ? `Hey cutie, the kitchen isn't ready for us yet! 😉 Lunch booking opens on ${openTimeLabel}. I'll make sure we book together! 💕`
      : `Dinner's on me, but we have to wait until ${openTimeLabel} to book it! 😘 Stay sweet, cutie! 💖`,
    girlfriend: isMorning
      ? `Hey handsome, don't be in such a rush! 😜 Lunch booking starts on ${openTimeLabel}. Can't wait for us to have lunch! 💖`
      : `Patience, handsome! Dinner booking opens on ${openTimeLabel} 🌙. Make sure you book on time so you don't go hungry! 💕`,
    Minimal: isMorning
      ? `Lunch booking opens ${openTimeLabel}.`
      : `Dinner booking opens ${openTimeLabel}.`,
  };

  return messages[tone] || messages.Friendly;
}

function getBookingStatus(dateStr, shift = 'morning', todayDateObj) {
  const nowObj = todayDateObj || new Date();

  if (Number.isNaN(nowObj.getTime())) {
    return { canBook: false, canSkip: false, reason: 'error' };
  }

  const parts = getISTParts(nowObj);
  const currentHour = parts.hour + parts.minute / 60;
  const todayStr = `${parts.year}-${String(parts.month + 1).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;

  const [tYear, tMonth, tDay] = dateStr.split('-').map(Number);
  if (!tYear || !tMonth || !tDay) {
    return { canBook: false, canSkip: false, reason: 'error' };
  }

  const targetDateUTC = Date.UTC(tYear, tMonth - 1, tDay);
  const todayDateUTC = Date.UTC(parts.year, parts.month, parts.day);
  const diffDays = Math.round((targetDateUTC - todayDateUTC) / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return { canBook: false, canSkip: false, reason: 'past' };
  }

  if (BLOCKED_MEAL_DATES.has(dateStr)) {
    return { canBook: false, canSkip: false, reason: 'blocked' };
  }

  function getNextWorkingDay(y, m, d) {
    const temp = new Date(Date.UTC(y, m, d));
    temp.setUTCDate(temp.getUTCDate() + 1);
    while (true) {
      const dow = temp.getUTCDay();
      const ds = `${temp.getUTCFullYear()}-${String(temp.getUTCMonth() + 1).padStart(2, '0')}-${String(temp.getUTCDate()).padStart(2, '0')}`;
      if (dow !== 0 && dow !== 6 && !BLOCKED_MEAL_DATES.has(ds)) break;
      temp.setUTCDate(temp.getUTCDate() + 1);
    }
    return `${temp.getUTCFullYear()}-${String(temp.getUTCMonth() + 1).padStart(2, '0')}-${String(temp.getUTCDate()).padStart(2, '0')}`;
  }

  const nextWD = getNextWorkingDay(parts.year, parts.month, parts.day);

  if (
    dateStr === YEAR_END_RESUME_BOOKING.mealDate &&
    isYearEndResumeBookingDateActive(todayStr)
  ) {
    return getYearEndResumeMealActions(dateStr, shift, {
      dateStr: todayStr,
      hour: parts.hour,
      minute: parts.minute,
    });
  }

  if (shift === 'morning') {
    if (dateStr !== nextWD) {
      return {
        canBook: false,
        canSkip: false,
        reason: dateStr < nextWD ? 'past' : 'future_locked',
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
    // Night shift meals are bookable for the next working day, from 6:00 PM until 12:00 AM.
    // Friday, Saturday, and Sunday evenings all cover Monday. Midnight starts the next
    // calendar day, which closes the previous evening's window.
    if (dateStr === nextWD) {
      if (currentHour >= 18) {
        return { canBook: true, canSkip: true, reason: 'open' };
      }
      return { canBook: false, canSkip: false, reason: 'not_open_yet' };
    }

    return { canBook: false, canSkip: false, reason: 'future_locked' };
  }
}

const CHOICE_UI = {
  veg: {
    emoji: '🥬',
    label: 'Veg',
    bg: 'bg-emerald-50',
    border: 'border-emerald-200',
    text: 'text-emerald-700',
    ring: 'ring-emerald-400',
    badge: 'bg-emerald-100 text-emerald-700',
  },
  non_veg: {
    emoji: '🍗',
    label: 'Non-Veg',
    bg: 'bg-red-50',
    border: 'border-red-200',
    text: 'text-red-700',
    ring: 'ring-red-400',
    badge: 'bg-red-100 text-red-700',
  },
  egg: {
    emoji: '🥚',
    label: 'Egg',
    bg: 'bg-amber-50',
    border: 'border-amber-200',
    text: 'text-amber-700',
    ring: 'ring-amber-400',
    badge: 'bg-amber-100 text-amber-700',
  },
  skip: {
    emoji: '🚫',
    label: 'Skip',
    bg: 'bg-slate-50',
    border: 'border-slate-200',
    text: 'text-slate-500',
    ring: 'ring-slate-400',
    badge: 'bg-slate-100 text-slate-500',
  },
};

const DAY_OPTIONS = {
  1: ['veg'], // Mon
  2: ['veg', 'egg'], // Tue
  3: ['veg', 'non_veg'], // Wed
  4: ['veg', 'egg'], // Thu
  5: ['veg', 'non_veg'], // Fri
};

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function getMonthStr(year, month) {
  return `${year}-${String(month + 1).padStart(2, '0')}`;
}
function getDaysInMonth(year, month) {
  // month is 0-indexed; new Date(year, month+1, 0) gives last day of month
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}
function getFirstDayOfWeek(year, month) {
  // Use UTC noon of the 1st to get IST-correct day of week (IST = UTC+5:30, no DST)
  return new Date(Date.UTC(year, month, 1, 6, 30)).getUTCDay();
}

// ── Toast notification ────────────────────────────────────────────────────────
function Toast({ message, type, onDismiss }) {
  useEffect(() => {
    const t = setTimeout(onDismiss, 4000);
    return () => clearTimeout(t);
  }, [onDismiss]);

  const isError = type === 'error';
  return (
    <motion.div
      initial={{ y: -60, opacity: 0, scale: 0.95 }}
      animate={{ y: 0, opacity: 1, scale: 1 }}
      exit={{ y: -60, opacity: 0, scale: 0.95 }}
      className="fixed top-4 left-4 right-4 z-[100] flex justify-center pointer-events-none"
    >
      <div
        className={`pointer-events-auto max-w-sm w-full rounded-2xl shadow-2xl border-2 p-4 flex items-center gap-3 backdrop-blur-sm ${
          isError
            ? 'bg-rose-50/95 border-rose-200 shadow-rose-100/50'
            : 'bg-emerald-50/95 border-emerald-200 shadow-emerald-100/50'
        }`}
      >
        <div
          className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 ${
            isError ? 'bg-rose-100' : 'bg-emerald-100'
          }`}
        >
          {isError ? (
            <XCircle size={20} className="text-rose-600" />
          ) : (
            <CheckCircle2 size={20} className="text-emerald-600" />
          )}
        </div>
        <div className="flex-1 min-w-0">
          <div className={`font-bold text-sm ${isError ? 'text-rose-800' : 'text-emerald-800'}`}>
            {isError ? 'Oops!' : 'Done!'}
          </div>
          <div className={`text-xs leading-snug ${isError ? 'text-rose-600' : 'text-emerald-600'}`}>
            {message}
          </div>
        </div>
        <button
          onClick={onDismiss}
          className={`text-xs font-bold px-2 py-1 rounded-lg transition-all ${
            isError ? 'text-rose-400 hover:bg-rose-100' : 'text-emerald-400 hover:bg-emerald-100'
          }`}
        >
          ✕
        </button>
      </div>
    </motion.div>
  );
}

// ── Confirmation bottom sheet ─────────────────────────────────────────────────
function ConfirmSheet({ dateStr, choice, existingChoice, busy, onionSlices, setOnionSlices, onConfirm, onClose, coinPrice = 0 }) {
  const ui = CHOICE_UI[choice];
  const existingUi = existingChoice ? CHOICE_UI[existingChoice] : null;
  const isChange = existingChoice && existingChoice !== choice;
  const dateLabel = new Date(`${dateStr}T00:00:00+05:30`).toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  });

  const dateParts = dateStr.split('-').map(Number);
  const targetDay = new Date(Date.UTC(dateParts[0], dateParts[1] - 1, dateParts[2])).getUTCDay();
  const isNonVegDay = targetDay === 3 || targetDay === 5; // Wednesday (3) or Friday (5)

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', damping: 30, stiffness: 300 }}
        className="w-full sm:max-w-sm bg-white rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="text-center mb-6">
          <div className="text-5xl mb-3">{ui.emoji}</div>
          {isChange ? (
            <>
              <h2 className="font-extrabold text-slate-900 text-lg">Change your booking?</h2>
              <div className="flex items-center justify-center gap-2 mt-3">
                <span
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold ${existingUi.badge}`}
                >
                  {existingUi.emoji} {existingUi.label}
                </span>
                <span className="text-slate-400 font-bold">→</span>
                <span
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold ${ui.badge}`}
                >
                  {ui.emoji} {ui.label}
                </span>
              </div>
              <p className="text-sm text-slate-500 mt-2">{dateLabel}</p>
            </>
          ) : (
            <>
              <h2 className="font-extrabold text-slate-900 text-lg">
                {choice === 'skip' ? 'Skip this day?' : `Book ${ui.label}?`}
              </h2>
              <p className="text-sm text-slate-500 mt-1">{dateLabel}</p>
            </>
          )}
        </div>

        {/* Onion slices customization inside confirmation dialog */}
        {isNonVegDay && choice === 'non_veg' && (() => {
          const match = onionSlices ? onionSlices.match(/^(\d+)/) : null;
          const count = match ? parseInt(match[1], 10) : 0;
          const updateSlices = (newCount) => {
            const opt = newCount <= 0 ? 'no onion' : newCount === 1 ? '1 slice' : `${newCount} slices`;
            setOnionSlices(opt);
          };

          return (
            <div className="flex items-center justify-between bg-slate-50 border border-slate-100 rounded-xl p-3 mb-6">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <span>🧅</span>
                <span>Onion Slices</span>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={busy || count === 0}
                  onClick={() => updateSlices(count - 1)}
                  className="w-7 h-7 rounded-lg bg-white border border-slate-200 flex items-center justify-center font-bold text-slate-600 hover:border-slate-300 disabled:opacity-50 cursor-pointer text-sm"
                >
                  -
                </button>
                <span className="text-xs font-bold text-slate-800 w-16 text-center">
                  {count === 0 ? 'No Onion' : count === 1 ? '1 Slice' : `${count} Slices`}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => updateSlices(count + 1)}
                  className="w-7 h-7 rounded-lg bg-white border border-slate-200 flex items-center justify-center font-bold text-slate-600 hover:border-slate-300 disabled:opacity-50 cursor-pointer text-sm"
                >
                  +
                </button>
              </div>
            </div>
          );
        })()}

        {/* Buttons */}
        <div className="flex gap-3">
          <button
            onClick={onClose}
            disabled={busy}
            className="flex-1 py-3.5 rounded-2xl border-2 border-slate-200 font-bold text-sm text-slate-500 hover:bg-slate-50 transition-all"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={busy}
            className={`flex-1 py-3.5 rounded-2xl border-2 font-bold text-sm transition-all flex items-center justify-center gap-2 ${
              choice === 'skip'
                ? 'bg-slate-600 border-slate-600 text-white hover:bg-slate-700'
                : 'bg-brand border-brand text-white hover:bg-brand/90'
            } ${busy ? 'opacity-50' : ''}`}
          >
            {busy ? (
              <div className="h-4 w-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : (
              <>
                <CheckCircle2 size={16} />
                {isChange ? 'Change' : 'Pay'}
                {choice !== 'skip' && coinPrice ? (
                  <span className="inline-flex items-center gap-1">
                    <SnackCoin size={14} />
                    {coinPrice}
                  </span>
                ) : ''}
              </>
            )}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

export default function MealBooking() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const isManager = ['facility_manager', 'finance', 'leadership'].includes(profile?.role);
  const canBookGuest = ['leadership', 'office_boy', 'facility_manager', 'finance'].includes(profile?.role);
  const mealsBlocked = Boolean(profile?.meals_blocked);
  const [guestDialogOpen, setGuestDialogOpen] = useState(false);

  const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [bookings, setBookings] = useState([]);
  const [summary, setSummary] = useState(null);
  const [adminBookingRefresh, setAdminBookingRefresh] = useState(0);
  const [selectedDate, setSelectedDate] = useState(null);
  const [booking, setBooking] = useState(false);
  const [_loading, setLoading] = useState(true);
  const [userPrefs, setUserPrefs] = useState({ shift: 'morning', notification_tone: 'Friendly' });
  const [userPrefsLoading, setUserPrefsLoading] = useState(true);
  const [onionSlices, setOnionSlices] = useState('no onion');
  const [cardData, setCardData] = useState(null);
  const [mealTokenByDow, setMealTokenByDow] = useState({});
  const [payPhase, setPayPhase] = useState('');
  const [payAmount, setPayAmount] = useState(0);
  const [payError, setPayError] = useState('');
  const [bookedMealDate, setBookedMealDate] = useState('');

  const selectedDateParts = selectedDate ? selectedDate.split('-').map(Number) : [];
  const selectedDay = selectedDate ? new Date(Date.UTC(selectedDateParts[0], selectedDateParts[1] - 1, selectedDateParts[2])).getUTCDay() : null;
  const isNonVegDay = selectedDay === 3 || selectedDay === 5; // Wednesday (3) or Friday (5)

  useEffect(() => {
    if (selectedDate) {
      const b = bookings.find((bk) => bk.meal_date === selectedDate);
      setOnionSlices(b?.onion_slices || 'no onion');
    } else {
      setOnionSlices('no onion');
    }
  }, [selectedDate]);

  // Confirmation sheet state
  const [confirmData, setConfirmData] = useState(null); // { dateStr, choice, existingChoice }

  // Per-date "change mode" — when true, show booking buttons so user can change existing booking
  const [changingDate, setChangingDate] = useState(null);

  // Toast state
  const [toast, setToast] = useState(null); // { message, type }
  const [reviewRequired, setReviewRequired] = useState(false); // show review gate banner

  const monthStr = getMonthStr(year, month);

  function mealCoins(dateStr) {
    const [y, m, d] = String(dateStr).split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    return Number(mealTokenByDow[dow]) || 0;
  }

  useEffect(() => {
    api.tokensMe().then((d) => setCardData(d)).catch(() => {});
    api.tokensBootstrap().then((b) => {
      const map = {};
      (b?.catalog || [])
        .filter((i) => i.kind === 'meal')
        .forEach((i) => {
          map[Number(i.weekday)] = Number(i.tokens) || 0;
        });
      setMealTokenByDow(map);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!profile?.id) return;
    setUserPrefsLoading(true);
    supabase
      .from('employee_cafeteria_preferences')
      .select('shift, notification_tone')
      .eq('user_id', profile.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data) {
          setUserPrefs({
            shift: data.shift || 'morning',
            notification_tone: data.notification_tone || 'Friendly',
          });
        }
      })
      .catch((e) => console.error('Failed to load user preferences', e))
      .finally(() => setUserPrefsLoading(false));
  }, [profile?.id]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Refresh personal bookings after any admin change, including the admin's own meal.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .myMealBookings(monthStr)
      .then((data) => { if (!cancelled) setBookings(data); })
      .catch(() => { if (!cancelled) setBookings([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [monthStr, adminBookingRefresh]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Admin changes refresh the selected date summary.
  useEffect(() => {
    if (!selectedDate || !isManager) {
      setSummary(null);
      return;
    }
    let cancelled = false;
    api
      .mealSummary(selectedDate)
      .then((data) => { if (!cancelled) setSummary(data); })
      .catch(() => { if (!cancelled) setSummary(null); });
    return () => { cancelled = true; };
  }, [selectedDate, isManager, adminBookingRefresh]);

  function handleAdminBookingChanged() {
    setAdminBookingRefresh((value) => value + 1);
    api.tokensMe().then(setCardData).catch(() => {});
  }

  function prevMonth() {
    if (month === 0) {
      setMonth(11);
      setYear((y) => y - 1);
    } else setMonth((m) => m - 1);
  }
  function nextMonth() {
    if (month === 11) {
      setMonth(0);
      setYear((y) => y + 1);
    } else setMonth((m) => m + 1);
  }

  function getBookingForDate(dateStr) {
    return bookings.find((b) => b.meal_date === dateStr);
  }

  function openMealTicket(dateStr) {
    navigate(`/my-meal-box?date=${dateStr}`);
  }

  function getNextWorkingDay() {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    d.setDate(d.getDate() + 1);
    while (true) {
      const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (d.getDay() !== 0 && d.getDay() !== 6 && !BLOCKED_MEAL_DATES.has(dateStr)) return dateStr;
      d.setDate(d.getDate() + 1);
    }
  }
  const _nextWorkingDay = getNextWorkingDay();

  // Step 1: User taps a choice → show confirmation sheet
  function requestBook(dateStr, choice) {
    if (mealsBlocked) {
      setToast({
        message: 'Meal booking is blocked for your account. Contact admin to unblock.',
        type: 'error',
      });
      return;
    }
    const existing = getBookingForDate(dateStr);
    if (existing?.restriction_source_date) {
      setToast({ message: 'Meal booking is unavailable for this date.', type: 'error' });
      return;
    }
    if (existing && existing.onion_slices) {
      setOnionSlices(existing.onion_slices);
    } else {
      setOnionSlices('no onion');
    }
    setConfirmData({ dateStr, choice, existingChoice: existing?.choice || null });
  }

  // Step 2: User confirms → call API
  async function confirmBook() {
    if (!confirmData) return;
    if (mealsBlocked) {
      setToast({
        message: 'Meal booking is blocked for your account. Contact admin to unblock.',
        type: 'error',
      });
      setConfirmData(null);
      return;
    }
    const { dateStr, choice } = confirmData;
    const coins = choice === 'skip' ? 0 : mealCoins(dateStr);
    setBooking(true);
    setPayAmount(coins);
    setPayError('');
    setPayPhase('paying');
    try {
      await api.bookMeal({ date: dateStr, choice, onion_slices: onionSlices });
      const updated = await api.myMealBookings(monthStr);
      setBookings(updated);
      setConfirmData(null);
      setChangingDate(null);
      setBookedMealDate(dateStr);
      setReviewRequired(false);
      setPayPhase('paid');
      if (isManager && selectedDate === dateStr) {
        api
          .mealSummary(dateStr)
          .then(setSummary)
          .catch(() => {});
      }
    } catch (e) {
      setPayPhase('fail');
      setPayError(e.message || 'Something went wrong');
      if (e.code === 'MEAL_REVIEW_REQUIRED') {
        // Show the review-required banner instead of a generic toast
        setReviewRequired(true);
        setConfirmData(null);
      } else {
        setToast({ message: e.message || 'Something went wrong', type: 'error' });
      }
    } finally {
      setBooking(false);
    }
  }

  // Calendar grid
  const daysInMonth = getDaysInMonth(year, month);
  const firstDay = getFirstDayOfWeek(year, month);
  // Weekend starts need no padding because the calendar only shows weekdays.
  const startOffset = firstDay >= 1 && firstDay <= 5 ? firstDay - 1 : 0;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      {/* Guest Meal Dialog */}
      <GuestMealDialog
        open={guestDialogOpen}
        onClose={() => setGuestDialogOpen(false)}
        onSuccess={() =>
          setToast({ message: '✅ Guest meal booked! Notification sent to leadership & finance.', type: 'success' })
        }
      />

      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <Toast message={toast.message} type={toast.type} onDismiss={() => setToast(null)} />
        )}
      </AnimatePresence>

      {/* Admin meal block banner */}
      {mealsBlocked && (
        <div className="rounded-2xl border-2 border-rose-300 bg-rose-50 p-4 flex items-start gap-3">
          <div className="text-2xl shrink-0">🚫</div>
          <div className="flex-1 min-w-0">
            <div className="font-bold text-rose-900 text-sm">Meal booking blocked</div>
            <p className="text-xs text-rose-700 mt-0.5 leading-relaxed">
              An admin has blocked meal booking for your account. You cannot book or skip meals until they unblock you.
            </p>
          </div>
        </div>
      )}

      {/* Meal Review Required Banner */}
      {reviewRequired && !mealsBlocked && (
        <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 flex flex-col sm:flex-row items-start sm:items-center gap-3">
          <div className="text-2xl shrink-0">📝</div>
          <div className="flex-1 min-w-0">
            <div className="font-bold text-amber-900 text-sm">Review required before booking</div>
            <p className="text-xs text-amber-700 mt-0.5 leading-relaxed">
              Please complete your previous meal review before booking the next meal.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigate('/meal-reviews')}
              className="px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold hover:bg-amber-700 transition-all"
            >
              Open Meal Reviews
            </button>
            <button
              type="button"
              onClick={() => setReviewRequired(false)}
              className="px-3 py-2 rounded-xl bg-amber-100 text-amber-700 text-xs font-bold hover:bg-amber-200 transition-all"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Confirmation Sheet */}
      <AnimatePresence>
        {confirmData && (
          <ConfirmSheet
            dateStr={confirmData.dateStr}
            choice={confirmData.choice}
            existingChoice={confirmData.existingChoice}
            busy={booking}
            onionSlices={onionSlices}
            setOnionSlices={setOnionSlices}
            onConfirm={confirmBook}
            onClose={() => !booking && setConfirmData(null)}
            coinPrice={mealCoins(confirmData.dateStr)}
          />
        )}
      </AnimatePresence>

      <CheckoutSuccess
        open={!!payPhase}
        status={payPhase === 'paying' ? 'running' : payPhase === 'paid' ? 'ok' : payPhase === 'fail' ? 'fail' : ''}
        amount={payAmount}
        variant="booking"
        error={payError}
        onDone={() => {
          setPayPhase('');
          navigate(
            bookedMealDate
              ? `/my-meal-box?date=${encodeURIComponent(bookedMealDate)}`
              : '/my-meal-box'
          );
        }}
        onFailClose={() => {
          setPayPhase('');
          setConfirmData(null);
        }}
      />

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">🍱 Meal Booking</h1>
          <p className="text-sm text-slate-500">Book your lunch for upcoming days</p>
        </div>
        <div className="flex items-center gap-2">
          {canBookGuest && (
            <button
              onClick={() => setGuestDialogOpen(true)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-50 text-indigo-700 text-xs font-bold hover:bg-indigo-100 transition-all border border-indigo-100"
            >
              🍽️ Book Guest Meal
            </button>
          )}
          <button
            onClick={() => navigate('/meal-history')}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 text-slate-600 text-xs font-bold hover:bg-slate-200 transition-all"
          >
            <History size={14} />
            History
          </button>
        </div>
      </div>

      <CafeteriaCard
        fullName={profile?.full_name || cardData?.profile?.full_name || ''}
        employeeCode={cardData?.profile?.employee_code || ''}
        balance={cardData?.wallet?.balance ?? 0}
        color={cardData?.card?.color || 'neon'}
      />

      {/* Legend */}
      <div className="flex flex-wrap gap-3 text-xs">
        {Object.entries(CHOICE_UI).map(([key, ui]) => (
          <div key={key} className="flex items-center gap-1">
            <span>{ui.emoji}</span>
            <span className="text-slate-500">{ui.label}</span>
          </div>
        ))}
        <div className="flex items-center gap-1">
          <span className="w-2 h-2 rounded-full bg-slate-300" />
          <span className="text-slate-400">Not booked</span>
        </div>
        <div className="flex items-center gap-1">
          <span>🎄</span>
          <span className="text-slate-500">{YEAR_END_HOLIDAY_COPY.legend}</span>
        </div>
      </div>

      {/* Month Navigation */}
      <div className="flex items-center justify-between bg-white rounded-2xl border border-slate-100 p-3">
        <button
          onClick={prevMonth}
          className="h-8 w-8 rounded-lg bg-slate-100 flex items-center justify-center hover:bg-slate-200 transition-all"
        >
          <ChevronLeft size={16} />
        </button>
        <h2 className="font-bold text-slate-800">
          {MONTH_NAMES[month]} {year}
        </h2>
        <button
          onClick={nextMonth}
          className="h-8 w-8 rounded-lg bg-slate-100 flex items-center justify-center hover:bg-slate-200 transition-all"
        >
          <ChevronRight size={16} />
        </button>
      </div>

      {/* Calendar Grid */}
      <div className="bg-white rounded-2xl border border-slate-100 p-4">
        <div className="grid grid-cols-5 gap-1 mb-2">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((d) => (
            <div key={d} className="text-center text-xs font-bold text-slate-400 py-1">
              {d}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-5 gap-1">
          {Array.from({ length: startOffset }).map((_, i) => (
            <div key={`empty-${i}`} className="h-16" />
          ))}

          {Array.from({ length: daysInMonth }).map((_, i) => {
            const day = i + 1;
            // Use UTC noon to get IST-accurate day-of-week (IST = UTC+5:30)
            const dateObj = new Date(Date.UTC(year, month, day, 6, 30));
            const dow = dateObj.getUTCDay();
            if (dow === 0 || dow === 6) return null;

            const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            const b = getBookingForDate(dateStr);
            const dateMidnightIST = new Date(Date.UTC(year, month, day));
            const isPast = dateMidnightIST < today;
            const isToday = dateMidnightIST.getTime() === today.getTime();
            const isSelected = selectedDate === dateStr;
            const bStatus = b?.restriction_source_date
              ? { canBook: false, canSkip: false, reason: 'meal_date_restricted' }
              : mealsBlocked
              ? { canBook: false, canSkip: false, reason: 'meals_blocked' }
              : userPrefsLoading
                ? { canBook: false, canSkip: false, reason: 'loading' }
                : getBookingStatus(dateStr, userPrefs.shift, now);
            const isBookable = bStatus.canBook || bStatus.canSkip;
            const isBlocked = bStatus.reason === 'blocked' || bStatus.reason === 'meals_blocked';
            const ui = b ? CHOICE_UI[b.choice] : null;

            return (
              <motion.button
                key={dateStr}
                whileTap={{ scale: 0.95 }}
                onClick={() => setSelectedDate(isSelected ? null : dateStr)}
                className={`h-16 rounded-xl border-2 flex flex-col items-center justify-center gap-0.5 transition-all text-xs
                  ${isSelected ? 'border-brand bg-brand/5' : 'border-transparent'}
                  ${isPast || isBlocked ? 'opacity-40' : ''}
                  ${!isPast && !isBlocked && !isBookable ? 'opacity-60' : ''}
                  ${isBookable ? 'bg-brand/5 hover:bg-brand/10 ring-2 ring-brand/20' : 'hover:bg-slate-50'}
                  ${isToday ? 'ring-2 ring-slate-300' : ''}
                `}
              >
                <span
                  className={`font-bold ${isBookable ? 'text-brand' : isToday ? 'text-slate-500' : 'text-slate-700'}`}
                >
                  {day}
                </span>
                {b ? (
                  <span className="text-base">{ui?.emoji}</span>
                ) : bStatus.reason === 'meals_blocked' ? (
                  <span className="text-[9px] text-rose-500 font-bold">Blocked</span>
                ) : isBlocked ? (
                  <span className="text-[9px] text-amber-700 font-bold">
                    {isYearEndPaidHoliday(dateStr) ? YEAR_END_HOLIDAY_COPY.calendar : 'Closed'}
                  </span>
                ) : isBookable ? (
                  <span className="text-[9px] text-brand font-bold">Book</span>
                ) : (
                  <span className="w-2 h-2 rounded-full bg-slate-200" />
                )}
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* Selected Date Detail */}
      {selectedDate && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white rounded-2xl border border-slate-100 p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-slate-800">
              {new Date(`${selectedDate}T00:00:00+05:30`).toLocaleDateString('en-IN', {
                weekday: 'long',
                day: 'numeric',
                month: 'short',
                year: 'numeric',
                timeZone: 'Asia/Kolkata',
              })}
            </h3>
            <button
              onClick={() => setSelectedDate(null)}
              className="text-xs text-slate-400 hover:text-slate-600"
            >
              ✕ Close
            </button>
          </div>

          {userPrefs.shift === 'night' && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-center text-sm font-bold text-amber-900">
              {selectedDate === YEAR_END_RESUME_BOOKING.mealDate
                ? 'Night shift: booking for Monday, 4 Jan 2027 stays open from 23 Dec 6:00 PM to 4 Jan 12:00 AM IST.'
                : `Night shift: book the meal for ${new Date(`${selectedDate}T00:00:00+05:30`).toLocaleDateString('en-IN', {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                    timeZone: 'Asia/Kolkata',
                  })} between 6:00 PM and 12:00 AM (midnight), one day before.`}
            </div>
          )}

          {(() => {
            const b = getBookingForDate(selectedDate);
            const dateObj = new Date(`${selectedDate}T00:00:00+05:30`);
            const dow = dateObj.getDay();
            const dayOpts = DAY_OPTIONS[dow] || [];
            const isPast = dateObj < today;
            const bStatus = b?.restriction_source_date
              ? { canBook: false, canSkip: false, reason: 'meal_date_restricted' }
              : mealsBlocked
              ? { canBook: false, canSkip: false, reason: 'meals_blocked' }
              : userPrefsLoading
                ? { canBook: false, canSkip: false, reason: 'loading' }
                : getBookingStatus(selectedDate, userPrefs.shift, now);
            const canBook = bStatus.canBook;
            const canSkip = bStatus.canSkip;
            const isBookable = canBook || canSkip;

            if (bStatus.reason === 'meal_date_restricted') {
              return <p className="rounded-xl border bg-slate-50 p-4">Meal skipped. Booking is unavailable for this date.</p>;
            }

            // Past dates (and morning "today") — view only
            if (isPast || bStatus.reason === 'past') {
              return (
                <div
                  className={`p-4 rounded-xl flex items-center justify-between gap-3 ${b ? `${CHOICE_UI[b.choice]?.bg} border ${CHOICE_UI[b.choice]?.border}` : 'bg-slate-50 border border-slate-200'}`}
                >
                  {b ? (
                    <>
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="text-2xl">{CHOICE_UI[b.choice]?.emoji}</span>
                        <div>
                          <span className="font-bold text-sm">{CHOICE_UI[b.choice]?.label}</span>
                          {b.booked_at && (
                            <div className="text-[10px] text-slate-400 mt-0.5">
                              Booked at{' '}
                              {new Date(b.booked_at).toLocaleTimeString('en-IN', {
                                hour: '2-digit',
                                minute: '2-digit',
                                timeZone: 'Asia/Kolkata',
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                      {b.choice !== 'skip' && (
                        <button
                          type="button"
                          onClick={() => openMealTicket(selectedDate)}
                          className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/80 border border-slate-200 text-xs font-bold text-brand hover:bg-white"
                        >
                          <Ticket size={13} />
                          View Ticket
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <span className="text-2xl">⚫</span>
                      <span className="text-sm font-semibold text-slate-500">Not booked</span>
                    </>
                  )}
                </div>
              );
            }

            if (bStatus.reason === 'loading') {
              return (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-center">
                  <div className="text-sm font-semibold text-slate-500">Loading your shift schedule...</div>
                </div>
              );
            }

            // Future but not currently bookable (time window / blocked / locked)
            if (!isBookable) {
              if (bStatus.reason === 'meals_blocked') {
                return (
                  <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-center space-y-1">
                    <span className="text-lg">🚫</span>
                    <div className="text-sm font-semibold text-rose-700">Meal booking blocked</div>
                    <div className="text-xs text-rose-600 font-medium leading-relaxed px-2 py-1">
                      An admin has blocked meal booking for your account. Contact admin to unblock.
                    </div>
                    {b && (
                      <div className={`mt-2 p-2 rounded-lg ${CHOICE_UI[b.choice]?.bg}`}>
                        <span className="text-sm font-semibold">
                          {CHOICE_UI[b.choice]?.emoji} {CHOICE_UI[b.choice]?.label}
                        </span>
                      </div>
                    )}
                  </div>
                );
              }
              if (bStatus.reason === 'blocked') {
                const yearEndHoliday = isYearEndPaidHoliday(selectedDate);
                return (
                  <div className={`p-4 rounded-xl text-center space-y-1 ${yearEndHoliday ? 'bg-amber-50 border border-amber-200' : 'bg-slate-50 border border-slate-200'}`}>
                    <span className="text-lg">{yearEndHoliday ? '🎄' : '🚫'}</span>
                    <div className={`text-sm font-semibold ${yearEndHoliday ? 'text-amber-900' : 'text-slate-600'}`}>
                      {yearEndHoliday ? YEAR_END_HOLIDAY_COPY.title : 'Meals not available'}
                    </div>
                    <div className={`text-xs font-medium leading-relaxed px-2 py-1 ${yearEndHoliday ? 'text-amber-800' : 'text-slate-500'}`}>
                      {yearEndHoliday
                        ? YEAR_END_HOLIDAY_COPY.detail
                        : 'Office is closed on this day. Meal booking is paused.'}
                    </div>
                    {b && (
                      <div className={`mt-2 p-2 rounded-lg ${CHOICE_UI[b.choice]?.bg}`}>
                        <span className="text-sm font-semibold">
                          {CHOICE_UI[b.choice]?.emoji} {CHOICE_UI[b.choice]?.label}
                        </span>
                      </div>
                    )}
                  </div>
                );
              }
              const openTimeLabel = getOpeningTimeLabel(selectedDate, userPrefs.shift);
              const resumeMeal = selectedDate === YEAR_END_RESUME_BOOKING.mealDate;
              const toneMsg = resumeMeal
                ? userPrefs.shift === 'night'
                  ? bStatus.reason === 'locked'
                    ? 'Night-shift booking for 4 Jan 2027 closed at 12:00 AM IST on 4 Jan 2027.'
                    : 'Night-shift booking for 4 Jan 2027 opens on 23 Dec 2026 at 6:00 PM IST and stays open until 4 Jan 2027 at 12:00 AM IST.'
                  : bStatus.reason === 'locked'
                    ? 'Day-shift booking for 4 Jan 2027 closed at 8:00 PM IST on 3 Jan 2027.'
                    : 'Day-shift booking for 4 Jan 2027 opens on 23 Dec 2026 at 9:00 AM IST and stays open until 3 Jan 2027 at 8:00 PM IST.'
                : userPrefs.shift === 'night'
                  ? 'Night-shift meals must be booked one day before, between 6:00 PM and 12:00 AM.'
                  : getToneMessage(userPrefs.notification_tone, userPrefs.shift, openTimeLabel);
              return (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-center space-y-1">
                  <span className="text-lg">🔒</span>
                  <div className="text-sm font-semibold text-slate-500">
                    {bStatus.reason === 'locked' ? 'Booking closed' : 'Not available yet'}
                  </div>
                  <div className="text-xs text-slate-500 font-medium leading-relaxed px-2 py-1">
                    {toneMsg}
                  </div>
                  {b && (
                    <div className={`mt-2 p-2 rounded-lg ${CHOICE_UI[b.choice]?.bg}`}>
                      <span className="text-sm font-semibold">
                        {CHOICE_UI[b.choice]?.emoji} {CHOICE_UI[b.choice]?.label}
                      </span>
                    </div>
                  )}
                </div>
              );
            }

            // Next working day: one booking only. If already booked, hide choice buttons.
            const isChanging = changingDate === selectedDate && b?.choice === 'skip';

            if (b && b.choice !== 'skip' && !isChanging) {
              const ui = CHOICE_UI[b.choice] || CHOICE_UI.veg;
              return (
                <div className="rounded-2xl border-2 border-emerald-200 bg-emerald-50 p-5 text-center space-y-3">
                  <div className="text-4xl">✅</div>
                  <div>
                    <div className="text-lg font-bold text-slate-800">Hey, you already booked your meal</div>
                    <p className="mt-1 text-sm text-slate-600 leading-relaxed">
                      Only one meal booking is allowed per day. You can still book other upcoming dates.
                    </p>
                  </div>
                  <div className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl ${ui.bg}`}>
                    <span className="text-2xl">{ui.emoji}</span>
                    <span className={`font-bold text-sm ${ui.text}`}>
                      {ui.label} lunch
                      {b.onion_slices && b.onion_slices !== 'no onion' ? ` · 🧅 ${b.onion_slices}` : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openMealTicket(selectedDate)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-emerald-200 text-sm font-bold text-brand hover:bg-white"
                  >
                    <Ticket size={14} />
                    View meal ticket
                  </button>
                </div>
              );
            }

            // ── Not booked yet, OR user tapped "Change" — show booking buttons ──
            return (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <div className="text-xs text-brand font-bold uppercase tracking-wider">
                    {isChanging ? 'Change your booking' : 'Book your meal'}
                  </div>
                  {isChanging && (
                    <button
                      type="button"
                      onClick={() => setChangingDate(null)}
                      className="ml-auto text-xs text-slate-400 hover:text-slate-600"
                    >
                      ✕ Cancel
                    </button>
                  )}
                </div>

                {/* Onion slices customization (Wednesday & Friday only, and only for non-veg meals) */}
                {isNonVegDay && b?.choice === 'non_veg' && (() => {
                  const match = onionSlices ? onionSlices.match(/^(\d+)/) : null;
                  const count = match ? parseInt(match[1], 10) : 0;
                  const disabled = booking || !canBook;
                  const showSaveButton = b && b.choice !== 'skip' && (b.onion_slices || 'no onion') !== onionSlices;

                  const updateSlices = (newCount) => {
                    const opt = newCount <= 0 ? 'no onion' : newCount === 1 ? '1 slice' : `${newCount} slices`;
                    setOnionSlices(opt);
                  };

                  const saveSlicesOnBackend = () => {
                    setBooking(true);
                    api.bookMeal({ date: selectedDate, choice: b.choice, onion_slices: onionSlices })
                      .then(async () => {
                        const updated = await api.myMealBookings(monthStr);
                        setBookings(updated);
                        setToast({ message: 'Onions updated successfully!', type: 'success' });
                      })
                      .catch((err) => setToast({ message: err.message || 'Failed to update onions', type: 'error' }))
                      .finally(() => setBooking(false));
                  };

                  return (
                    <div className="flex items-center justify-between bg-slate-50 border border-slate-100 rounded-xl p-3">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                        <span>🧅</span>
                        <span>Onion Slices</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          disabled={disabled || count === 0}
                          onClick={() => updateSlices(count - 1)}
                          className="w-7 h-7 rounded-lg bg-white border border-slate-200 flex items-center justify-center font-bold text-slate-600 hover:border-slate-300 disabled:opacity-50 cursor-pointer"
                        >
                          -
                        </button>
                        <span className="text-xs font-bold text-slate-800 w-16 text-center">
                          {count === 0 ? 'No Onion' : count === 1 ? '1 Slice' : `${count} Slices`}
                        </span>
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => updateSlices(count + 1)}
                          className="w-7 h-7 rounded-lg bg-white border border-slate-200 flex items-center justify-center font-bold text-slate-600 hover:border-slate-300 disabled:opacity-50 cursor-pointer"
                        >
                          +
                        </button>
                        {showSaveButton && (
                          <button
                            type="button"
                            disabled={booking}
                            onClick={saveSlicesOnBackend}
                            className="px-3 py-1.5 rounded-lg bg-brand text-white font-bold text-xs hover:bg-brand/90 transition-all cursor-pointer ml-1 shadow"
                          >
                            Save
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })()}

                <div className="flex gap-2">
                  {dayOpts.map((opt) => {
                    const ui = CHOICE_UI[opt];
                    const selected = b?.choice === opt;
                    return (
                      <button
                        key={opt}
                        disabled={booking || !canBook}
                        onClick={() => requestBook(selectedDate, opt)}
                        className={`flex-1 flex flex-col items-center gap-1 py-3 rounded-xl border-2 font-bold text-sm transition-all
                          ${selected ? `${ui.bg} border-current ${ui.text}` : `bg-white ${ui.border} hover:${ui.bg}`}
                          ${booking || !canBook ? 'opacity-40' : ''}
                        `}
                      >
                        <span className="text-xl">{ui.emoji}</span>
                        <span>{ui.label}</span>
                        {selected && <span className="text-xs">✅</span>}
                      </button>
                    );
                  })}
                  <button
                    disabled={booking || !canSkip}
                    onClick={() => requestBook(selectedDate, 'skip')}
                    className={`flex-1 flex flex-col items-center gap-1 py-3 rounded-xl border-2 font-bold text-sm transition-all
                      ${b?.choice === 'skip' ? 'bg-slate-100 border-slate-400 text-slate-600' : 'bg-white border-slate-200 hover:border-slate-300 text-slate-500'}
                      ${booking || !canSkip ? 'opacity-40' : ''}
                    `}
                  >
                    <span className="text-xl">🚫</span>
                    <span>Skip</span>
                    {b?.choice === 'skip' && <span className="text-xs">✅</span>}
                  </button>
                </div>
              </div>
            );
          })()}

          {/* Summary for managers */}
          {profile?.role === 'leadership' && (
            <AdminMealBookings key={selectedDate} date={selectedDate} onChanged={handleAdminBookingChanged} />
          )}

          {isManager && summary && (
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <div className="text-xs text-slate-400 font-bold uppercase tracking-wider">
                Team Summary
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="bg-emerald-50 rounded-xl p-3 text-center">
                  <div className="text-2xl font-bold text-emerald-700">{summary.veg_count}</div>
                  <div className="text-xs text-emerald-600">🥬 Veg</div>
                </div>
                {summary.non_veg_count > 0 && (
                  <div className="bg-red-50 rounded-xl p-3 text-center">
                    <div className="text-2xl font-bold text-red-700">{summary.non_veg_count}</div>
                    <div className="text-xs text-red-600">🍗 Non-Veg</div>
                  </div>
                )}
                {summary.egg_count > 0 && (
                  <div className="bg-amber-50 rounded-xl p-3 text-center">
                    <div className="text-2xl font-bold text-amber-700">{summary.egg_count}</div>
                    <div className="text-xs text-amber-600">🥚 Egg</div>
                  </div>
                )}
                <div className="bg-slate-50 rounded-xl p-3 text-center">
                  <div className="text-2xl font-bold text-slate-700">{summary.skip_count}</div>
                  <div className="text-xs text-slate-500">🚫 Skipped</div>
                </div>
              </div>
              <div className="flex items-center justify-between bg-brand/5 rounded-xl p-3">
                <span className="font-bold text-sm text-slate-700">
                  Total Meals: {summary.total_meals}
                </span>
                <span className="font-bold text-sm text-brand">{summary.cost?.total || 0} INR</span>
              </div>
              {summary.not_booked > 0 && (
                <div className="text-xs text-amber-600 font-semibold">
                  {summary.not_booked} people haven't booked yet
                </div>
              )}
            </div>
          )}
        </motion.div>
      )}
    </div>
  );
}
