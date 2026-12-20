import { createHash } from 'node:crypto';
import { vendorError } from './service.js';
export async function normalizeCheckinPhoto(file) {
  const invalid = () =>
    vendorError(400, 'INVALID_PHOTO', 'Capture a new JPEG or PNG camera photo, at most 5 MB.');
  if (
    !Buffer.isBuffer(file?.buffer) ||
    !file.buffer.length ||
    file.buffer.length > 5242880 ||
    !['image/jpeg', 'image/png'].includes(file.mimetype)
  )
    throw invalid();
  try {
    const { default: sharp } = await import('sharp');
    const options = { limitInputPixels: 16000000, failOn: 'warning', animated: false };
    const meta = await sharp(file.buffer, options).metadata();
    if (
      meta.pages > 1 ||
      !meta.width ||
      !meta.height ||
      { jpeg: 'image/jpeg', png: 'image/png' }[meta.format] !== file.mimetype
    )
      throw invalid();
    // Re-encoding without withMetadata strips EXIF/location and other source metadata.
    const { data, info } = await sharp(file.buffer, options)
      .rotate()
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#fff' })
      .jpeg({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    if (data.length > 5242880) throw invalid();
    return {
      buffer: data,
      width: info.width,
      height: info.height,
      fingerprint: createHash('sha256').update(data).digest('hex'),
    };
  } catch {
    throw invalid();
  }
}
