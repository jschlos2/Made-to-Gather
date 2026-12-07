import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { onRequest as hostRoute } from '../functions/host/publishing/[[path]].js';
import { onRequest as guestRoute } from '../functions/invitations/[[path]].js';

const url = new URL(process.argv[2] ?? 'http://127.0.0.1:8795');
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Use an isolated loopback server.');
const base = url.origin;
const enabled = { PUBLISHING_PROOF_ENABLED: 'true' };

function request(path, values) {
  const headers = { Accept: 'application/json' };
  if (!values) return new Request(base + path, { headers });
  return new Request(base + path, {
    method: 'POST',
    headers: { ...headers, Origin: base },
    body: values instanceof FormData ? values : new URLSearchParams(values),
  });
}

async function send(path, status, values) {
  const result = await fetch(request(path, values));
  assert.equal(result.status, status, `Unexpected status for ${values ? 'mutation' : 'read'}`);
  assert.match(result.headers.get('Cache-Control'), /no-store/);
  return result;
}

const event = await (await send('/host/publishing/', 201, {})).json();
const host = `/host/publishing/${event.id}`;
const guest = `/invitations/${event.slug}/`;
const preview = `${host}/preview`;
const submit = `${guest}rsvp`;
const incomplete = { version: 1, title: 'Synthetic invitation', timeZone: 'America/Los_Angeles' };
const edit = `${host}/invitation`;
const complete = {
  title: 'Synthetic invitation', hostName: 'Synthetic host', details: 'Original test details',
  timeZone: 'America/Los_Angeles', time: '14:30', date: '2027-07-16', location: 'Test garden',
};

await send(guest, 404);
await send(submit, 404, { revisionId: crypto.randomUUID(), submissionId: crypto.randomUUID(), attendance: 'yes' });
await send(preview, 200);
await send(`${host}/thumbnail`, 404);
await send(edit, 200, incomplete);
const invalidPublish = await (await send(`${host}/publish`, 422, { version: 2, confirm: 'on' })).json();
assert.ok(invalidPublish.fields.hostName && invalidPublish.fields.location);
const conflict = await (await send(edit, 409, { ...incomplete, title: 'Older edit' })).json();
assert.equal(conflict.error, 'This event was updated elsewhere.');
assert.equal(conflict.latest.version, 2);
assert.equal(conflict.latest.fields.title, incomplete.title);
assert.equal((await (await send(host, 200)).json()).draft_title, incomplete.title);
await send(edit, 422, { ...complete, version: 2, date: '2027-02-30' });
await send(edit, 200, { ...complete, version: 2 });

const validPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==', 'base64');
function imageForm(version, alt, bytes = validPng, details = complete) {
  const form = new FormData();
  for (const [key, value] of Object.entries(details)) form.set(key, value);
  form.set('version', String(version));
  form.set('altReviewed', 'on');
  form.set('alt', alt);
  form.set('image', new Blob([bytes], { type: 'image/png' }), 'fixture.png');
  return form;
}
await send(edit, 422, imageForm(3, ''));
await send(edit, 422, imageForm(3, 'Synthetic artwork', Buffer.from('not an image')));
const unreviewed = imageForm(3, 'Synthetic artwork');
unreviewed.delete('altReviewed');
const reviewError = await (await send(edit, 422, unreviewed)).json();
assert.ok(reviewError.fields.altReviewed);
const withArt = await (await send(edit, 200, imageForm(3, 'Synthetic artwork'))).json();
const draftArtwork = `${host}/artwork/${withArt.draft_artwork_id}`;
await send(draftArtwork, 200);
await send(`${host}/thumbnail`, 200);
await send(`${guest}artwork/${crypto.randomUUID()}/${withArt.draft_artwork_id}`, 404);
const settings = { maxAdults: 3, maxChildren: 2, contact: 'required', dietary: 'on', message: 'on', rsvpOpen: 'on' };
const ready = await (await send(`${host}/rsvp`, 200, { ...settings, version: withArt.version })).json();
assert.match(await (await send(preview, 200)).text(), /Guest responses are disabled in preview/);
await send(`${host}/publish`, 422, { version: ready.version });
await send(guest, 404);

