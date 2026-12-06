import { serveArtwork } from '../lib/publishing-artwork.js';
import { formInput, json, redirect, runPublishingRoute, wantsJson } from '../lib/publishing-http.js';
import { getPublishedEvent, isUuid, publishingDb, PublishingError, submitRsvp } from '../lib/publishing-store.js';
import { invitationScreen, publicPath, rsvpConfirmation } from '../lib/publishing-view.js';

const artworkUrl = (event) => event.artwork_id && `${publicPath(event)}artwork/${event.revision_id}/${event.artwork_id}`;

export function onRequest(context) {
  return runPublishingRoute(context, async () => {
    const { request, env } = context;
    const path = new URL(request.url).pathname;
    const match = path.match(/^\/invitations\/((?:proof-)?([^/]+))(?:\/(rsvp|artwork\/([^/]+)\/([^/]+)))?\/?$/);
    if (!match || !isUuid(match[2])) throw new PublishingError(404, 'Invitation not found.');
    const [, slug, , action, artworkRevision, artworkId] = match;
    const db = publishingDb(env);
    if (action === 'rsvp' && request.method === 'POST') {
      const input = await formInput(request);
      try {
        const result = await submitRsvp(db, slug, input);
        return wantsJson(request) ? json(result, result.duplicate ? 200 : 201) : rsvpConfirmation(slug);
      } catch (error) {
        if (wantsJson(request) || !(error instanceof PublishingError) || error.status !== 422) throw error;
        const event = await getPublishedEvent(db, slug);
        if (!event) throw new PublishingError(404, 'Invitation not found.');
        if (event.revision_id !== input.revisionId || !event.rsvp_open) {
          throw new PublishingError(409, 'RSVP is unavailable for this revision. Reload the invitation.');
        }
        return invitationScreen(event, artworkUrl(event), input, error);
      }
    }
    if (request.method !== 'GET' || action === 'rsvp') {
      throw new PublishingError(405, 'Method not allowed.');
    }
    const event = await getPublishedEvent(db, slug);
    if (!event || (action && (
      !isUuid(artworkId) || !isUuid(artworkRevision) ||
      artworkId !== event.artwork_id || artworkRevision !== event.revision_id
    ))) {
      throw new PublishingError(404, 'Invitation not found.');
    }
    if (action) return serveArtwork(env, artworkId);
    if (!path.endsWith('/')) return redirect(`${path}/`);
    return invitationScreen(event, artworkUrl(event));
  });
}
