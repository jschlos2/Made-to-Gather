import { editorFields, fieldError, missingPublicationFields, PublishingError, validateDetails, validateGuest, validateSettings } from './publishing-fields.js';

export { PublishingError };
const hostFields = 'id, slug, version, draft_title, draft_details, draft_rsvp_open, published_revision_id, draft_editor, draft_artwork_id, draft_artwork_alt, has_published';
const hostSelect = `
  SELECT e.*, r.rsvp_open AS live_rsvp_open, r.title AS live_title, r.editor AS live_editor, r.artwork_id AS live_artwork_id,
    CASE WHEN r.id IS NOT NULL AND (
      e.draft_title != r.title OR e.draft_details != r.details OR e.draft_rsvp_open != r.rsvp_open
      OR e.draft_editor != r.editor OR e.draft_artwork_id IS NOT r.artwork_id
      OR e.draft_artwork_alt != r.artwork_alt
    ) THEN 1 ELSE 0 END AS draft_changed
  FROM publishing_events e
  LEFT JOIN publishing_revisions r ON r.event_id = e.id AND r.id = e.published_revision_id
`;

export function publishingDb(env) {
  if (!env.PUBLISHING_DB?.prepare) {
    throw new PublishingError(503, 'Publishing is temporarily unavailable.');
  }
  return env.PUBLISHING_DB;
}

export async function createEvent(db, ownerId) {
  const id = crypto.randomUUID();
  const slug = id;
  await db.prepare("INSERT INTO publishing_events (id, slug, owner_id, updated_at) VALUES (?, ?, ?, datetime('now'))")
    .bind(id, slug, ownerId).run();
  return { id, slug, version: 1 };
}

export async function getOwnedEvent(db, id, ownerId) {
  const event = await db.prepare(`
    ${hostSelect} WHERE e.id = ? AND e.owner_id = ?
  `).bind(id, ownerId).first();
  if (!event) throw new PublishingError(404, 'Event not found.');
  const { owner_id, ...ownedEvent } = event;
  return ownedEvent;
}

export async function listOwnedEvents(db, ownerId) {
  const { results } = await db.prepare(`
    ${hostSelect} WHERE e.owner_id = ? ORDER BY e.updated_at DESC, e.id
  `).bind(ownerId).all();
  return results;
}

export function checkVersion(event, expectedVersion) {
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion !== event.version) {
    throw new PublishingError(409, 'This event was updated elsewhere.');
  }
}

function requireChangedEvent(event) {
  if (!event) {
    throw new PublishingError(409, 'This event was updated elsewhere.');
  }
  return event;
}

export async function changeOwnedEvent(db, id, ownerId, action, input) {
  const event = await getOwnedEvent(db, id, ownerId);
  checkVersion(event, input.version);
  const editor = editorFields(event.draft_editor);
  if (action === 'details' || action === 'invitation') {
    const { title, details, ...fields } = validateDetails(input);
    const content = JSON.stringify({ ...editor, ...fields });
    if (action === 'invitation') {
      return updateDraft(db, id, ownerId, event.version,
        'draft_title = ?, draft_details = ?, draft_editor = ?, draft_artwork_id = ?, draft_artwork_alt = ?',
        [title, details, content, input.artworkId, input.alt]);
    }
    return updateDraft(db, id, ownerId, event.version, 'draft_title = ?, draft_details = ?, draft_editor = ?', [title, details, content]);
  }
  if (action === 'rsvp') {
    const content = JSON.stringify({ ...editor, rsvp: validateSettings(input) });
    return updateDraft(db, id, ownerId, event.version, 'draft_editor = ?, draft_rsvp_open = ?', [content, Number(input.rsvpOpen === 'on')]);
  }
  if (action === 'artwork') {
    return updateDraft(db, id, ownerId, event.version, 'draft_artwork_id = ?, draft_artwork_alt = ?', [input.artworkId, input.alt]);
  }
  if (action === 'publish') {
    const errors = missingPublicationFields(event);
    if (Object.keys(errors).length) throw fieldError(errors);
    if (input.confirm !== 'on') throw fieldError({ confirm: 'Confirm what guests can see before publishing.' });
    const revisionId = crypto.randomUUID();
    const [, update] = await db.batch([
      db.prepare(`
        INSERT INTO publishing_revisions (id, event_id, title, details, rsvp_open, editor, artwork_id, artwork_alt)
        SELECT ?, id, draft_title, draft_details, draft_rsvp_open, draft_editor, draft_artwork_id, draft_artwork_alt
        FROM publishing_events WHERE id = ? AND owner_id = ? AND version = ?
      `).bind(revisionId, id, ownerId, event.version),
      db.prepare(`
        UPDATE publishing_events SET published_revision_id = ?, has_published = 1, version = version + 1, updated_at = datetime('now')
        WHERE id = ? AND owner_id = ? AND version = ?
        RETURNING ${hostFields}
      `).bind(revisionId, id, ownerId, event.version),
    ]);
    return requireChangedEvent(update.results[0]);
  }
  if (action === 'unpublish') {
    if (input.confirm !== 'on') throw fieldError({ confirm: 'Confirm before taking the invitation offline.' });
    return requireChangedEvent(await db.prepare(`
      UPDATE publishing_events SET published_revision_id = NULL, version = version + 1, updated_at = datetime('now')
      WHERE id = ? AND owner_id = ? AND version = ?
      RETURNING ${hostFields}
    `).bind(id, ownerId, event.version).first());
  }
  throw new PublishingError(404, 'Action not found.');
}

