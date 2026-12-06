ALTER TABLE publishing_events ADD COLUMN draft_editor TEXT NOT NULL DEFAULT '{}';
ALTER TABLE publishing_events ADD COLUMN draft_artwork_id TEXT;
ALTER TABLE publishing_events ADD COLUMN draft_artwork_alt TEXT NOT NULL DEFAULT '';
ALTER TABLE publishing_events ADD COLUMN has_published INTEGER NOT NULL DEFAULT 0 CHECK (has_published IN (0, 1));
ALTER TABLE publishing_events ADD COLUMN updated_at TEXT;
UPDATE publishing_events SET has_published = 1
WHERE EXISTS (SELECT 1 FROM publishing_revisions r WHERE r.event_id = publishing_events.id);

ALTER TABLE publishing_revisions ADD COLUMN editor TEXT NOT NULL DEFAULT '{}';
ALTER TABLE publishing_revisions ADD COLUMN artwork_id TEXT;
ALTER TABLE publishing_revisions ADD COLUMN artwork_alt TEXT NOT NULL DEFAULT '';
ALTER TABLE publishing_rsvps ADD COLUMN response_details TEXT NOT NULL DEFAULT '{}';
