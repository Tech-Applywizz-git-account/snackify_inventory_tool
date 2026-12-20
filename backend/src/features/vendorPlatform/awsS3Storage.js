import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

const MAX_OBJECT_BYTES = 10 * 1024 * 1024;

function assertSafeObjectKey(rawPath) {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    throw new Error('Invalid private storage object path.');
  }
  const normalized = rawPath.replace(/^\/+/, '');
  if (
    !normalized ||
    normalized.includes('..') ||
    normalized.includes('\\') ||
    [...normalized].some((ch) => ch.charCodeAt(0) < 32)
  ) {
    throw new Error('Invalid private storage object path.');
  }
  return normalized;
}

async function bodyToBuffer(body) {
  if (!body) throw new Error('Private object body is empty.');
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof Uint8Array) return Buffer.from(body);
  if (typeof body.transformToByteArray === 'function') {
    return Buffer.from(await body.transformToByteArray());
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of body) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_OBJECT_BYTES) throw new Error('Private object exceeds maximum size.');
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

export function createAwsVendorStorage({
  bucket = process.env.BILLS_S3_BUCKET || '',
  region = process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'ap-south-1',
  prefix = '',
  client,
} = {}) {
  let s3Client = client;
  function getClient() {
    if (!bucket) {
      throw new Error('Private S3 bucket (BILLS_S3_BUCKET) is not configured.');
    }
    if (!s3Client) {
      s3Client = new S3Client({ region });
    }
    return s3Client;
  }

  function fullKey(objectPath) {
    const safe = assertSafeObjectKey(objectPath);
    const cleanPrefix = String(prefix || '').replace(/^\/+|\/+$/g, '');
    return cleanPrefix ? `${cleanPrefix}/${safe}` : safe;
  }

  return {
    configured() {
      return Boolean(bucket);
    },
    async upload(objectPath, bytes, contentType) {
      const s3 = getClient();
      const Key = fullKey(objectPath);
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key,
          Body: bytes,
          ContentType: contentType || 'application/octet-stream',
          CacheControl: 'no-store',
        })
      );
      return { path: Key };
    },
    async download(objectPath) {
      const s3 = getClient();
      const Key = fullKey(objectPath);
      const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key }));
      return bodyToBuffer(res.Body);
    },
    async remove(objectPath) {
      const s3 = getClient();
      const Key = fullKey(objectPath);
      try {
        await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key }));
      } catch (err) {
        if (err?.name !== 'NoSuchKey' && err?.Code !== 'NoSuchKey') {
          throw err;
        }
      }
    },
  };
}