const publish = (version) => fetch(request(`${host}/publish`, { version, confirm: 'on' }));
const concurrent = await Promise.all([publish(ready.version), publish(ready.version)]);
assert.deepEqual(concurrent.map((result) => result.status).sort(), [200, 409]);
const first = await concurrent.find((result) => result.ok).json();
const firstArt = `${guest}artwork/${first.published_revision_id}/${withArt.draft_artwork_id}`;
assert.equal((await send(firstArt, 200)).headers.get('Content-Type'), 'image/png');
const cleanReview = await (await send(`${host}/publish`, 200)).text();
assert.doesNotMatch(cleanReview, /What changes for guests/);
const original = await (await send(guest, 200)).text();
assert.match(original, /Original test details/);
assert.match(original, /Synthetic artwork/);
assert.match(original, /Dietary needs/);

const rsvp = {
  revisionId: first.published_revision_id, submissionId: crypto.randomUUID(), attendance: 'yes',
  name: 'Synthetic respondent', email: 'fixture@example.invalid', adults: 2, children: 1,
};
await send(submit, 422, { ...rsvp, email: 'invalid' });
await send(submit, 422, { ...rsvp, adults: 4 });
assert.equal((await (await send(submit, 201, rsvp)).json()).duplicate, false);
assert.equal((await (await send(submit, 200, rsvp)).json()).duplicate, true);
await send(submit, 409, { ...rsvp, attendance: 'no' });
const simultaneousRsvp = { ...rsvp, submissionId: crypto.randomUUID() };
const results = await Promise.all([fetch(request(submit, simultaneousRsvp)), fetch(request(submit, simultaneousRsvp))]);
assert.deepEqual(results.map((result) => result.status).sort(), [200, 201]);

const revised = { ...complete, location: 'Test garden, north entrance', title: 'New pending title', details: 'Revised test details <sample>' };
const replaced = await (await send(edit, 200, imageForm(first.version, 'Revised artwork', validPng, revised))).json();
await send(draftArtwork, 404);
await send(firstArt, 200);
await send(`${guest}artwork/${first.published_revision_id}/${replaced.draft_artwork_id}`, 404);
const savedOnly = await (await send(host, 200)).json();
assert.equal(savedOnly.draft_changed, 1);
assert.match(await (await send(preview, 200)).text(), /Revised test details &lt;sample&gt;/);
assert.match(await (await send(guest, 200)).text(), /Original test details/);
const closed = await (await send(`${host}/rsvp`, 200, {
  ...settings, version: replaced.version, rsvpOpen: '',
})).json();
const beforePublish = await (await send('/host/publishing/', 200)).json();
const dashboardEvent = beforePublish.find(({ id }) => id === event.id);
assert.equal(dashboardEvent.live_title, complete.title);
assert.equal(dashboardEvent.draft_title, revised.title);
assert.equal(dashboardEvent.live_rsvp_open, 1);
assert.equal(dashboardEvent.draft_rsvp_open, 0);
const publishReview = await fetch(base + `${host}/publish`);
const reviewText = await publishReview.text();
assert.match(reviewText, /Live now[\s\S]*After publishing these changes[\s\S]*Revised test details/);
assert.match(reviewText, /Publishing these changes will close RSVPs/);
assert.match(reviewText, /Publishing these changes will change the location guests see/);
assert.doesNotMatch(reviewText, /will reopen RSVPs/);
const second = await (await publish(closed.version)).json();
assert.equal(second.slug, first.slug);
assert.notEqual(second.published_revision_id, first.published_revision_id);
const revisedGuest = await (await send(guest, 200)).text();
assert.match(revisedGuest, /Revised test details &lt;sample&gt;/);
assert.match(revisedGuest, /alt="Revised artwork"/);
await send(firstArt, 404);
await send(submit, 409, { ...rsvp, revisionId: second.published_revision_id });

