import { fieldError } from './publishing-fields.js';
import { PublishingError } from './publishing-store.js';
import { response } from './publishing-http.js';

export const artworkLimit = 6 * 1024 * 1024;
const signature = [137, 80, 78, 71, 13, 10, 26, 10];

export function artworkBucket(env) {
  if (!env.PUBLISHING_ARTWORK) throw new PublishingError(503, 'Artwork storage is temporarily unavailable.');
  return env.PUBLISHING_ARTWORK;
}

export async function sanitizeArtwork(file) {
  const invalid = () => fieldError({ image: 'Choose a valid PNG, JPEG, or WebP image up to 6 MB.' });
  if (!file?.size || file.size > artworkLimit || file.type !== 'image/png') throw invalid();
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length < 45 || !signature.every((byte, i) => bytes[i] === byte)) throw invalid();
  const view = new DataView(bytes.buffer);
  const parts = [bytes.subarray(0, 8)];
  let hasData = false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = view.getUint32(offset);
    const end = offset + length + 12;
    if (end > bytes.length) throw invalid();
    const kind = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (offset === 8) {
      if (kind !== 'IHDR' || length !== 13) throw invalid();
      const width = view.getUint32(offset + 8);
      const height = view.getUint32(offset + 12);
      if (!width || !height || width > 2400 || height > 2400) throw invalid();
    } else if (kind === 'IHDR' || kind === 'acTL' || kind === 'fcTL' || kind === 'fdAT') throw invalid();
    if (kind === 'IDAT') hasData = true;
    if (['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND'].includes(kind)) {
      parts.push(bytes.subarray(offset, end));
    } else if (/^[A-Z]/.test(kind)) {
      throw invalid();
    }
    if (kind === 'IEND') {
      if (!hasData || length !== 0 || end !== bytes.length) throw invalid();
      return new Blob(parts, { type: 'image/png' });
    }
    offset = end;
  }
  throw invalid();
}

export function validateAlt(value) {
  const alt = String(value ?? '').trim();
  if (!alt || alt.length > 180) throw fieldError({ alt: 'Describe the key artwork in 1 to 180 characters.' });
  return alt;
}

export async function serveArtwork(env, id) {
  const object = await artworkBucket(env).get(id);
  if (!object) throw new PublishingError(404, 'Artwork not found.');
  return response(object.body, 200, 'image/png');
}
