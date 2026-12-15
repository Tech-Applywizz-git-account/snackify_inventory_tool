/**
 * Migrate Supabase Storage bucket "bills" → AWS S3 bucket "snackify-bills".
 *
 * Does NOT read backend/.env. Pass credentials via environment or CLI flags.
 *
 * Required env:
 *   SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY
 *   AWS_ACCESS_KEY_ID
 *   AWS_SECRET_ACCESS_KEY
 *   AWS_REGION              (default ap-south-1)
 *   BILLS_S3_BUCKET        (default snackify-bills)
 *
 * Optional:
 *   DRY_RUN=1              list only, no upload
 *   CREATE_BUCKET=1        create S3 bucket if missing
 *
 * Example (PowerShell — set vars yourself, do not load .env in this script):
 *   $env:SUPABASE_URL="..."
 *   $env:SUPABASE_SERVICE_ROLE_KEY="..."
 *   $env:AWS_ACCESS_KEY_ID="..."
 *   $env:AWS_SECRET_ACCESS_KEY="..."
 *   $env:AWS_REGION="ap-south-1"
 *   $env:CREATE_BUCKET="1"
 *   node aws/scripts/migrate-bills-to-s3.mjs
 */
import { createClient } from '../../backend/node_modules/@supabase/supabase-js/dist/index.mjs';
import {
  CreateBucketCommand,
  HeadBucketCommand,
  PutObjectCommand,
  PutBucketCorsCommand,
  S3Client,
} from '../../backend/node_modules/@aws-sdk/client-s3/dist-es/index.js';

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
const AWS_REGION = process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'ap-south-1';
const BUCKET = (process.env.BILLS_S3_BUCKET || 'snackify-bills').replace(/\/$/, '');
const DRY_RUN = process.env.DRY_RUN === '1';
const CREATE_BUCKET = process.env.CREATE_BUCKET === '1';
const SOURCE_BUCKET = 'bills';

function requireEnv(name, value) {
  if (!value) {
    console.error(`Missing ${name}. Set it in the environment (this script does not read .env files).`);
    process.exit(1);
  }
}

requireEnv('SUPABASE_URL', SUPABASE_URL);
requireEnv('SUPABASE_SERVICE_ROLE_KEY or SUPABASE_ANON_KEY', SUPABASE_KEY);
requireEnv('AWS_ACCESS_KEY_ID', process.env.AWS_ACCESS_KEY_ID);
requireEnv('AWS_SECRET_ACCESS_KEY', process.env.AWS_SECRET_ACCESS_KEY);

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const s3 = new S3Client({ region: AWS_REGION });

async function ensureBucket() {
  try {
    await s3.send(new HeadBucketCommand({ Bucket: BUCKET }));
    console.log(`[s3] bucket exists: ${BUCKET}`);
    return;
  } catch (err) {
    if (!CREATE_BUCKET) {
      console.error(`[s3] bucket "${BUCKET}" missing. Create it in AWS or re-run with CREATE_BUCKET=1`);
      throw err;
    }
  }

  const input = { Bucket: BUCKET };
  // ap-south-1 requires LocationConstraint; us-east-1 must omit it
  if (AWS_REGION !== 'us-east-1') {
    input.CreateBucketConfiguration = { LocationConstraint: AWS_REGION };
  }
  await s3.send(new CreateBucketCommand(input));
  console.log(`[s3] created bucket: ${BUCKET}`);

  try {
    await s3.send(
      new PutBucketCorsCommand({
        Bucket: BUCKET,
        CORSConfiguration: {
          CORSRules: [
            {
              AllowedHeaders: ['*'],
              AllowedMethods: ['GET', 'PUT', 'HEAD'],
              AllowedOrigins: ['*'],
              ExposeHeaders: ['ETag'],
              MaxAgeSeconds: 3000,
            },
          ],
        },
      })
    );
  } catch (err) {
    console.warn('[s3] CORS skip:', err.message);
  }
}

