import { supabase } from './supabase.js';

const BASE = import.meta.env.VITE_API_BASE_URL || '';
// Keep in sync with frontend/src/lib/impersonation.js (avoid circular import).
const IMPERSONATION_STORAGE_KEY = 'snackify-impersonation-return';

function signOutLocallyOnAuthFailure() {
  // While impersonating, restore the stashed admin session instead of globally
  // revoking (which would kick the real user off their own devices).
  const raw = sessionStorage.getItem(IMPERSONATION_STORAGE_KEY);
  if (raw) {
    sessionStorage.removeItem(IMPERSONATION_STORAGE_KEY);
    try {
      const ticket = JSON.parse(raw);
      if (ticket?.access_token && ticket?.refresh_token) {
        supabase.auth
          .setSession({
            access_token: ticket.access_token,
            refresh_token: ticket.refresh_token,
          })
          .catch(() => supabase.auth.signOut({ scope: 'local' }));
        return;
      }
    } catch {
      // fall through to local sign-out
    }
    supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    return;
  }
  supabase.auth.signOut({ scope: 'local' }).catch(() => {});
}

async function authHeader() {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function request(path, opts = {}, _retried = false) {
  const { responseType = 'json', expectedContentType = 'image/png', ...fetchOptions } = opts;
  const headers = {
    'Content-Type': 'application/json',
    ...(await authHeader()),
    ...(opts.headers || {}),
  };
  const res = await fetch(`${BASE}${path}`, { ...fetchOptions, headers });
  if (!res.ok) {
    if (res.status === 429) {
      const raw = res.headers.get('retry-after');
      const parsed = parseInt(raw, 10);
      const retryAfterSeconds = Number.isFinite(parsed) && parsed > 0 ? parsed : 30;
      const e = new Error('Updates are temporarily busy. Retrying shortly.');
      e.status = 429;
      e.retryAfterSeconds = retryAfterSeconds;
      throw e;
    }
    let msg = `${res.status} ${res.statusText}`;
    let errorCode;
    try {
      // Only parse as JSON if the response actually is JSON.
      // This prevents a confusing secondary error when Vercel returns
      // the SPA index.html (HTML) instead of a real backend JSON response.
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const body = await res.json();
        if (body?.error) msg = body.error;
        errorCode = body?.code;
      }
    } catch {}
    if (
      res.status === 401 &&
      !_retried &&
      path !== '/api/auth/refresh' &&
      (msg.toLowerCase().includes('token') ||
        msg.toLowerCase().includes('jwt') ||
        msg.toLowerCase().includes('expired') ||
        msg.toLowerCase().includes('session'))
    ) {
      const refreshed = await supabase.auth.refreshSession?.();
      if (refreshed?.data?.session?.access_token) {
        return request(path, opts, true);
      }
      signOutLocallyOnAuthFailure();
    } else if (
      res.status === 401 &&
      (msg.toLowerCase().includes('token') ||
        msg.toLowerCase().includes('jwt') ||
        msg.toLowerCase().includes('expired') ||
        msg.toLowerCase().includes('session'))
    ) {
      signOutLocallyOnAuthFailure();
    }
    const error = new Error(msg);
    error.status = res.status;
    if (errorCode) error.code = errorCode;
    throw error;
  }
  if (res.status === 204) return null;
  if (responseType === 'blob') {
    if (!res.headers.get('content-type')?.includes(expectedContentType)) {
      const format = expectedContentType === 'application/pdf' ? 'PDF' : 'PNG';
      throw new Error(`The server did not return a ${format} ${format === 'PDF' ? 'document' : 'image'}. Please try again.`);
    }
    return res.blob();
  }
  return res.json();
}

