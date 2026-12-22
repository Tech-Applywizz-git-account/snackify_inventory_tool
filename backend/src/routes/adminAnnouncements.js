import { createHash } from 'node:crypto';
import { Router } from 'express';
import { formatAnnouncement } from '../lib/announcementFormatting.js';
import { z } from 'zod';
import { sendSnackifyAnnouncement } from '../lib/microsoftGraph.js';

const maxPosterBytes = 2 * 1024 * 1024;
const poster = z.object({
  contentType: z.enum(['image/png', 'image/jpeg']),
  displayWidth: z.number().int().min(1).max(600).optional(),
  contentBytes: z.string().min(1).max(Math.ceil(maxPosterBytes / 3) * 4),
}).strict().refine(({ contentType, contentBytes }) => {
  const bytes = Buffer.from(contentBytes, 'base64');
  if (bytes.length > maxPosterBytes || bytes.toString('base64') !== contentBytes) return false;
  if (contentType === 'image/png') return bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
  return bytes.subarray(0, 3).toString('hex') === 'ffd8ff' && bytes.subarray(-2).toString('hex') === 'ffd9';
});

const draft = z.object({
  subject: z.string().trim().min(1).max(150).refine((value) => !/[\r\n]/.test(value)),
  body: z.string().trim().min(1).max(12000),
  poster: poster.optional(),
}).strict();
const sendSchema = draft.extend({ audienceVersion: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const emailSchema = z.string().email();
const testRecipient = 'SaiKrishnaKodam@Applywizz.ai';
const noticeType = 'admin_email_announcement';
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

async function audience(supabase) {
  const recipients = new Set();
  let missing = 0;
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase.from('profiles').select('email').eq('active', true)
      .in('role', ['staff', 'leadership', 'admin', 'finance', 'facility_manager', 'office_boy'])
      .order('id').range(offset, offset + 499);
    if (error) throw error;
    for (const row of data) {
      const email = row.email?.trim().toLowerCase();
      if (emailSchema.safeParse(email).success) recipients.add(email);
      else missing += 1;
    }
    if (data.length < 500) return { recipients: [...recipients].sort(), missing };
  }
}

export function createAdminAnnouncementsRouter({ supabase, sendMail = sendSnackifyAnnouncement }) {
  const router = Router();
  router.use((_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });

  router.get('/audience', async (_req, res, next) => {
    try {
      const { recipients, missing } = await audience(supabase);
      return res.json({ count: recipients.length, missing, audienceVersion: hash(recipients) });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/preview', async (req, res, next) => {
    try {
      const message = draft.safeParse(req.body);
      if (!message.success) return res.status(400).json({ error: 'Enter a valid subject and message to preview.' });
      const { recipients, missing } = await audience(supabase);
      return res.json({
        count: recipients.length, missing, audienceVersion: hash(recipients),
        formattedBody: formatAnnouncement(message.data.body),
      });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/test', async (req, res) => {
    const message = draft.safeParse(req.body);
    if (!message.success)
      return res.status(400).json({ error: 'Enter a subject and message, and use a PNG or JPG up to 2 MB if adding a poster.' });
    try {
      await sendMail({ ...message.data, subject: `[TEST] ${message.data.subject}`, recipients: [testRecipient], test: true });
      return res.json({ email: testRecipient });
    } catch (error) {
      return res.status(502).json({ error: error.uncertain
        ? 'Test delivery could not be confirmed. Check your inbox before retrying.'
        : 'The test email could not be sent. Check the mailbox configuration.' });
    }
  });

  router.post('/send', async (req, res, next) => {
    try {
      const parsed = sendSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Enter a subject and message, review the audience, and use a PNG or JPG up to 2 MB if adding a poster.' });
      const { recipients } = await audience(supabase);
      if (parsed.data.audienceVersion !== hash(recipients))
        return res.status(409).json({ error: 'The employee list changed. Review the audience again.' });
      if (!recipients.length || recipients.length > 450)
        return res.status(400).json({ error: 'This send requires between 1 and 450 employee addresses.' });
      const { subject, body, poster: image } = parsed.data;
      const key = hash({ type: noticeType, subject, body, poster: image });
      const id = `${key.slice(0, 8)}-${key.slice(8, 12)}-8${key.slice(13, 16)}-8${key.slice(17, 20)}-${key.slice(20, 32)}`;
      const claim = await supabase.from('notification_logs').insert({
        id, user_id: req.user.id, notification_type: noticeType, title: subject,
        message: `Company announcement to ${recipients.length} recipients`, delivery_status: 'Sending',
      });
      if (claim.error?.code === '23505') {
        const { data, error } = await supabase.from('notification_logs').select('delivery_status').eq('id', id).single();
        if (error) throw error;
        return res.status(409).json({ error: `This announcement already has a send record (${data.delivery_status}).` });
      }
      if (claim.error) throw claim.error;
      try {
        await sendMail({ subject, body, recipients, ...(image && { poster: image }) });
      } catch (error) {
        const log = supabase.from('notification_logs');
        const saved = error.uncertain
          ? await log.update({ delivery_status: 'Delivery uncertain' }).eq('id', id)
          : await log.delete().eq('id', id);
        if (saved.error) throw saved.error;
        return res.status(502).json({ error: error.uncertain
          ? 'Delivery could not be confirmed. Check the sender’s Sent Items before attempting another send.'
          : 'Microsoft Graph did not accept the announcement. Check mailbox access or try again later.' });
      }
      const saved = await supabase.from('notification_logs').update({ delivery_status: 'Sent' }).eq('id', id);
      if (saved.error) throw saved.error;
      return res.json({ count: recipients.length });
    } catch (error) {
      return next(error);
    }
  });
  return router;
}
