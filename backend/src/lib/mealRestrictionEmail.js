import { createHash } from 'node:crypto';
import { z } from 'zod';
import { sendSnackifyAnnouncement } from './microsoftGraph.js';

const noticeType = 'meal_restriction_email';
const emailSchema = z.string().email();

export function restrictionNoticeId(date, userId) {
  // Preserve the key used by the original manual notice so it cannot be sent twice.
  const hex = createHash('sha256').update(`${noticeType}:${date}:${userId}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function restrictionEmailStatus(deliveryStatus, email) {
  if (deliveryStatus === 'Sent') return 'accepted';
  if (deliveryStatus === 'Sending') return 'sending';
  if (deliveryStatus === 'Delivery uncertain') return 'uncertain';
  if (!emailSchema.safeParse(email?.trim()).success) return 'no_email';
  if (deliveryStatus === 'Failed') return 'failed';
  return deliveryStatus ? 'uncertain' : 'not_sent';
}

function readableDate(date) {
  return new Date(`${date}T12:00:00+05:30`).toLocaleDateString('en-IN', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata',
  });
}

export async function sendMealRestrictionEmail({ email, name, date, restrictionDate, restrictionIsPast }) {
  await sendSnackifyAnnouncement({
    recipients: [email],
    individual: true,
    subject: `Snackify meal booking blocked for ${readableDate(restrictionDate)}`,
    body: `Hi ${name},

Your meal for **${readableDate(date)}** was marked as not collected after distribution. As a result, your meal booking ${restrictionIsPast ? 'was' : 'is'} temporarily blocked for **one working day**:

1. Missed meal date: **${readableDate(date)}**
2. Blocked booking date: **${readableDate(restrictionDate)}** (any existing booking charge for this date has been refunded)

If you collected your meal or believe this is an error, please contact your reporting manager.

Thanks,
Snackify Team`,
  });
}

export async function notifyRestrictedEmployee({
  supabase, userId, email, name, date, restrictionDate, now, sendEmail = sendMealRestrictionEmail,
}) {
  const id = restrictionNoticeId(date, userId);
  const findLog = () => supabase.from('notification_logs').select('delivery_status').eq('id', id).maybeSingle();
  const existing = await findLog();
  if (existing.error) return { emailStatus: 'unavailable' };
  const status = restrictionEmailStatus(existing.data?.delivery_status, email);
  if (!['not_sent', 'failed'].includes(status)) return { emailStatus: status };

  const message = `Missed meal: ${date}. Restriction date: ${restrictionDate}.`;
  // The deterministic primary key and conditional retry update allow only one active sender.
  const claim = status === 'failed'
    ? await supabase.from('notification_logs').update({ delivery_status: 'Sending', message })
        .eq('id', id).eq('delivery_status', 'Failed').select('id')
    : await supabase.from('notification_logs').insert({
        id, user_id: userId, notification_type: noticeType, title: 'Meal booking restriction',
        message, delivery_status: 'Sending',
      }).select('id');
  if (claim.error?.code === '23505' || (!claim.error && !claim.data?.length)) {
    const latest = await findLog();
    return { emailStatus: latest.error ? 'unavailable' : restrictionEmailStatus(latest.data?.delivery_status, email) };
  }
  if (claim.error) return { emailStatus: 'unavailable' };

  let deliveryStatus = 'Sent';
  try {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now());
    await sendEmail({ email: email.trim(), name, date, restrictionDate, restrictionIsPast: restrictionDate < today });
  } catch (error) {
    deliveryStatus = error.uncertain ? 'Delivery uncertain' : 'Failed';
  }

  const saved = await supabase.from('notification_logs')
    .update({ delivery_status: deliveryStatus, sent_at: now().toISOString() })
    .eq('id', id).eq('delivery_status', 'Sending').select('id');
  if (saved.error || !saved.data?.length) return { emailStatus: 'uncertain' };
  return { emailStatus: restrictionEmailStatus(deliveryStatus, email) };
}
