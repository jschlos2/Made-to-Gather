import { isLoopbackRequest } from '../../lib/access-auth.js';
import { formInput, json, redirect, runPublishingRoute, wantsJson } from '../../lib/publishing-http.js';
import { changeOwnedEvent, createEvent, getOwnedEvent, isUuid, publishingDb, PublishingError } from '../../lib/publishing-store.js';
import { createScreen, hostScreen, invitationScreen, proofArtwork } from '../../lib/publishing-view.js';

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

export function onRequest(context) {
  return runPublishingRoute(context, async () => {
    const { request, env } = context;
    const ownerId = ownerIdentity(context);
    const db = publishingDb(env);
    const path = new URL(request.url).pathname;
    const match = path.match(/^\/host\/publishing(?:\/([^/]+)(?:\/([^/]+))?)?\/?$/);
    if (!match) throw new PublishingError(404, 'Page not found.');
    const [, id, action] = match;
    if (!id && request.method === 'GET') return createScreen();
    if (!id && request.method === 'POST') {
      await formInput(request);
      const event = await createEvent(db, ownerId);
      return wantsJson(request) ? json(event, 201) : redirect(`/host/publishing/${event.id}`);
    }
    if (!isUuid(id)) throw new PublishingError(404, 'Event not found.');
    if (request.method === 'GET') {
      const event = await getOwnedEvent(db, id, ownerId);
      if (!action) return wantsJson(request) ? json(event) : hostScreen(event);
      if (action === 'artwork.svg') return proofArtwork();
      if (action === 'preview') return invitationScreen({
        title: event.draft_title,
        details: event.draft_details,
        artworkUrl: `/host/publishing/${id}/artwork.svg`,
        preview: true,
      });
      throw new PublishingError(404, 'Page not found.');
    }
    if (request.method !== 'POST') throw new PublishingError(405, 'Method not allowed.');
    const input = await formInput(request);
    const event = await changeOwnedEvent(db, id, ownerId, action, {
      version: Number(input.version),
      title: input.title,
      details: input.details,
      rsvpOpen: input.rsvpOpen === 'on',
    });
    return wantsJson(request) ? json(event) : redirect(`/host/publishing/${id}`);
  });
}
