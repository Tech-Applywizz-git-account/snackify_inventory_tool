import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { assertSafeBillKey } from './billUpload.js';

const bucket = () => process.env.BILLS_S3_BUCKET || '';
const region = () => process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'ap-south-1';
const publicBase = () =>
  process.env.BILLS_PUBLIC_BASE_URL ||
  (bucket() ? `https://${bucket()}.s3.${region()}.amazonaws.com` : '');

let client;
function s3() {
  if (!client) {
    client = new S3Client({ region: region() });
  }
  return client;
}

export function billsConfigured() {
  return Boolean(bucket());
}

export async function uploadBillObject(path, body, contentType) {
  if (!bucket()) {
    throw new Error('BILLS_S3_BUCKET is not configured');
  }
  const Key = assertSafeBillKey(path);
  await s3().send(
    new PutObjectCommand({
      Bucket: bucket(),
      Key,
      Body: body,
      ContentType: contentType || 'application/octet-stream',
    })
  );
  const publicUrl = `${publicBase().replace(/\/$/, '')}/${Key}`;
  return { path: Key, publicUrl };
}

export async function getBillPublicUrl(path) {
  const Key = assertSafeBillKey(path);
  if (process.env.BILLS_USE_SIGNED_URLS === 'true') {
    const url = await getSignedUrl(
      s3(),
      new GetObjectCommand({ Bucket: bucket(), Key }),
      { expiresIn: Number(process.env.BILLS_SIGNED_URL_TTL || 3600) }
    );
    return url;
  }
  return `${publicBase().replace(/\/$/, '')}/${Key}`;
}

export function extractBillKey(urlOrKey) {
  if (!urlOrKey || typeof urlOrKey !== 'string') return null;
  const trimmed = urlOrKey.trim();
  if (!trimmed) return null;
  if (!/^https?:\/\//i.test(trimmed)) {
    try {
      return assertSafeBillKey(trimmed);
    } catch {
      return null;
    }
  }
  try {
    const u = new URL(trimmed);
    const supaMatch = u.pathname.match(/\/storage\/v1\/object\/(?:public|sign)\/bills\/(.+)$/);
    if (supaMatch) return assertSafeBillKey(decodeURIComponent(supaMatch[1]));
    const b = bucket();
    if (b && u.hostname.startsWith(`${b}.s3`)) {
      return assertSafeBillKey(decodeURIComponent(u.pathname.replace(/^\/+/, '')));
    }
    if (b && u.hostname.startsWith('s3.') && u.pathname.startsWith(`/${b}/`)) {
      return assertSafeBillKey(decodeURIComponent(u.pathname.slice(b.length + 2)));
    }
  } catch {
    return null;
  }
  return null;
}

export async function resolveBillUrl(urlOrKey) {
  if (!urlOrKey || !billsConfigured()) return urlOrKey;
  const key = extractBillKey(urlOrKey);
  if (!key) return urlOrKey;
  try {
    return await getBillPublicUrl(key);
  } catch {
    return urlOrKey;
  }
}

/** Shape compatible with supabase.storage.from('bills') */
export function billsStorageBucket() {
  return {
    async upload(path, body, opts = {}) {
      try {
        await uploadBillObject(path, body, opts.contentType);
        return { data: { path }, error: null };
      } catch (err) {
        return { data: null, error: { message: err.message } };
      }
    },
    getPublicUrl(path) {
      try {
        const Key = assertSafeBillKey(path);
        const publicUrl = `${publicBase().replace(/\/$/, '')}/${Key}`;
        return { data: { publicUrl } };
      } catch (err) {
        // Keep supabase-compatible shape (data.publicUrl always present as string)
        return { data: { publicUrl: '' }, error: { message: err.message } };
      }
    },
  };
}
