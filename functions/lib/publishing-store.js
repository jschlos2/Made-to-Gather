const MAX_TITLE = 100;
const MAX_DETAILS = 1000;
const HOST_FIELDS = 'id, slug, version, draft_title, draft_details, draft_rsvp_open, published_revision_id';

export class PublishingError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function publishingDb(env) {
  if (!env.PUBLISHING_DB?.prepare) {
    throw new PublishingError(503, 'Publishing is temporarily unavailable.');
  }
  return env.PUBLISHING_DB;
}

export function parseDraft(input) {
  if (typeof input.title !== 'string' || input.title.length > MAX_TITLE ||
      typeof input.details !== 'string' || input.details.length > MAX_DETAILS ||
      typeof input.rsvpOpen !== 'boolean') {
    throw new PublishingError(400, 'Invalid draft fields.');
  }
  return { title: input.title.trim(), details: input.details.trim(), rsvpOpen: Number(input.rsvpOpen) };
}

export async function createEvent(db, ownerId) {
  const id = crypto.randomUUID();
  const slug = `proof-${id}`;
  await db.prepare('INSERT INTO publishing_events (id, slug, owner_id) VALUES (?, ?, ?)')
    .bind(id, slug, ownerId).run();
  return { id, slug, version: 1 };
}

export async function getOwnedEvent(db, id, ownerId) {
  const event = await db.prepare(`
    SELECT ${HOST_FIELDS}
    FROM publishing_events WHERE id = ? AND owner_id = ?
  `).bind(id, ownerId).first();
  if (!event) throw new PublishingError(404, 'Event not found.');
  return event;
}

function checkVersion(event, expectedVersion) {
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion !== event.version) {
    throw new PublishingError(409, 'This event changed. Reload before trying again.');
  }
}

function requireChangedEvent(event) {
  if (!event) {
    throw new PublishingError(409, 'This event changed. Reload before trying again.');
  }
  return event;
}

export async function changeOwnedEvent(db, id, ownerId, action, input) {
  const event = await getOwnedEvent(db, id, ownerId);
  checkVersion(event, input.version);
  if (action === 'save') {
    const draft = parseDraft(input);
    return requireChangedEvent(await db.prepare(`
      UPDATE publishing_events
      SET draft_title = ?, draft_details = ?, draft_rsvp_open = ?, version = version + 1
      WHERE id = ? AND owner_id = ? AND version = ?
      RETURNING ${HOST_FIELDS}
    `).bind(draft.title, draft.details, draft.rsvpOpen, id, ownerId, event.version).first());
  } else if (action === 'publish') {
    if (!event.draft_title || !event.draft_details) {
      throw new PublishingError(422, 'Add a title and event details before publishing.');
    }
    const revisionId = crypto.randomUUID();
    const [, update] = await db.batch([
      db.prepare(`
        INSERT INTO publishing_revisions (id, event_id, title, details, rsvp_open)
        SELECT ?, id, draft_title, draft_details, draft_rsvp_open
        FROM publishing_events WHERE id = ? AND owner_id = ? AND version = ?
      `).bind(revisionId, id, ownerId, event.version),
      db.prepare(`
        UPDATE publishing_events SET published_revision_id = ?, version = version + 1
        WHERE id = ? AND owner_id = ? AND version = ?
        RETURNING ${HOST_FIELDS}
      `).bind(revisionId, id, ownerId, event.version),
    ]);
    return requireChangedEvent(update.results[0]);
  } else if (action === 'unpublish') {
    return requireChangedEvent(await db.prepare(`
      UPDATE publishing_events SET published_revision_id = NULL, version = version + 1
      WHERE id = ? AND owner_id = ? AND version = ?
      RETURNING ${HOST_FIELDS}
    `).bind(id, ownerId, event.version).first());
  } else {
    throw new PublishingError(404, 'Action not found.');
  }
}

export function getPublishedEvent(db, slug) {
  return db.prepare(`
    SELECT e.slug, r.id AS revision_id, r.title, r.details, r.rsvp_open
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
  const insert = db.prepare(`
    INSERT INTO publishing_rsvps (event_id, revision_id, submission_id, attendance)
    SELECT e.id, r.id, ?, ?
    FROM publishing_events e
    JOIN publishing_revisions r ON r.event_id = e.id AND r.id = e.published_revision_id
    WHERE e.slug = ? AND r.id = ? AND r.rsvp_open = 1
    ON CONFLICT (event_id, submission_id) DO NOTHING
  `).bind(submissionId, attendance, slug, revisionId);
  const lookup = db.prepare(`
    SELECT r.id AS revision_id, r.rsvp_open, s.revision_id AS saved_revision, s.attendance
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
  if (state.saved_revision === revisionId && state.attendance === attendance) return { duplicate: true };
  throw new PublishingError(409, 'This RSVP submission ID was already used.');
}

export function isUuid(value) {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
}
