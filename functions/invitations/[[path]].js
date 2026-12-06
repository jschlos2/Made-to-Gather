import { formInput, json, redirect, runPublishingRoute, wantsJson } from '../lib/publishing-http.js';
import { getPublishedEvent, isUuid, publishingDb, PublishingError, submitRsvp } from '../lib/publishing-store.js';
import { invitationScreen, proofArtwork, rsvpConfirmation } from '../lib/publishing-view.js';

export function onRequest(context) {
  return runPublishingRoute(context, async () => {
    const { request, env } = context;
    const path = new URL(request.url).pathname;
    const match = path.match(/^\/invitations\/(proof-([^/]+))(?:\/(rsvp|artwork\/([^/]+)\.svg))?\/?$/);
    if (!match || !isUuid(match[2])) throw new PublishingError(404, 'Invitation not found.');
    const [, slug, , action, artworkRevision] = match;
    const db = publishingDb(env);
    if (action === 'rsvp' && request.method === 'POST') {
      const result = await submitRsvp(db, slug, await formInput(request));
      return wantsJson(request) ? json(result, result.duplicate ? 200 : 201) : rsvpConfirmation();
    }
    if (request.method !== 'GET' || action === 'rsvp') {
      throw new PublishingError(405, 'Method not allowed.');
    }
    const event = await getPublishedEvent(db, slug);
    if (!event || (action && artworkRevision !== event.revision_id)) {
      throw new PublishingError(404, 'Invitation not found.');
    }
    if (action) return proofArtwork();
    if (!path.endsWith('/')) return redirect(`${path}/`);
    return invitationScreen({
      title: event.title,
      details: event.details,
      artworkUrl: `/invitations/${slug}/artwork/${event.revision_id}.svg`,
      revisionId: event.revision_id,
      rsvpOpen: event.rsvp_open === 1,
    });
  });
}
