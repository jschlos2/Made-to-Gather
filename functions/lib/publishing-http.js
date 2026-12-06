import { PublishingError } from './publishing-store.js';

const headers = {
  'Cache-Control': 'private, no-store',
  'Content-Security-Policy': "default-src 'none'; style-src 'self'; font-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' blob:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
};

export function response(body, status = 200, type = 'text/plain; charset=utf-8', extra = {}) {
  return new Response(body, { status, headers: { ...headers, 'Content-Type': type, ...extra } });
}

export function json(data, status = 200) {
  return response(JSON.stringify(data), status, 'application/json; charset=utf-8');
}

export function redirect(location) {
  return response(null, 303, 'text/plain; charset=utf-8', { Location: location });
}

export const wantsJson = (request) => request.headers.get('Accept') === 'application/json';

export async function runPublishingRoute(context, handler) {
  try {
    if (context.env.PUBLISHING_PROOF_ENABLED !== 'true') {
      throw new PublishingError(404, 'Not found.');
    }
    return await handler();
  } catch (error) {
    const { status, message } = error instanceof PublishingError
      ? error
      : { status: 503, message: 'Publishing is temporarily unavailable.' };
    return wantsJson(context.request) ? json({ error: message, fields: error instanceof PublishingError ? error.fields : {} }, status) : response(message, status);
  }
}

export async function formInput(request, multipartLimit = 0) {
  const origin = request.headers.get('Origin');
  // The existing no-referrer policy can suppress Origin on a native form POST.
  const sameOriginForm = (!origin || origin === 'null') &&
    request.headers.get('Sec-Fetch-Site') === 'same-origin';
  if (origin !== new URL(request.url).origin && !sameOriginForm) {
    throw new PublishingError(403, 'Use the form on this site.');
  }
  const contentType = request.headers.get('Content-Type') ?? '';
  const type = contentType.split(';')[0];
  const multipart = multipartLimit && type === 'multipart/form-data';
  if (!multipart && type !== 'application/x-www-form-urlencoded') {
    throw new PublishingError(415, 'Use the event editor form.');
  }
  const limit = multipart ? multipartLimit : 8192;
  const reader = request.body?.getReader();
  const chunks = [];
  let size = 0;
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new PublishingError(413, 'The form is too large.');
      }
      chunks.push(value);
    }
  }
  const body = new Blob(chunks);
  if (multipart) {
    try {
      const form = await new Response(body, { headers: { 'Content-Type': contentType } }).formData();
      return Object.fromEntries(form);
    } catch {
      throw new PublishingError(400, 'The artwork upload could not be read.');
    }
  }
  return Object.fromEntries(new URLSearchParams(await body.text()));
}
