import { isLoopbackRequest } from '../../lib/access-auth.js';
import { artworkBucket, artworkLimit, sanitizeArtwork, serveArtwork, validateAlt } from '../../lib/publishing-artwork.js';
import { formInput, json, redirect, runPublishingRoute, wantsJson } from '../../lib/publishing-http.js';
import { changeOwnedEvent, checkVersion, createEvent, getOwnedEvent, isUuid, listOwnedEvents, publishingDb, PublishingError } from '../../lib/publishing-store.js';
import { validateDetails, editorFields, fieldError } from '../../lib/publishing-fields.js';
import { dashboard, editorScreen } from '../../lib/publishing-view.js';

const notices = { saved: 'Draft saved.', published: 'Invitation published.', offline: 'Invitation taken offline.' };
const sections = new Set(['invitation', 'rsvp', 'preview', 'publish']);
const alias = { details: 'invitation', artwork: 'invitation' };
const draftActions = new Set(['invitation', 'rsvp', 'details', 'artwork']);

function ownerIdentity({ data, request, env }) {
  const { iss, sub } = data.access ?? {};
  if (typeof iss === 'string' && typeof sub === 'string' && sub.trim()) {
    return JSON.stringify([iss, sub]);
  }
  if (isLoopbackRequest(request) && env.HOST_AUTH_DISABLED === 'true' && env.PUBLISHING_LOCAL_OWNER) {
    return env.PUBLISHING_LOCAL_OWNER;
  }
  throw new PublishingError(403, 'A signed-in host is required.');
}

async function saveWithArtwork(env, db, event, ownerId, action, input) {
  checkVersion(event, input.version);
  if (action === 'invitation') validateDetails(input);
  const change = (artworkId, alt) => changeOwnedEvent(
    db, event.id, ownerId, action, { ...input, alt, artworkId },
  );

  if (input.removeArtwork === 'on') return change(null, '');
  if (!input.image?.size) {
    const alt = event.draft_artwork_id ? validateAlt(input.alt) : '';
    return change(event.draft_artwork_id, alt);
  }
  if (input.altReviewed !== 'on') {
    throw fieldError({ altReviewed: 'Review the image description for this artwork.' });
  }
  const alt = validateAlt(input.alt);
  const image = await sanitizeArtwork(input.image);
  const bucket = artworkBucket(env);
  const artworkId = crypto.randomUUID();
  await bucket.put(artworkId, image.stream(), { httpMetadata: { contentType: 'image/png' } });
  try {
    return await change(artworkId, alt);
  } catch (error) {
    // A stale write is known not to reference this object. Leave uncertain writes for a later sweep.
    if (error instanceof PublishingError && error.status === 409) {
      await bucket.delete(artworkId).catch(() => {});
    }
    throw error;
  }
}

function savedFields(event) {
  const { rsvp, ...details } = editorFields(event.draft_editor);
  return {
    ...details, ...rsvp, title: event.draft_title, details: event.draft_details,
    rsvpOpen: Boolean(event.draft_rsvp_open), alt: event.draft_artwork_alt,
  };
}

export function onRequest(context) {
  return runPublishingRoute(context, async () => {
    const { request, env } = context;
    const ownerId = ownerIdentity(context);
    const db = publishingDb(env);
    const url = new URL(request.url);
    const match = url.pathname.match(/^\/host\/publishing(?:\/([^/]+)(?:\/([^/]+)(?:\/([^/]+))?)?)?\/?$/);
    if (!match) throw new PublishingError(404, 'Page not found.');
    const [, id, step, artworkId] = match;
    const api = wantsJson(request);
    if (!id && request.method === 'GET') {
      const events = await listOwnedEvents(db, ownerId);
      return api ? json(events.map(({ owner_id, ...event }) => event)) : dashboard(events);
    }
    if (!id && request.method === 'POST') {
      await formInput(request);
      const event = await createEvent(db, ownerId);
      return api ? json(event, 201) : redirect(`/host/publishing/${event.id}/invitation`);
    }
    if (!isUuid(id)) throw new PublishingError(404, 'Event not found.');
    const event = await getOwnedEvent(db, id, ownerId);
    const base = `/host/publishing/${id}`;
    const options = { origin: url.origin, mode: url.searchParams.get('view') === 'mobile' ? 'mobile' : 'desktop' };
    if (request.method === 'GET') {
      if (artworkId) {
        if (step !== 'artwork' || !isUuid(artworkId) || artworkId !== event.draft_artwork_id) {
          throw new PublishingError(404, 'Artwork not found.');
        }
        return serveArtwork(env, artworkId);
      }
      if (step === 'thumbnail') {
        const thumbnail = event.published_revision_id ? event.live_artwork_id : event.draft_artwork_id;
        if (!thumbnail) throw new PublishingError(404, 'Artwork not found.');
        return serveArtwork(env, thumbnail);
      }
      if (!step) return api ? json(event) : redirect(`${base}/invitation`);
      if (step === 'details') return redirect(`${base}/invitation#event-details`);
      if (step === 'artwork') return redirect(`${base}/invitation#invitation-artwork`);
      if (!sections.has(step)) throw new PublishingError(404, 'Page not found.');
      const notice = notices[url.searchParams.get('notice')];
      return editorScreen(event, step, { ...options, notice: typeof notice === 'string' ? notice : undefined });
    }
    if (request.method !== 'POST' || artworkId) throw new PublishingError(405, 'Method not allowed.');
    const input = await formInput(request, ['invitation', 'artwork'].includes(step) ? artworkLimit + 16384 : 0);
    input.version = Number(input.version);
    try {
      if (step === 'publish') {
        checkVersion(event, input.version);
        if (event.draft_artwork_id && !await artworkBucket(env).head(event.draft_artwork_id)) {
          throw new PublishingError(422, 'The saved artwork is unavailable. Replace it before publishing.');
        }
      }
      const saved = ['invitation', 'artwork'].includes(step)
        ? await saveWithArtwork(env, db, event, ownerId, step, input)
        : await changeOwnedEvent(db, id, ownerId, step, input);
      if (api) return json(saved);
      if (step === 'publish' || step === 'unpublish') {
        return redirect(`${base}/publish?notice=${step === 'publish' ? 'published' : 'offline'}`);
      }
      return redirect(`${base}/${alias[step] ?? step}?notice=saved`);
    } catch (error) {
      if (!(error instanceof PublishingError) || ![409, 422].includes(error.status)) throw error;
      if (api && error.status === 409 && draftActions.has(step)) {
        const latest = await getOwnedEvent(db, id, ownerId);
        return json({ error: error.message, latest: {
          version: latest.version, fields: savedFields(latest),
          artworkUrl: latest.draft_artwork_id && `${base}/artwork/${latest.draft_artwork_id}`,
        } }, 409);
      }
      if (api) throw error;
      const recoveryEvent = error.status === 409 ? { ...event, version: input.version } : event;
      return editorScreen(recoveryEvent, step === 'unpublish' ? 'publish' : alias[step] ?? step, {
        ...options, error, values: input, action: step,
      });
    }
  });
}