export const api = {
  confirmVendorInvitation: (tokenHash) =>
    request('/api/auth/confirm-vendor-link', {
      method: 'POST',
      body: JSON.stringify({ tokenHash }),
    }),
  confirmVendorAccount: () =>
    request('/api/auth/confirm-vendor', { method: 'POST', body: JSON.stringify({}) }),
  startEnrollment: (email) =>
    request('/api/auth/start-enrollment', { method: 'POST', body: JSON.stringify({ email }) }),
  verifyEnrollmentOtp: (email, code) =>
    request('/api/auth/verify-enrollment-otp', {
      method: 'POST',
      body: JSON.stringify({ email, code }),
    }),
  verifyTotpEnrollment: (enrollmentTransactionId, code) =>
    request('/api/auth/verify-totp-enrollment', {
      method: 'POST',
      body: JSON.stringify({ enrollmentTransactionId, code }),
    }),
  startLogin: (email) =>
    request('/api/auth/start-login', { method: 'POST', body: JSON.stringify({ email }) }),
  verifyAdminPassword: (email, password) =>
    request('/api/auth/verify-admin-password', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  verifyVendorPassword: (email, password) =>
    request('/api/auth/verify-vendor-password', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  verifyTotpLogin: (transactionId, code) =>
    request('/api/auth/verify-totp-login', {
      method: 'POST',
      body: JSON.stringify({ transactionId, code }),
    }),
  startReauth: () => request('/api/auth/start-reauth', { method: 'POST', body: JSON.stringify({}) }),
  verifyReauth: (transactionId, code) =>
    request('/api/auth/verify-reauth', {
      method: 'POST',
      body: JSON.stringify({ transactionId, code }),
    }),

  listProducts: () => request('/api/products'),
  createProduct: (body) => request('/api/products', { method: 'POST', body: JSON.stringify(body) }),
  updateProduct: (id, body) =>
    request(`/api/products/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),

  listOfficeSupplies: () => request('/api/office-supplies'),
  createOfficeSupply: (body) => request('/api/office-supplies', { method: 'POST', body: JSON.stringify(body) }),
  deleteOfficeSupply: (id) => request(`/api/office-supplies/${id}`, { method: 'DELETE' }),
  updateOfficeSupply: (id, body) => request(`/api/office-supplies/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),

  inventoryStatus: () => request('/api/inventory'),
  alerts: () => request('/api/inventory/alerts'),
  dailyUpdate: (updates) =>
    request('/api/inventory/daily-update', { method: 'POST', body: JSON.stringify({ updates }) }),

  listTransactions: (q = '') => request(`/api/transactions${q ? `?${q}` : ''}`),
  createTransaction: (body) =>
    request('/api/transactions', { method: 'POST', body: JSON.stringify(body) }),

  spending: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/reports/spending${qs ? `?${qs}` : ''}`);
  },
  dashboard: () => request('/api/reports/dashboard'),
  aiSummary: (refresh = false) =>
    request(`/api/reports/ai-summary${refresh ? '?refresh=true' : ''}`),
  aiSummaryHistory: () => request('/api/reports/ai-summary/history'),

  listUsers: () => request('/api/admin/users'),
  getReceiptDesign: () => request('/api/admin/receipt-design'),
  updateReceiptDesign: (config) =>
    request('/api/admin/receipt-design', { method: 'PATCH', body: JSON.stringify(config) }),
  resetReceiptDesign: () => request('/api/admin/receipt-design/reset', { method: 'POST' }),
  mealOverview: () => request('/api/admin/meal-overview'),
  sendMealReport: (body) =>
    request('/api/admin/meal-reports/send', { method: 'POST', body: JSON.stringify(body) }),
  listMailRecipients: (mailType) =>
    request(`/api/admin/mail-recipients${mailType ? `?mail_type=${encodeURIComponent(mailType)}` : ''}`),
  addMailRecipient: (body) =>
    request('/api/admin/mail-recipients', { method: 'POST', body: JSON.stringify(body) }),
  updateMailRecipient: (id, body) =>
    request(`/api/admin/mail-recipients/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteMailRecipient: (id) =>
    request(`/api/admin/mail-recipients/${id}`, { method: 'DELETE' }),
  mealAttendanceReport: (mealDate, lookbackDays = 14) => {
    const query = new URLSearchParams({
      meal_date: mealDate,
      lookback_days: String(lookbackDays),
    }).toString();
    return request(`/api/admin/meal-attendance-report?${query}`);
  },
  mealAttendanceReportRange: (fromDate, toDate) => {
    const query = new URLSearchParams({
      from: fromDate,
      to: toDate,
    }).toString();
    return request(`/api/admin/meal-attendance-report?${query}`);
  },
  dailyMealReport: (date, shift, options = {}) =>
    request(`/api/admin/daily-meal-report?${new URLSearchParams({ date, shift })}`, options),
  adminMealBookings: (date, options = {}) =>
    request(`/api/admin/meal-bookings?${new URLSearchParams({ date })}`, options),
  adminSkipMealBooking: (id, body, requestId) =>
    request(`/api/admin/meal-bookings/${encodeURIComponent(id)}/skip`, {
      method: 'POST', headers: { 'Idempotency-Key': requestId }, body: JSON.stringify(body),
    }),
  previewEmailAnnouncement: (body) =>
    request('/api/admin/email-announcements/preview', { method: 'POST', body: JSON.stringify(body) }),
  testEmailAnnouncement: (body) =>
    request('/api/admin/email-announcements/test', { method: 'POST', body: JSON.stringify(body) }),
  sendEmailAnnouncement: (body) =>
    request('/api/admin/email-announcements/send', { method: 'POST', body: JSON.stringify(body) }),
  mealTokenReconciliation: (date, shift, options) =>
    request(`/api/admin/meal-token-reconciliation?${new URLSearchParams({ date, shift })}`, options),
  missedMealDashboard: (date, shift, options) =>
    request(`/api/admin/meal-token-reconciliation/dashboard?${new URLSearchParams({ date, shift })}`, options),
  syncHrmsMissedMeals: (body) =>
    request('/api/admin/meal-token-reconciliation/sync-hrms', { method: 'POST', body: JSON.stringify(body) }),
  applyMealTokenReconciliation: (body) =>
    request('/api/admin/meal-token-reconciliation', { method: 'POST', body: JSON.stringify(body) }),
  retryMealRestrictionEmail: (body) =>
    request('/api/admin/meal-token-reconciliation/retry-email', { method: 'POST', body: JSON.stringify(body) }),
  dailyMealReportPdf: (date, shift) =>
    request(`/api/admin/daily-meal-report/pdf?${new URLSearchParams({ date, shift })}`, { responseType: 'blob', expectedContentType: 'application/pdf' }),
  dailyMealReportImage: (date, shift) =>
    request(`/api/admin/daily-meal-report/image?${new URLSearchParams({ date, shift })}`, { responseType: 'blob' }),
  mealBookingAnalytics: (params) => {
    const query = new URLSearchParams(params).toString();
    return request(`/api/admin/meal-booking-analytics?${query}`);
  },
  listUnbookedUsers: (date) => request(`/api/admin/unbooked-users${date ? `?date=${encodeURIComponent(date)}` : ''}`),
  listBookedUsers: (date) => request(`/api/admin/booked-users${date ? `?date=${encodeURIComponent(date)}` : ''}`),
  setUserRole: (userId, role) =>
    request(`/api/admin/users/${userId}/role`, { method: 'PATCH', body: JSON.stringify({ role }) }),
  setUserActive: (userId, active) =>
    request(`/api/admin/users/${userId}/active`, { method: 'PATCH', body: JSON.stringify({ active }) }),
  setUserMealsBlocked: (userId, mealsBlocked) =>
    request(`/api/admin/users/${userId}/meals-blocked`, {
      method: 'PATCH',
      body: JSON.stringify({ meals_blocked: mealsBlocked }),
    }),
  setUserPreferredName: (userId, preferredName) =>
    request(`/api/admin/users/${userId}/preferred-name`, {
      method: 'PATCH',
      body: JSON.stringify({ preferred_name: preferredName }),
    }),
  setUserCafeteriaCard: (userId, cafeteriaCardNumber, extra = {}) =>
    request(`/api/admin/users/${userId}/cafeteria-card`, {
      method: 'PATCH',
      body: JSON.stringify({
        cafeteria_card_number: cafeteriaCardNumber,
        source: extra.source,
        last4: extra.last4,
      }),
    }),
  updateCardStyle: (body) =>
    request('/api/tokens/card-style', { method: 'PATCH', body: JSON.stringify(body) }),
  supportTicket: (body) =>
    request('/api/support/ticket', { method: 'POST', body: JSON.stringify(body) }),
  resetAuthenticator: (userId) =>
    request(`/api/admin/users/${userId}/reset-authenticator`, { method: 'POST' }),
  impersonateUser: (userId) =>
    request(`/api/admin/users/${userId}/impersonate`, { method: 'POST' }),
  endImpersonation: (body) =>
    request('/api/admin/impersonation/end', { method: 'POST', body: JSON.stringify(body) }),
  createUser: (body) =>
    request('/api/admin/users/create', { method: 'POST', body: JSON.stringify(body) }),
  createVendor: (body) =>
    request('/api/admin/vendors/create', { method: 'POST', body: JSON.stringify(body) }),
  resetVendorPassword: (userId, password) =>
    request(`/api/admin/vendors/${userId}/password`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  inviteUser: (body) =>
    request('/api/admin/users/invite', { method: 'POST', body: JSON.stringify(body) }),
  lateMealBooking: (body) =>
    request('/api/admin/late-meal-booking', { method: 'POST', body: JSON.stringify(body) }),
  mealReviewBookingSetting: () => request('/api/admin/meal-settings'),
  updateMealReviewBookingSetting: (enabled) =>
    request('/api/admin/meal-settings', {
      method: 'PATCH',
      body: JSON.stringify({ require_review_to_book_meals: enabled }),
    }),

  submitRequest: (raw_text) =>
    request('/api/requests', { method: 'POST', body: JSON.stringify({ raw_text }) }),
  getRequest: (id) => request(`/api/requests/${id}`),
  listRequests: (status = '') => request(`/api/requests${status ? `?status=${status}` : ''}`),
  setRequestStatus: (id, status, live_status, notes) =>
    request(`/api/requests/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, live_status, notes }),
    }),
  cancelOrder: (id) => request(`/api/requests/${id}/cancel`, { method: 'POST' }),
  confirmOrder: (id) => request(`/api/requests/${id}/confirm`, { method: 'POST' }),
  queueCount: () => request('/api/requests/queue-count'),
  rateRequest: (id, body) =>
    request(`/api/requests/${id}/rate`, { method: 'POST', body: JSON.stringify(body) }),

  extractBill: (file_url) =>
    request('/api/bills/extract', { method: 'POST', body: JSON.stringify({ file_url }) }),
  listBills: () => request('/api/bills'),
  vendorSummary: (month) => request(`/api/bills/vendor-summary${month ? `?month=${month}` : ''}`),
  updateBillStatus: (id, body) =>
    request(`/api/bills/${id}/status`, { method: 'PATCH', body: JSON.stringify(body) }),

  // Conversion master (leadership only)
  listConversionMaster: () => request('/api/bills/conversion-master'),
  createConversionMaster: (body) =>
    request('/api/bills/conversion-master', { method: 'POST', body: JSON.stringify(body) }),
  updateBillItemConversion: (id, body) =>
    request(`/api/bills/items/${id}/conversion`, { method: 'PATCH', body: JSON.stringify(body) }),

  guestInvite: (body = {}) =>
    request('/api/auth/guest-invite', { method: 'POST', body: JSON.stringify(body) }),
  guestLogin: (email, name, invite_token) =>
    request('/api/auth/guest-login', {
      method: 'POST',
      body: JSON.stringify({ email, name, invite_token }),
    }),

   // Cafeteria
   cafeteriaItems: (includeScheduled = false) =>
     request(`/api/cafeteria/items${includeScheduled ? '?include_scheduled=true' : ''}`),
   getUiTheme: () => request('/api/cafeteria/theme'),
   setUiTheme: (theme) =>
     request('/api/cafeteria/theme', { method: 'PATCH', body: JSON.stringify({ theme }) }),
   cafeteriaDiscounts: () => request('/api/cafeteria/discounts'),
   updateCafeteriaDiscount: (id, body) =>
     request(`/api/cafeteria/discounts/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  tokensMe: () => request('/api/tokens/me'),
  tokensBootstrap: () => request('/api/tokens/bootstrap'),
   quickOrder: (body) => request('/api/requests', { method: 'POST', body: JSON.stringify(body) }),
   addCafeteriaItem: (body) =>
     request('/api/cafeteria/items', { method: 'POST', body: JSON.stringify(body) }),
   updateCafeteriaItem: (id, body) =>
     request(`/api/cafeteria/items/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
   resetCafeteriaItemQuotas: (id) =>
     request(`/api/cafeteria/items/${id}/reset-quotas`, { method: 'POST' }),
   deleteCafeteriaItem: (id) =>
     request(`/api/cafeteria/items/${id}`, { method: 'DELETE' }),
   selfPickupStatus: () => request('/api/cafeteria/self-pickup-status'),
  applyOBLeave: (body) =>
    request('/api/cafeteria/ob-leave', { method: 'POST', body: JSON.stringify(body) }),
  listOBLeave: () => request('/api/cafeteria/ob-leave'),
  cancelOBLeave: (id) => request(`/api/cafeteria/ob-leave/${id}`, { method: 'DELETE' }),

  // Meals
  mealOptions: (date) => request(`/api/meals/options?date=${date}`),
  mealBookingPrompt: () => request('/api/meals/booking-prompt'),
  bookMeal: (body) => request('/api/meals/book', { method: 'POST', body: JSON.stringify(body) }),
  myMealBookings: (month) => request(`/api/meals/my-bookings?month=${month}`),
  mealSummary: (date) => request(`/api/meals/summary?date=${date}`),
  mealSettings: () => request('/api/meals/settings'),
  rateMeal: (date, body) =>
    request(`/api/meals/${date}/rate`, { method: 'POST', body: JSON.stringify(body) }),
  bookGuestMeal: (body) =>
    request('/api/guest-meal/book', { method: 'POST', body: JSON.stringify(body) }),

  // Meal reviews (API-first — usable by web/mobile)
  mealReviewStatus: () => request('/api/meal-reviews/status'),
  submitMealReview: (body) =>
    request('/api/meal-reviews', { method: 'POST', body: JSON.stringify(body) }),
  myMealReview: (date) =>
    request(`/api/meal-reviews/me${date ? `?date=${date}` : ''}`),
  listMealReviews: (date) =>
    request(`/api/meal-reviews${date ? `?date=${date}` : ''}`),
  getServedMealItems: (date, shift) => {
    const params = new URLSearchParams();
    if (date) params.set('date', date);
    if (shift) params.set('shift', shift);
    const query = params.toString();
    return request(`/api/meal-reviews/served-items${query ? `?${query}` : ''}`);
  },
  saveServedMealItems: (body) =>
    request('/api/meal-reviews/served-items', { method: 'PUT', body: JSON.stringify(body) }),

  // Meal Box System
  myMealToken: (date) => request(`/api/meal-print/my-token?date=${date}`),
  mealCheckinQr: (date) => request(`/api/meal-checkin/my-qr?date=${encodeURIComponent(date)}`),
  mealCheckinScan: (body, requestKey) =>
    request('/api/meal-checkin/scan', { method: 'POST', body: JSON.stringify(body), ...(requestKey ? {headers:{'Idempotency-Key':requestKey}} : {}) }),
  mealCheckinSummary: (date, shift = 'all') =>
    request(`/api/meal-checkin/summary?date=${encodeURIComponent(date)}&shift=${encodeURIComponent(shift)}`),
  mealPrintStatus: (date) => request(`/api/meal-print/status?date=${date}`),
  triggerCabinPrint: (body) =>
    request('/api/meal-print/trigger-cabin', { method: 'POST', body: JSON.stringify(body) }),
  reprintToken: (body) =>
    request('/api/meal-print/reprint-token', { method: 'POST', body: JSON.stringify(body) }),
  cabinBookings: (date, cabin) =>
    request(`/api/meal-print/cabin-bookings?date=${date}&cabin=${encodeURIComponent(cabin)}`),

  listMonthlyExpenses: () => request('/api/reports/monthly-expenses'),
  addMonthlyExpense: (body) =>
    request('/api/reports/monthly-expenses', { method: 'POST', body: JSON.stringify(body) }),
  deleteMonthlyExpense: (id) =>
    request(`/api/reports/monthly-expenses/${id}`, { method: 'DELETE' }),
  sendDailyConsumptionReport: (date) =>
    request('/api/reports/daily-consumption-email', {
      method: 'POST',
      body: JSON.stringify({ date }),
    }),
  addConsumerReportSubscriber: (email) =>
    request('/api/admin/consumer-report-subscribers', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  // Manual Purchases (no-invoice, submitted via Telegram)
  listManualPurchases: (status = 'all') =>
    request(`/api/manual-purchases${status && status !== 'all' ? `?status=${status}` : ''}`),
  approveManualPurchase: (id) => request(`/api/manual-purchases/${id}/approve`, { method: 'POST' }),
  rejectManualPurchase: (id, reason) =>
    request(`/api/manual-purchases/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  clarifyManualPurchase: (id, question) =>
    request(`/api/manual-purchases/${id}/clarify`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    }),
  syncManualPurchase: (id) => request(`/api/manual-purchases/${id}/sync`, { method: 'POST' }),

  // Predictive ordering (Feature #9)
  forecasts: () => request('/api/forecasts'),
  runForecast: () => request('/api/forecasts/run', { method: 'POST' }),
};