async function listAllFiles(prefix = '') {
  const out = [];
  let offset = 0;
  const limit = 100;

  // Prefer recursive listing via folder walk
  async function walk(pathPrefix) {
    for (;;) {
      const { data, error } = await supabase.storage.from(SOURCE_BUCKET).list(pathPrefix, {
        limit,
        offset,
        sortBy: { column: 'name', order: 'asc' },
      });
      if (error) throw error;
      if (!data?.length) break;

      for (const item of data) {
        const full = pathPrefix ? `${pathPrefix}/${item.name}` : item.name;
        // folders often have id null / metadata null
        const isFolder = item.id === null && (!item.metadata || item.metadata === null);
        if (isFolder || (!item.metadata?.mimetype && !item.metadata?.size && item.id === null)) {
          // Heuristic: if list of children works and name has no extension-like file meta
          const childPrefix = full;
          const { data: kids, error: kidErr } = await supabase.storage
            .from(SOURCE_BUCKET)
            .list(childPrefix, { limit: 1 });
          if (!kidErr && kids) {
            await walk(childPrefix);
            continue;
          }
        }
        // Treat as file when it has metadata or looks like a file
        if (item.metadata || /\.[a-z0-9]+$/i.test(item.name)) {
          out.push({
            path: full,
            size: item.metadata?.size ?? null,
            contentType: item.metadata?.mimetype || guessType(item.name),
          });
        } else {
          // might still be a folder
          await walk(full);
        }
      }

      if (data.length < limit) break;
      offset += limit;
    }
    offset = 0;
  }

  // Top-level known prefixes + root
  const roots = ['', 'telegram', 'bill_uploads', 'power-automate'];
  const seen = new Set();
  for (const root of roots) {
    if (seen.has(root)) continue;
    seen.add(root);
    await walk(root);
  }

  // Dedupe by path
  const map = new Map();
  for (const f of out) map.set(f.path, f);
  return [...map.values()];
}

function guessType(name) {
  const lower = name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'application/octet-stream';
}

async function downloadFile(path) {
  const { data, error } = await supabase.storage.from(SOURCE_BUCKET).download(path);
  if (error) throw error;
  const ab = await data.arrayBuffer();
  return Buffer.from(ab);
}

async function uploadToS3(key, body, contentType) {
  await s3.send(
    new PutObjectCommand({
      Bucket: BUCKET,
      Key: key,
      Body: body,
      ContentType: contentType || 'application/octet-stream',
    })
  );
}

async function main() {
  console.log(`[migrate] Supabase bucket "${SOURCE_BUCKET}" → s3://${BUCKET}/ (region=${AWS_REGION})`);
  if (DRY_RUN) console.log('[migrate] DRY_RUN=1 — no uploads');

  await ensureBucket();

  console.log('[migrate] listing files…');
  const files = await listAllFiles();
  console.log(`[migrate] found ${files.length} objects`);

  let ok = 0;
  let fail = 0;
  for (const file of files) {
    const key = file.path; // keep telegram/…, bill_uploads/…, power-automate/…
    try {
      if (DRY_RUN) {
        console.log(`[dry-run] ${key} (${file.contentType || '?'})`);
        ok += 1;
        continue;
      }
      const body = await downloadFile(file.path);
      await uploadToS3(key, body, file.contentType);
      ok += 1;
      if (ok % 10 === 0 || ok === files.length) {
        console.log(`[migrate] uploaded ${ok}/${files.length}`);
      }
    } catch (err) {
      fail += 1;
      console.error(`[migrate] FAIL ${key}:`, err.message || err);
    }
  }

  console.log(`[migrate] DONE. ok=${ok} fail=${fail} bucket=s3://${BUCKET}/`);
  if (fail) process.exit(1);
}

main().catch((err) => {
  console.error('[migrate] fatal:', err.message || err);
  process.exit(1);
});
