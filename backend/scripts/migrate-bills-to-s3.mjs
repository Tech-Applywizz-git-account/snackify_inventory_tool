/**
 * Push all real files from Supabase Storage "bills" → S3 "snackify-bills/".
 * One direction only: Supabase → AWS.
 * Does NOT read .env — load credentials in your shell first.
 *
 *   node scripts/migrate-bills-to-s3.mjs
 */
import { createClient } from '@supabase/supabase-js';
import {
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
const AWS_REGION = process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'ap-south-1';
const BUCKET = (process.env.BILLS_S3_BUCKET || 'snackify-bills').replace(/\/$/, '');
const SOURCE_BUCKET = 'bills';

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the shell (script does not read .env).');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const s3 = new S3Client({ region: AWS_REGION });

function guessType(name) {
  const lower = String(name).toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'application/octet-stream';
}

async function listPrefix(prefix) {
  const files = [];
  let offset = 0;
  const limit = 100;

  for (;;) {
    const { data, error } = await supabase.storage.from(SOURCE_BUCKET).list(prefix || '', {
      limit,
      offset,
      sortBy: { column: 'name', order: 'asc' },
    });
    if (error) throw new Error(`list(${prefix}): ${error.message}`);
    if (!data?.length) break;

    for (const item of data) {
      if (!item?.name || item.name === '.emptyFolderPlaceholder') continue;
      const full = prefix ? `${prefix}/${item.name}` : item.name;
      const hasMeta = Boolean(item.metadata && (item.metadata.size || item.metadata.mimetype));
      const looksLikeFile = hasMeta || /\.[a-z0-9]{2,5}$/i.test(item.name);

      if (!looksLikeFile) {
        files.push(...(await listPrefix(full)));
        continue;
      }

      files.push({
        path: full,
        contentType: item.metadata?.mimetype || guessType(item.name),
      });
    }

    if (data.length < limit) break;
    offset += limit;
  }

  return files;
}

async function listAll() {
  const map = new Map();
  for (const p of ['', 'telegram', 'bill_uploads', 'power-automate']) {
    for (const f of await listPrefix(p)) map.set(f.path, f);
  }
  return [...map.values()];
}

async function s3Exists(key) {
  try {
    await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }));
    return true;
  } catch {
    return false;
  }
}

/** Download only if the object really exists; return null if not. */
async function downloadIfExists(path) {
  const { data, error } = await supabase.storage.from(SOURCE_BUCKET).download(path);
  if (!error && data) return Buffer.from(await data.arrayBuffer());

  const signed = await supabase.storage.from(SOURCE_BUCKET).createSignedUrl(path, 60);
  if (!signed.error && signed.data?.signedUrl) {
    const res = await fetch(signed.data.signedUrl);
    if (res.ok) return Buffer.from(await res.arrayBuffer());
  }

  return null;
}

async function main() {
  console.log(`[push] Supabase "${SOURCE_BUCKET}" → s3://${BUCKET}/`);

  await s3.send(new HeadBucketCommand({ Bucket: BUCKET }));

  const files = await listAll();
  console.log(`[push] candidates: ${files.length}`);

  let uploaded = 0;
  let already = 0;
  let skipped = 0;

  for (const file of files) {
    if (await s3Exists(file.path)) {
      already += 1;
      continue;
    }

    const body = await downloadIfExists(file.path);
    if (!body) {
      // Listed name but no file body — skip quietly; we only push real files
      skipped += 1;
      continue;
    }

    await s3.send(
      new PutObjectCommand({
        Bucket: BUCKET,
        Key: file.path,
        Body: body,
        ContentType: file.contentType,
      })
    );
    uploaded += 1;
    console.log(`[push] ${file.path}`);
  }

  console.log(
    `[push] DONE uploaded=${uploaded} already_on_s3=${already} skipped_no_file=${skipped} → s3://${BUCKET}/`
  );
}

main().catch((err) => {
  console.error('[push] fatal:', err.message || err);
  process.exit(1);
});
