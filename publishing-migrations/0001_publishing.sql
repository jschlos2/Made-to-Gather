CREATE TABLE publishing_events (
  id TEXT PRIMARY KEY NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  draft_title TEXT NOT NULL DEFAULT '',
  draft_details TEXT NOT NULL DEFAULT '',
  draft_rsvp_open INTEGER NOT NULL DEFAULT 0 CHECK (draft_rsvp_open IN (0, 1)),
  published_revision_id TEXT,
  FOREIGN KEY (id, published_revision_id) REFERENCES publishing_revisions(event_id, id)
);

CREATE TABLE publishing_revisions (
  id TEXT PRIMARY KEY NOT NULL,
  event_id TEXT NOT NULL REFERENCES publishing_events(id),
  title TEXT NOT NULL,
  details TEXT NOT NULL,
  rsvp_open INTEGER NOT NULL CHECK (rsvp_open IN (0, 1)),
  UNIQUE (event_id, id)
);

CREATE TRIGGER publishing_revision_immutable
BEFORE UPDATE ON publishing_revisions BEGIN
  SELECT RAISE(ABORT, 'Published revisions are immutable');
END;

CREATE TABLE publishing_rsvps (
  event_id TEXT NOT NULL,
  revision_id TEXT NOT NULL,
  submission_id TEXT NOT NULL,
  attendance TEXT NOT NULL CHECK (attendance IN ('yes', 'no')),
  PRIMARY KEY (event_id, submission_id),
  FOREIGN KEY (event_id, revision_id) REFERENCES publishing_revisions(event_id, id)
);
