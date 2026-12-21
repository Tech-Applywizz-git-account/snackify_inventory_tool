import { AnimatePresence, motion } from 'framer-motion';
import { Star, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../hooks/useAuth.js';
import { api } from '../lib/api.js';

function publishMealReviewStatus(detail) {
  window.__mealReviewStatus = detail || null;
  window.dispatchEvent(new CustomEvent('meal-review-status', { detail: detail || null }));
}

/**
 * Global meal-review controller + floating on-page panel.
 * Follows API fields only: show_popup, window_ends_at, reopen_after_seconds.
 * Dismiss hides UI; timer reopens until submitted or window ends.
 */
export default function MealReviewGate() {
  const { session, profile, profileLoading } = useAuth();
  const skipMealReview = profile?.role === 'vendor';
  const [status, setStatus] = useState(null);
  const [open, setOpen] = useState(false);
  const [windowClosed, setWindowClosed] = useState(false);
  const reopenTimerRef = useRef(null);
  const submittedRef = useRef(false);

  const clearReopenTimer = useCallback(() => {
    if (reopenTimerRef.current) {
      clearTimeout(reopenTimerRef.current);
      reopenTimerRef.current = null;
    }
  }, []);

  const refreshStatus = useCallback(async () => {
    if (!session || skipMealReview) return null;
    try {
      const data = await api.mealReviewStatus();
      setStatus(data);
      submittedRef.current = Boolean(data?.already_reviewed);
      if (data?.already_reviewed) {
        clearReopenTimer();
        publishMealReviewStatus(data);
        return data;
      }
      if (data?.show_popup) {
        setWindowClosed(false);
        setOpen(true);
      } else {
        setOpen(false);
        clearReopenTimer();
        console.info('[meal-review] popup not shown', {
          in_window: data?.in_window,
          already_reviewed: data?.already_reviewed,
          skip_reason: data?.skip_reason,
          ist_now: data?.ist_now,
        });
      }
      publishMealReviewStatus(data);
      return data;
    } catch (err) {
      console.warn('[meal-review] status failed — check API deploy + migration 0062', err?.message || err);
      return null;
    }
  }, [session, skipMealReview, clearReopenTimer]);

  useEffect(() => {
    if (!session) return;
    if (skipMealReview) {
      publishMealReviewStatus({ already_reviewed: true, show_popup: false, skip_reason: 'vendor' });
      return;
    }
    submittedRef.current = false;
    refreshStatus();
  }, [session, skipMealReview, refreshStatus]);

  useEffect(() => {
    if (skipMealReview) return undefined;

    async function handleOpenReview() {
      try {
        const data = await api.mealReviewStatus();
        setStatus(data);
        submittedRef.current = Boolean(data?.already_reviewed);
        setWindowClosed(!data?.in_window && !data?.already_reviewed);
        setOpen(Boolean(data));
        publishMealReviewStatus(data);
      } catch (err) {
        console.warn('[meal-review] unable to open review', err?.message || err);
      }
    }

    window.addEventListener('open-meal-review', handleOpenReview);
    return () => window.removeEventListener('open-meal-review', handleOpenReview);
  }, [skipMealReview]);

  useEffect(() => () => clearReopenTimer(), [clearReopenTimer]);

  useEffect(() => {
    if (!session || skipMealReview || open) return;
    const timer = setInterval(() => {
      if (!reopenTimerRef.current) refreshStatus();
    }, 30_000);
    return () => clearInterval(timer);
  }, [session, skipMealReview, open, refreshStatus]);

  useEffect(() => {
    if (!session || skipMealReview || status?.in_window || !status?.window_starts_at) return undefined;
    const remaining = new Date(status.window_starts_at).getTime() - Date.now();
    if (!Number.isFinite(remaining) || remaining <= 0) return undefined;
    const timer = setTimeout(refreshStatus, remaining);
    return () => clearTimeout(timer);
  }, [session, skipMealReview, status?.in_window, status?.window_starts_at, refreshStatus]);

  useEffect(() => {
    if (!open || !status?.in_window || status?.force_open || !status?.window_ends_at) return;
    const remaining = new Date(status.window_ends_at).getTime() - Date.now();
    const timer = setTimeout(refreshStatus, Math.max(0, remaining));
    return () => clearTimeout(timer);
  }, [open, status?.in_window, status?.force_open, status?.window_ends_at, refreshStatus]);

  useEffect(() => {
    if (!session || skipMealReview || !open || status?.already_reviewed || !status?.in_window) return;
    if (status?.items_ready) return;
    const timer = setInterval(refreshStatus, 15_000);
    return () => clearInterval(timer);
  }, [session, skipMealReview, open, status?.already_reviewed, status?.in_window, status?.items_ready, refreshStatus]);

  function scheduleReopen(secs) {
    clearReopenTimer();
    const delayMs = Math.max(5, Number(secs) || 120) * 1000;
    reopenTimerRef.current = setTimeout(async () => {
      reopenTimerRef.current = null;
      const data = await refreshStatus();
      if (data?.show_popup) setOpen(true);
    }, delayMs);
  }

  function handleClose() {
    setOpen(false);
    setWindowClosed(false);
    if (submittedRef.current) return;
    const secs = status?.reopen_after_seconds ?? 120;
    if (status?.show_popup || status?.in_window) {
      scheduleReopen(secs);
    }
  }

  function handleSubmitted(review) {
    submittedRef.current = true;
    setOpen(true);
    setWindowClosed(false);
    clearReopenTimer();
    setStatus((s) => {
      const next = s
        ? {
            ...s,
            already_reviewed: true,
            show_popup: false,
            my_review: review || s.my_review,
          }
        : s;
      publishMealReviewStatus(next);
      return next;
    });
  }

  if (profileLoading || skipMealReview) return null;

  const alreadyReviewed = Boolean(status?.already_reviewed);
  const showReviewButton =
    Boolean(session) && Boolean(status) && !open && (!windowClosed || alreadyReviewed);

  return (
    <>
      {showReviewButton && (
        <button
          type="button"
          onClick={() => {
            setWindowClosed(!status?.in_window && !status?.already_reviewed);
            setOpen(true);
          }}
          className="fixed right-4 top-20 z-[70] rounded-full bg-brand px-5 py-2.5 text-sm font-bold text-white shadow-lg transition-colors hover:bg-brand/90"
        >
          {alreadyReviewed ? 'View my review' : 'Review meal items'}
        </button>
      )}
      <MealReviewPopup
        open={open || windowClosed}
        windowClosed={windowClosed}
        status={status}
        onClose={handleClose}
        onSubmitted={handleSubmitted}
      />
    </>
  );
}

function StarRow({ itemName, value, hover, onHover, onLeave, onChange, disabled }) {
  return (
    <div className="flex items-center gap-0.5" onMouseLeave={onLeave}>
      {[1, 2, 3, 4, 5].map((n) => {
        const active = (hover || value) >= n;
        return (
          <button
            key={n}
            type="button"
            disabled={disabled}
            onMouseEnter={() => onHover(n)}
            onClick={() => onChange(n)}
            className="p-0.5 disabled:opacity-60"
            aria-label={`${itemName} ${n} star${n > 1 ? 's' : ''}`}
          >
            <Star
              size={20}
              className={active ? 'fill-amber-400 text-amber-500' : 'fill-white text-slate-300'}
            />
          </button>
        );
      })}
    </div>
  );
}

export function MealReviewPopup({ open, windowClosed, status, onClose, onSubmitted }) {
  const servedItems = status?.served_items || [];
  const alreadyReviewed = Boolean(status?.already_reviewed);
  const [ratings, setRatings] = useState({});
  const [hover, setHover] = useState({});
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      const next = {};
      for (const row of status?.my_review?.item_ratings || []) {
        const match = servedItems.find(
          (item) => item.id === row.served_item_id || item.item_name === row.item_name
        );
        if (match) next[match.id] = row.rating;
      }
      setRatings(next);
      setHover({});
      setComment(status?.my_review?.comment || '');
      setError('');
      setBusy(false);
    }
  }, [open, status]);

  const mealLabel = status?.shift === 'night' ? 'dinner' : 'lunch';
  const ratedCount = servedItems.filter((item) => ratings[item.id] >= 1).length;

  async function submit() {
    setError('');
    if (!servedItems.length) {
      setError('The office boy has not posted today\'s served items yet.');
      return;
    }
    const missing = servedItems.find((item) => !ratings[item.id]);
    if (missing) {
      setError(`Please rate ${missing.item_name}.`);
      return;
    }

    setBusy(true);
    try {
      const result = await api.submitMealReview({
        meal_date: status?.meal_date,
        comment: comment || null,
        item_ratings: servedItems.map((item) => ({
          item_id: item.id,
          item_name: item.item_name,
          rating: ratings[item.id],
        })),
      });
      onSubmitted(result?.review);
    } catch (e) {
      const msg = e?.message || 'Could not save review';
      if (msg.toLowerCase().includes('already reviewed')) {
        onSubmitted();
        return;
      }
      setError(msg);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="false"
          aria-labelledby="meal-review-title"
          initial={{ opacity: 0, y: 18, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.98 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="fixed bottom-4 right-4 z-[80] flex max-h-[min(78vh,36rem)] w-[min(calc(100%-1.5rem),24rem)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        >
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
            <div>
              <h2 id="meal-review-title" className="text-base font-extrabold text-slate-900">
                {alreadyReviewed
                  ? 'Review successfully submitted'
                  : status?.shift === 'night'
                    ? 'How was your dinner?'
                    : 'How was your lunch?'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {alreadyReviewed
                  ? 'Your item ratings are saved.'
                  : 'Rate each served item'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label="Close review"
            >
              <X size={18} />
            </button>
          </div>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
            {status?.extended_window && !windowClosed && !alreadyReviewed && (
              <p className="text-xs font-semibold text-slate-600">{status.window_message}</p>
            )}

            {windowClosed && !alreadyReviewed ? (
              <div className="rounded-xl border border-slate-100 bg-slate-50 p-4 text-sm font-semibold text-slate-700">
                {status?.window_message || 'Meal review is currently closed.'}
              </div>
            ) : alreadyReviewed ? (
              <div className="space-y-3 rounded-xl border border-emerald-100 bg-emerald-50/70 p-3">
                <div className="text-sm font-bold text-emerald-700">Thank you for your feedback.</div>
                {(status?.my_review?.item_ratings || []).length ? (
                  <ul className="space-y-2">
                    {(status?.my_review?.item_ratings || []).map((row) => (
                      <li key={`${row.served_item_id || row.item_name}`} className="flex items-center justify-between gap-3 text-sm">
                        <span className="font-semibold text-slate-800">{row.item_name}</span>
                        <span className="font-bold text-amber-700">{row.rating}/5</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="font-semibold text-slate-800">Overall rating</span>
                    <span className="font-bold text-amber-700">{status?.my_review?.rating || '—'}/5</span>
                  </div>
                )}
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Comment</div>
                  <div className={comment ? 'whitespace-pre-wrap break-words text-sm text-slate-700' : 'text-sm italic text-slate-400'}>
                    {comment || 'NULL'}
                  </div>
                </div>
              </div>
            ) : servedItems.length === 0 ? (
              <div className="rounded-xl border border-amber-100 bg-amber-50 p-4 text-sm font-semibold text-amber-900">
                The office boy has not posted the {mealLabel} items yet. This review will list each item as soon as they are saved.
              </div>
            ) : (
              <>
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Served items · {ratedCount}/{servedItems.length} rated
                </div>
                <ul className="space-y-2">
                  {servedItems.map((item) => (
                    <li
                      key={item.id}
                      className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-800">{item.item_name}</span>
                        {ratings[item.id] ? (
                          <span className="text-xs font-bold text-brand">{ratings[item.id]}/5</span>
                        ) : null}
                      </div>
                      <StarRow
                        itemName={item.item_name}
                        value={ratings[item.id] || 0}
                        hover={hover[item.id] || 0}
                        onHover={(n) => setHover((prev) => ({ ...prev, [item.id]: n }))}
                        onLeave={() => setHover((prev) => ({ ...prev, [item.id]: 0 }))}
                        onChange={(n) => setRatings((prev) => ({ ...prev, [item.id]: n }))}
                      />
                    </li>
                  ))}
                </ul>

                <div>
                  <label
                    htmlFor="meal-comment"
                    className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-500"
                  >
                    Anything else? (optional)
                  </label>
                  <textarea
                    id="meal-comment"
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    rows={2}
                    placeholder="Optional note for the kitchen"
                    className="min-h-[64px] w-full resize-y rounded-xl border-2 border-slate-100 px-3 py-2 text-sm focus:border-brand focus:outline-none"
                  />
                </div>
              </>
            )}

            {error && <div className="text-xs font-medium text-rose-600">{error}</div>}
          </div>

          {!windowClosed && !alreadyReviewed && servedItems.length > 0 && (
            <div className="flex gap-2 border-t border-slate-100 px-4 py-3">
              <button type="button" className="btn-secondary flex-1" onClick={onClose} disabled={busy}>
                Later
              </button>
              <button type="button" className="btn-primary flex-1" onClick={submit} disabled={busy}>
                {busy ? 'Saving…' : 'Submit review'}
              </button>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
