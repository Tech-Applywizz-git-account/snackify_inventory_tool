/**
 * Server-side bill object key generation + MIME/extension validation.
 */
import crypto from 'node:crypto';
import path from 'node:path';

export const BILL_ALLOWED_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const EXT_BY_MIME = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

const MAGIC = [
  { mime: 'image/jpeg', bytes: [0xff, 0xd8, 0xff] },
  { mime: 'image/png', bytes: [0x89, 0x50, 0x4e, 0x47] },
  { mime: 'image/webp', bytes: [0x52, 0x49, 0x46, 0x46] }, // RIFF....WEBP
  { mime: 'application/pdf', bytes: [0x25, 0x50, 0x44, 0x46] }, // %PDF
];

export const BILL_ROLES = {
  list: ['office_boy', 'facility_manager', 'finance', 'leadership', 'admin'],
  upload: ['office_boy', 'facility_manager', 'finance', 'leadership', 'admin'],
  view: ['office_boy', 'facility_manager', 'finance', 'leadership', 'admin'],
  status: ['admin', 'leadership', 'finance'],
};

export function normalizeMime(mime) {
  const m = String(mime || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (m === 'image/jpg') return 'image/jpeg';
  return m;
}

export function extensionForMime(mime) {
  return EXT_BY_MIME[normalizeMime(mime)] || null;
}

export function sniffContentMime(buffer) {
  if (!buffer || buffer.length < 4) return null;
  for (const rule of MAGIC) {
    if (rule.bytes.every((b, i) => buffer[i] === b)) {
      if (rule.mime === 'image/webp') {
        // RIFF....WEBP
        if (buffer.length >= 12 && buffer.toString('ascii', 8, 12) === 'WEBP') {
          return 'image/webp';
        }
        continue;
      }
      return rule.mime === 'image/jpeg' ? 'image/jpeg' : rule.mime;
    }
  }
  return null;
}

/**
 * Validate upload; returns { ok, error, mime, ext } .
 */
export function validateBillUpload({ buffer, mimetype, originalname, maxBytes = 20 * 1024 * 1024 }) {
  if (!buffer?.length) return { ok: false, error: 'Empty file' };
  if (buffer.length > maxBytes) return { ok: false, error: 'File too large' };

  const declared = normalizeMime(mimetype);
  if (!BILL_ALLOWED_MIME.has(declared) && declared !== 'image/jpg') {
    return { ok: false, error: `MIME type not allowed: ${declared || 'unknown'}` };
  }

  const sniffed = sniffContentMime(buffer);
  if (!sniffed) {
    return { ok: false, error: 'Unrecognized file content' };
  }
  const normalizedDeclared = declared === 'image/jpg' ? 'image/jpeg' : declared;
  if (sniffed !== normalizedDeclared) {
    // Allow jpeg declared as image/jpg already normalized; otherwise require match
    if (!(sniffed === 'image/jpeg' && normalizedDeclared === 'image/jpeg')) {
      return { ok: false, error: 'Content does not match declared MIME type' };
    }
  }

  const nameExt = path.extname(originalname || '').replace(/^\./, '').toLowerCase();
  const expectedExt = extensionForMime(sniffed);
  if (nameExt && !['jpg', 'jpeg', 'png', 'webp', 'pdf'].includes(nameExt)) {
    return { ok: false, error: 'File extension not allowed' };
  }
  if (nameExt === 'jpeg' || nameExt === 'jpg') {
    if (expectedExt !== 'jpg') return { ok: false, error: 'Extension does not match content' };
  } else if (nameExt && expectedExt && nameExt !== expectedExt) {
    return { ok: false, error: 'Extension does not match content' };
  }

  return { ok: true, mime: sniffed, ext: expectedExt };
}

/**
 * Server-generated key. Never trust client path.
 * Preserves bill_uploads/ prefix for compatibility with existing objects.
 */
export function buildBillObjectKey(userId, ext) {
  const safeUser = String(userId || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '');
  const id = crypto.randomUUID();
  const safeExt = String(ext || 'bin').replace(/[^a-z0-9]/gi, '') || 'bin';
  return `bill_uploads/${safeUser}/${id}.${safeExt}`;
}

/** Reject path traversal / absolute / foreign prefixes when reading legacy keys. */
export function assertSafeBillKey(key) {
  const k = String(key || '').replace(/^\/+/, '');
  if (!k || k.includes('..') || k.includes('\\') || k.startsWith('/')) {
    const err = new Error('Invalid storage path');
    err.status = 400;
    throw err;
  }
  // Preserve legacy key prefixes used by webhook/telegram uploaders
  const allowedPrefixes = ['bill_uploads/', 'bills/', 'power-automate/', 'telegram/'];
  if (!allowedPrefixes.some((p) => k.startsWith(p))) {
    const err = new Error('Invalid bill object key prefix');
    err.status = 400;
    throw err;
  }
  return k;
}