await send(`${host}/unpublish`, 422, { version: second.version });
const toggleOn = await (await send(`${host}/rsvp`, 200, { ...settings, version: second.version })).json();
const reopenReview = await (await send(`${host}/publish`, 200)).text();
assert.match(reopenReview, /Publishing these changes will reopen RSVPs/);
assert.doesNotMatch(reopenReview, /will change the location/);
const takenOffline = await (await send(`${host}/unpublish`, 200, { version: toggleOn.version, confirm: 'on' })).json();
await send(guest, 404);
await send(`${guest}artwork/${second.published_revision_id}/${replaced.draft_artwork_id}`, 404);
await send(submit, 404, rsvp);
await send(preview, 200);
const reopened = await (await send(`${host}/rsvp`, 200, { ...settings, version: takenOffline.version })).json();
assert.doesNotMatch(await (await send(`${host}/publish`, 200)).text(), /What changes for guests/);
const third = await (await publish(reopened.version)).json();
assert.equal(third.slug, first.slug);
await send(guest, 200);
await send(submit, 409, { ...rsvp, revisionId: third.published_revision_id });
await send(submit, 201, { ...rsvp, revisionId: third.published_revision_id, submissionId: crypto.randomUUID() });
const liveReplacement = `${guest}artwork/${third.published_revision_id}/${replaced.draft_artwork_id}`;
const removed = await (await send(edit, 200, { ...revised, version: third.version, removeArtwork: 'on' })).json();
assert.equal(removed.draft_artwork_id, null);
await send(`${host}/artwork/${replaced.draft_artwork_id}`, 404);
await send(`${host}/thumbnail`, 200);
await send(liveReplacement, 200);
const fourth = await (await publish(removed.version)).json();
await send(liveReplacement, 404);
await send(`${host}/thumbnail`, 404);
assert.doesNotMatch(await (await send(guest, 200)).text(), /class="invite-art"/);
await send(`${host}/unpublish`, 200, { version: fourth.version, confirm: 'on' });
const offlineDashboard = await (await send('/host/publishing/', 200)).json();
const offlineEvent = offlineDashboard.find(({ id }) => id === event.id);
assert.equal(offlineEvent.published_revision_id, null);
assert.equal(offlineEvent.live_rsvp_open, null);
console.log('Local Pages, D1, and R2 passed: partial draft, field validation, artwork privacy and replacement, confirmed publication, RSVP settings, concurrency, edit isolation, and same-link republish.');

const crossOrigin = await fetch(new Request(base + `${host}/details`, {
  method: 'POST', headers: { Origin: 'https://example.invalid' }, body: new URLSearchParams(),
}));
assert.equal(crossOrigin.status, 403);

const db = new DatabaseSync(':memory:');
for (const file of ['0001_publishing.sql', '0002_event_creator.sql']) {
  db.exec(readFileSync(new URL(`../publishing-migrations/${file}`, import.meta.url), 'utf8'));
}
const owner = { iss: 'https://test.cloudflareaccess.com', sub: 'owner-a' };
const other = { ...owner, sub: 'owner-b' };
db.prepare('INSERT INTO publishing_events (id, slug, owner_id) VALUES (?, ?, ?)')
  .run(event.id, event.slug, JSON.stringify([owner.iss, owner.sub]));
const d1Read = {
  prepare(sql) {
    return { bind: (...args) => ({ first: async () => db.prepare(sql).get(...args) }) };
  },
};
const hostCheck = (path, access, values, extra = {}) => hostRoute({
  request: request(path, values), env: { ...enabled, PUBLISHING_DB: d1Read, ...extra }, data: { access },
});
assert.equal((await hostCheck(preview, undefined)).status, 403);
assert.equal((await hostCheck(preview, owner)).status, 200);
assert.equal((await hostCheck(preview, other)).status, 404);
assert.equal((await hostCheck(draftArtwork, other)).status, 404);
assert.equal((await hostCheck(`${host}/thumbnail`, other)).status, 404);
for (const action of ['invitation', 'details', 'artwork', 'rsvp', 'publish', 'unpublish']) {
  assert.equal((await hostCheck(`${host}/${action}`, other, { version: 1 })).status, 404);
}
assert.equal((await hostCheck(preview, owner, undefined, { PUBLISHING_DB: null })).status, 503);
for (const [path, values] of [[guest], [firstArt], [submit, rsvp]]) {
  for (const binding of [null, { prepare() { throw Error('Synthetic database outage'); } }]) {
    const result = await guestRoute({
      request: request(path, values), env: { ...enabled, PUBLISHING_DB: binding },
    });
    assert.equal(result.status, 503);
    assert.doesNotMatch(await result.text(), /Synthetic database outage/);
  }
}
assert.equal((await guestRoute({ request: request(guest), env: {} })).status, 404);
console.log('Ownership, cross-origin rejection, disabled-by-default routes, and fail-closed requests passed.');