async function updateDraft(db, id, ownerId, version, assignments, values) {
  return requireChangedEvent(await db.prepare(`
    UPDATE publishing_events SET ${assignments}, version = version + 1, updated_at = datetime('now')
    WHERE id = ? AND owner_id = ? AND version = ?
    RETURNING ${hostFields}
  `).bind(...values, id, ownerId, version).first());
}

export function getPublishedEvent(db, slug) {
  return db.prepare(`
    SELECT e.slug, r.id AS revision_id, r.title, r.details, r.rsvp_open, r.editor, r.artwork_id, r.artwork_alt
    FROM publishing_events e
    JOIN publishing_revisions r ON r.event_id = e.id AND r.id = e.published_revision_id
    WHERE e.slug = ?
  `).bind(slug).first();
}

export async function submitRsvp(db, slug, input) {
  if (!isUuid(input.submissionId) || !isUuid(input.revisionId) ||
      !['yes', 'no'].includes(input.attendance)) {
    throw new PublishingError(400, 'Invalid RSVP.');
  }
  const { submissionId, revisionId, attendance } = input;
  const published = await getPublishedEvent(db, slug);
  if (!published) throw new PublishingError(404, 'Invitation not found.');
  if (!published.rsvp_open || published.revision_id !== revisionId) {
    throw new PublishingError(409, 'RSVP is unavailable for this revision. Reload the invitation.');
  }
  const details = JSON.stringify(validateGuest(input, editorFields(published.editor)));
  const insert = db.prepare(`
    INSERT INTO publishing_rsvps (event_id, revision_id, submission_id, attendance, response_details)
    SELECT e.id, r.id, ?, ?, ?
    FROM publishing_events e
    JOIN publishing_revisions r ON r.event_id = e.id AND r.id = e.published_revision_id
    WHERE e.slug = ? AND r.id = ? AND r.rsvp_open = 1
    ON CONFLICT (event_id, submission_id) DO NOTHING
  `).bind(submissionId, attendance, details, slug, revisionId);
  const lookup = db.prepare(`
    SELECT r.id AS revision_id, r.rsvp_open, s.revision_id AS saved_revision, s.attendance, s.response_details
    FROM publishing_events e
    JOIN publishing_revisions r ON r.event_id = e.id AND r.id = e.published_revision_id
    LEFT JOIN publishing_rsvps s ON s.event_id = e.id AND s.submission_id = ?
    WHERE e.slug = ?
  `).bind(submissionId, slug);
  const [result, current] = await db.batch([insert, lookup]);
  if (result.meta.changes === 1) return { duplicate: false };
  const state = current.results[0];
  if (!state) throw new PublishingError(404, 'Invitation not found.');
  if (!state.rsvp_open || state.revision_id !== revisionId) {
    throw new PublishingError(409, 'RSVP is unavailable for this revision. Reload the invitation.');
  }
  if (state.saved_revision === revisionId && state.attendance === attendance && state.response_details === details) return { duplicate: true };
  throw new PublishingError(409, 'This RSVP submission ID was already used.');
}

export function isUuid(value) {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
}
